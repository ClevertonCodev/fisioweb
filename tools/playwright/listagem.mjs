#!/usr/bin/env node
/**
 * Checagem dos padrões de listagem para o subagente testador-de-tela.
 *
 * Abre a tela, mede o tempo até a tabela ter linhas e confere, sem clicar em nada:
 *   - célula sem valor (o padrão é o traço "—");
 *   - percentual e dinheiro fora do formato (15,00% e R$ 1.234,56);
 *   - botão "Buscar" na barra de filtros (o padrão é o filtro atualizar a lista sozinho);
 *   - texto cortado nas células e nos filtros;
 *   - tempo acima de 3 s até as linhas aparecerem.
 * O que precisa de clique (Limpar filtros, botões do topo ao trocar de aba, paginação) fica no roteiro do flow.mjs.
 * Não grava nada: depois do login, toda requisição POST/PUT/PATCH/DELETE é barrada e listada.
 *
 * Uso (na raiz do fisioweb):
 *   node tools/playwright/listagem.mjs '<url>' [--click '<seletor>']... [--width 1280 --height 720] [--saida arquivo.json]
 *
 * Login: o mesmo do screenshot.mjs (credentials.json por guard, ou FISIO_LOGIN/FISIO_SENHA).
 */

import fs from 'node:fs';
import {
    assertHttpUrl,
    gotoWithLogin,
    isLocalUrl,
    loadPlaywright,
    outDir,
} from './lib.mjs';

const MAX_MS = 3000;

function parseArgs(argv) {
    const args = { url: '', clicks: [], width: 1280, height: 720, out: '' };
    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (token === '--click') args.clicks.push(argv[++i]);
        else if (token === '--width') args.width = Number(argv[++i]);
        else if (token === '--height') args.height = Number(argv[++i]);
        else if (token === '--saida') args.out = argv[++i];
        else args.url = token;
    }
    return args;
}

/** Roda na página: as células vazias, os números fora do formato, o botão Buscar e o texto cortado. */
function inspectList() {
    const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const shown = (el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };

    const emptyCells = [];
    for (const table of document.querySelectorAll('table')) {
        if (!shown(table)) continue;
        const headers = [...table.querySelectorAll('thead th')].map(text);
        for (const row of table.querySelectorAll('tbody tr')) {
            if (
                row.hasAttribute('data-ds-table-skeleton') ||
                row.querySelector('[data-ds-table-empty]') ||
                /skeleton|loading/.test(row.className)
            ) {
                continue;
            }
            [...row.children].forEach((cell, column) => {
                const hasContent =
                    text(cell) ||
                    cell.querySelector('img, svg, input, button, i, [class*="badge"], [class*="icon"]');
                if (!hasContent) emptyCells.push(headers[column] || `coluna ${column + 1}`);
            });
        }
    }

    const visibleText =
        [...document.querySelectorAll('main, [class*="content"], body')]
            .filter(shown)
            .map((el) => el.innerText)[0] || '';
    const badPercent = [...visibleText.matchAll(/\d+(?:[.,]\d+)?\s?%/g)]
        .map((m) => m[0])
        .filter((value) => !/^\d{1,3}(?:\.\d{3})*,\d{2}\s?%$/.test(value));
    const badMoney = [...visibleText.matchAll(/R\$\s?-?[\d.,]+/g)]
        .map((m) => m[0])
        .filter((value) => !/^R\$\s?-?\d{1,3}(?:\.\d{3})*,\d{2}$/.test(value));

    const searchButtons = [...document.querySelectorAll('button, [role="button"], input[type="submit"]')]
        .filter((el) => shown(el) && /^(buscar|pesquisar|filtrar|aplicar filtros?)$/i.test(text(el) || el.value || ''))
        .map((el) => text(el) || el.value);

    const cut = [];
    for (const el of document.querySelectorAll('td *, td, th, [class*="filter"] *')) {
        if (el.children.length || !shown(el)) continue;
        const value = text(el);
        if (!value) continue;
        const style = getComputedStyle(el);
        const clipped =
            style.textOverflow === 'ellipsis' ||
            style.overflow === 'hidden' ||
            style.overflowX === 'hidden';
        if (clipped && el.scrollWidth > el.clientWidth + 1) cut.push(value.slice(0, 60));
    }

    const unique = (list) => [...new Set(list)];
    return {
        celulasVazias: Object.entries(
            emptyCells.reduce((acc, column) => ({ ...acc, [column]: (acc[column] || 0) + 1 }), {}),
        ).map(([coluna, quantidade]) => ({ coluna, quantidade })),
        percentualForaDoFormato: unique(badPercent).slice(0, 10),
        dinheiroForaDoFormato: unique(badMoney).slice(0, 10),
        botaoBuscar: unique(searchButtons),
        textoCortado: unique(cut).slice(0, 15),
    };
}

const args = parseArgs(process.argv.slice(2));
assertHttpUrl(
    args.url,
    "Uso: node tools/playwright/listagem.mjs '<url>' [--click '<seletor>'] [--saida arquivo.json]",
);

const playwright = loadPlaywright();
const browser = await playwright.chromium.launch({ headless: true });
const context = await browser.newContext({
    viewport: { width: args.width, height: args.height },
});
const page = await context.newPage();
const blocked = [];
const report = { url: args.url, gravacoesBarradas: blocked };

try {
    const started = Date.now();
    await gotoWithLogin(page, args.url);
    await context.route('**/*', (route) => {
        const request = route.request();
        if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
        if (isLocalUrl(request.url())) {
            blocked.push(`${request.method()} ${new URL(request.url()).pathname}`);
        }
        return route.abort('blockedbyclient');
    });
    for (const selector of args.clicks) {
        await page.locator(selector).first().click({ timeout: 10000 });
        await page.waitForTimeout(500);
    }
    const rows = page.locator(
        'table tbody tr:not([data-ds-table-skeleton]):not([class*="skeleton"]):not([class*="loading"]):not(:has([data-ds-table-empty]))',
    );
    await rows.first().waitFor({ timeout: 60000 }).catch(() => {});
    report.msAteAsLinhas = (await rows.count()) ? Date.now() - started : null;
    report.linhas = await rows.count();
    Object.assign(report, await page.evaluate(inspectList));
} catch (error) {
    fs.mkdirSync(outDir, { recursive: true });
    const shot = `${outDir}/listagem-erro.png`;
    await page.screenshot({ path: shot }).catch(() => {});
    console.error(`${error.message.split('\n')[0]} (tela no momento: ${shot})`);
    process.exitCode = 1;
} finally {
    await browser.close();
}

if (args.out) fs.writeFileSync(args.out, JSON.stringify(report, null, 2));

const out = [];
out.push(
    report.msAteAsLinhas === null
        ? 'Tempo: a tabela não teve linhas em 60 s (lista vazia ou não carregou).'
        : `${report.msAteAsLinhas > MAX_MS ? 'SUSPEITO: ' : ''}Tempo até as linhas: ${(report.msAteAsLinhas / 1000).toFixed(1)} s (limite ${MAX_MS / 1000} s), ${report.linhas} linhas.`,
);
for (const cell of report.celulasVazias || []) {
    out.push(
        `SUSPEITO: coluna "${cell.coluna}" com ${cell.quantidade} célula(s) vazia(s); o padrão é "—".`,
    );
}
for (const value of report.percentualForaDoFormato || []) {
    out.push(`SUSPEITO: percentual "${value}" fora do formato 15,00%.`);
}
for (const value of report.dinheiroForaDoFormato || []) {
    out.push(`SUSPEITO: dinheiro "${value}" fora do formato R$ 1.234,56.`);
}
for (const label of report.botaoBuscar || []) {
    out.push(`SUSPEITO: botão "${label}"; o padrão é o filtro atualizar a lista sozinho.`);
}
for (const value of report.textoCortado || []) {
    out.push(`SUSPEITO: texto cortado "${value}".`);
}
console.log(out.join('\n'));
if (blocked.length) console.log(`Gravações barradas: ${[...new Set(blocked)].join(', ')}`);
if (process.exitCode) process.exit();
