#!/usr/bin/env node
/**
 * Checagem de campos por tipo, para o modo `quebrar` da skill qa-mestre e para o subagente testador-de-tela.
 *
 * Acha sozinho os campos de digitar da tela (ou do modal/drawer aberto), descobre o tipo de cada um
 * (numero, percentual, dinheiro, data, hora, cpf, cnpj, telefone, mascara, email, url, texto), digita
 * os valores inválidos do tipo, sai do campo e vê se a tela recusou (limpou, mostrou erro no próprio campo)
 * ou aceitou. Depois devolve o valor original. Também lista texto cortado, os valores com que o formulário
 * abre e as opções de cada select (com a ordem).
 * Não grava nada: depois do login, toda requisição POST/PUT/PATCH/DELETE é barrada e listada.
 *
 * Uso (na raiz do fisioweb):
 *   node tools/playwright/qa-mestre/campos.mjs '<url>' [--click '<seletor>']... [--etapa '<seletor>']...
 *        [--tipo 'Rótulo do campo=percentual']... [--botao '<rótulo>'] [--width 1280 --height 720] [--saida arquivo.json]
 *
 *   --click  clique antes de começar (repetível), ex.: abrir o modal: --click 'text=Novo paciente'
 *   --etapa  clique que leva à próxima etapa de um formulário em etapas (repetível); cada etapa é checada
 *   --tipo   corrige o tipo que o script adivinhou: numero, percentual, dinheiro, data, hora, cpf, cnpj,
 *            telefone, mascara, email, url, texto
 *   --botao  rótulo do botão de gravar (ex.: --botao 'Salvar'): confere que ele fica desabilitado ao abrir
 *            com obrigatório vazio ou sem mudança, e enquanto um campo está com erro ou com obrigatório vazio.
 *   --saida  grava o resultado completo em JSON (a saída na tela traz só o que é suspeito)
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
} from '../lib.mjs';

const ATTEMPTS = {
    numero: ['abc', '-5', '1,5', '99999999999'],
    percentual: ['abc', '-5', '150', '1,5'],
    dinheiro: ['abc', '-10', '10,999'],
    data: ['32/13/2026', 'abc'],
    hora: ['25:00', '12:60', '99:99'],
    cpf: ['abcdef', '123', '111.111.111-11'],
    cnpj: ['123', '00.000.000/0000-00'],
    telefone: ['abcdef', '123'],
    mascara: ['abcdef', '123'],
    email: ['abc', 'abc@'],
    url: ['abc', 'site sem ponto'],
    texto: ['x'.repeat(300), '   '],
};
const NO_LETTERS = ['numero', 'percentual', 'dinheiro', 'mascara', 'data', 'hora', 'cpf', 'telefone'];
const DOCUMENTS = ['cpf', 'cnpj', 'telefone'];
const TYPES = Object.keys(ATTEMPTS);

function parseArgs(argv) {
    const args = {
        url: '',
        clicks: [],
        steps: [],
        types: {},
        width: 1280,
        height: 720,
        out: '',
        button: '',
    };
    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (token === '--click') args.clicks.push(argv[++i]);
        else if (token === '--etapa') args.steps.push(argv[++i]);
        else if (token === '--tipo') {
            const [label, type] = String(argv[++i]).split('=');
            if (!TYPES.includes(type)) {
                console.error(`Tipo "${type}" não existe. Use: ${TYPES.join(', ')}.`);
                process.exit(1);
            }
            args.types[label.trim().toLowerCase()] = type;
        } else if (token === '--width') args.width = Number(argv[++i]);
        else if (token === '--height') args.height = Number(argv[++i]);
        else if (token === '--saida') args.out = argv[++i];
        else if (token === '--botao') args.button = argv[++i];
        else args.url = token;
    }
    return args;
}

/** Roda na página: lista os campos de digitar visíveis, com rótulo, pistas de tipo e um seletor estável. */
function discoverFields() {
    const shown = (el) => {
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return (
            box.width > 0 &&
            box.height > 0 &&
            style.display !== 'none' &&
            style.visibility !== 'hidden'
        );
    };
    const dialogs = [...document.querySelectorAll('[role="dialog"], .ds-drawer, .ds-modal')].filter(
        (el) => shown(el) && el.querySelector('input, textarea'),
    );
    const scope = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
    const skip = [
        'hidden',
        'checkbox',
        'radio',
        'file',
        'submit',
        'button',
        'range',
        'color',
        'search',
    ];
    const candidates = [...scope.querySelectorAll('input, textarea')].filter(
        (el) => !skip.includes((el.getAttribute('type') || '').toLowerCase()) && shown(el),
    );
    const fields = candidates.filter((el) => !el.disabled && !el.readOnly);

    const rawText = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const labelNodeOf = (el) => {
        if (el.id) {
            const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
            if (label) return label;
        }
        let node = el.parentElement;
        for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
            const label = node.querySelector('label, .ds-field__label, [class*="label"]');
            if (label && !label.contains(el)) return label;
        }
        return null;
    };
    const labelOf = (el) => {
        if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
        const by = el.getAttribute('aria-labelledby');
        if (by) {
            return by
                .split(' ')
                .map((id) => rawText(document.getElementById(id)))
                .join(' ');
        }
        const labelNode = labelNodeOf(el);
        if (labelNode) return rawText(labelNode);
        return el.getAttribute('placeholder') || el.getAttribute('name') || '(sem rótulo)';
    };
    const isRequired = (el, label) => {
        if (/\*/.test(label) || el.required || el.getAttribute('aria-required') === 'true') {
            return true;
        }
        // DsOutlinedField (CPF, CNPJ, telefone etc.) coloca o "*" num <span> irmão fora do <label>.
        const labelNode = labelNodeOf(el);
        if (labelNode && labelNode.parentElement) {
            return [...labelNode.parentElement.children].some(
                (child) => child !== labelNode && rawText(child) === '*',
            );
        }
        return false;
    };
    const ownWrapper = (el) => {
        let node = el.parentElement;
        let best = null;
        for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
            if (node.querySelectorAll('input, textarea, select').length > 1) break;
            best = node;
        }
        return best;
    };
    const hintsOf = (el) => {
        const wrapper = ownWrapper(el);
        return [
            el.getAttribute('type'),
            el.getAttribute('inputmode'),
            el.getAttribute('placeholder'),
            el.getAttribute('name'),
            el.value,
            el.className,
            wrapper ? wrapper.className : '',
            wrapper ? rawText(wrapper).slice(0, 40) : '',
        ]
            .filter(Boolean)
            .join(' ');
    };
    const dsTypeOf = (el) => {
        const type = (el.getAttribute('type') || '').toLowerCase();
        const placeholder = (el.getAttribute('placeholder') || '').trim();
        if (type === 'email') return 'email';
        if (type === 'url') return 'url';
        if (
            type === 'time' ||
            placeholder === 'HH:MM' ||
            Boolean(el.parentElement?.querySelector('[data-testid="ds-timepicker-icon"]'))
        ) {
            return 'hora';
        }
        if (placeholder === 'DD/MM/AAAA') return 'data';
        return null;
    };

    return {
        skipped: candidates.filter((el) => el.disabled || el.readOnly).map((el) => labelOf(el)),
        fields: fields.map((el, index) => {
            el.setAttribute('data-qa-campo', String(index));
            const label = labelOf(el);
            return {
                index,
                label,
                hints: hintsOf(el),
                dsType: dsTypeOf(el),
                maxLength: el.maxLength > 0 ? el.maxLength : null,
                required: isRequired(el, label),
            };
        }),
    };
}

function guessType(field, overrides) {
    const label = field.label.replace(/\s*\*\s*$/, '').toLowerCase();
    if (overrides[label]) return overrides[label];
    if (field.dsType) return field.dsType;
    const all = `${label} ${field.hints}`.toLowerCase();
    if (/type=?"?date|\bdate\b|\bdata\b|nascimento|in[ií]cio|t[eé]rmino|vencimento|\bdd\/mm/.test(all)) {
        return 'data';
    }
    if (/\bhora\b|hor[aá]rio|\btime\b/.test(all)) return 'hora';
    if (/percent|%/.test(all)) return 'percentual';
    if (/r\$|money|dinheiro|pre[çc]o|valor|mensalidade/.test(all)) return 'dinheiro';
    if (/\bcpf\b/.test(all)) return 'cpf';
    if (/\bcnpj\b/.test(all)) return 'cnpj';
    if (/telefone|celular|whatsapp/.test(all)) return 'telefone';
    if (/\bcep\b|crefito/.test(all)) return 'mascara';
    if (/e-?mail/.test(all)) return 'email';
    if (/\bsite\b|\burl\b|\blink\b/.test(label)) return 'url';
    if (
        /\bnumber\b|numeric|decimal|quantidade|s[eé]ries|repeti[çc][õo]es|sess[õo]es|dura[çc][ãa]o|minutos|\bqtd|n[úu]mero|dias\b|idade/.test(
            all,
        )
    ) {
        return 'numero';
    }
    return 'texto';
}

/** Roda na página: o campo está marcado com erro visível no próprio contêiner? */
function readState(index) {
    const el = document.querySelector(`[data-qa-campo="${index}"]`);
    if (!el) return { gone: true };
    const fieldsIn = (node) => node.querySelectorAll('input, textarea, select').length;
    let own = el.parentElement;
    for (
        let depth = 0;
        own && own.parentElement && depth < 4 && fieldsIn(own.parentElement) === 1;
        depth += 1
    ) {
        own = own.parentElement;
    }
    const invalid =
        el.getAttribute('aria-invalid') === 'true' ||
        Boolean(el.closest('[data-state="error"]')) ||
        /error|invalid/.test(el.className);
    let errorText = '';
    if (invalid && el.id) {
        const helperById = document.getElementById(`${el.id}-helper`);
        if (helperById) errorText = helperById.textContent.replace(/\s+/g, ' ').trim().slice(0, 80);
    }
    if (!errorText && own) {
        const errors = own.querySelectorAll(
            '[role="alert"], [class*="danger"]:not([aria-hidden="true"]), [class*="error"]:not(input), [class*="invalid"]:not(input)',
        );
        for (const error of errors) {
            const message = error.textContent.replace(/\s+/g, ' ').trim();
            if (message.length > 1) {
                errorText = message.slice(0, 80);
                break;
            }
        }
    }
    return { value: el.value, invalid, errorText };
}

/** Roda na página: texto que não cabe no lugar (valor do campo, opção escolhida, opção da lista aberta). */
function findCutText(scopeSelector) {
    const scope =
        (scopeSelector && [...document.querySelectorAll(scopeSelector)].pop()) ||
        (() => {
            const dialogs = [
                ...document.querySelectorAll('[role="dialog"], .ds-drawer, .ds-modal'),
            ].filter((el) => el.getBoundingClientRect().width > 0);
            return dialogs.length ? dialogs[dialogs.length - 1] : document.body;
        })();
    const shown = (el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const cut = [];
    for (const el of scope.querySelectorAll(
        'input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea',
    )) {
        if (shown(el) && el.value && el.scrollWidth > el.clientWidth + 1) {
            cut.push({ onde: 'valor do campo', texto: el.value.slice(0, 60) });
        }
    }
    for (const el of scope.querySelectorAll('*')) {
        if (el.children.length || !shown(el)) continue;
        const value = el.textContent.replace(/\s+/g, ' ').trim();
        if (!value) continue;
        const style = getComputedStyle(el);
        const clipped =
            style.textOverflow === 'ellipsis' ||
            style.overflow === 'hidden' ||
            style.overflowX === 'hidden';
        if (clipped && el.scrollWidth > el.clientWidth + 1) {
            cut.push({
                onde: el.closest('[role="option"]') ? 'opção da lista' : 'texto',
                texto: value.slice(0, 60),
            });
        }
    }
    return cut;
}

function verdict(type, attempt, after) {
    if (after.gone) return { suspeito: false, nota: 'o campo sumiu depois de digitar' };
    const refused = after.invalid || Boolean(after.errorText);
    const value = (after.value ?? '').replace(/R\$/g, '');
    const digits = value.replace(/[^\d,.-]/g, '').replace(',', '.');
    const onlyDigits = value.replace(/\D/g, '');
    const kept = value.trim() !== '' && value.includes(attempt.trim() === '' ? '\u0000' : attempt);
    if (refused) {
        return { suspeito: false, nota: `recusou${after.errorText ? `: "${after.errorText}"` : ''}` };
    }

    if (/[a-z]/i.test(attempt) && NO_LETTERS.includes(type)) {
        return /[a-z]/i.test(value)
            ? { suspeito: true, nota: `"${attempt}" ficou no campo, sem erro` }
            : { suspeito: false, nota: 'limpou as letras' };
    }
    if (type === 'hora') {
        const match = value.match(/(\d{1,2}):(\d{2})/);
        if (match && (Number(match[1]) > 23 || Number(match[2]) > 59)) {
            return { suspeito: true, nota: `hora inválida "${value}" aceita, sem erro` };
        }
        return { suspeito: false, nota: `ficou "${value}"` };
    }
    if (DOCUMENTS.includes(type) && onlyDigits) {
        const what = attempt === '123' ? 'incompleto' : 'com dígito errado';
        return {
            suspeito: true,
            nota: `${type} ${what} "${value}" aceito, sem erro (se a tela só confere ao salvar, prove salvando)`,
        };
    }
    if (type === 'mascara' && attempt === '123' && onlyDigits) {
        return {
            suspeito: false,
            aviso: true,
            nota: `valor incompleto "${value}" sem erro ao sair do campo (pode validar só ao salvar)`,
        };
    }
    if (type === 'url' && value.trim()) {
        return {
            suspeito: true,
            nota: `"${value}" aceito como site, sem erro (se a tela só confere ao salvar, prove salvando)`,
        };
    }
    if (type === 'numero' && attempt === '1,5' && onlyDigits === '15' && !/[,.]/.test(value)) {
        return {
            suspeito: false,
            aviso: true,
            nota: '"1,5" virou "15" sem aviso: o campo não aceita casa decimal e muda o valor calado',
        };
    }
    if (attempt.startsWith('-') && value.includes('-')) {
        return { suspeito: true, nota: `negativo "${value}" aceito, sem erro` };
    }
    if (type === 'percentual' && Number(digits) > 100) {
        return { suspeito: true, nota: `${value} aceito, sem erro` };
    }
    if (type === 'data' && kept) {
        return { suspeito: true, nota: `data inválida "${value}" aceita, sem erro` };
    }
    if (type === 'email' && kept) {
        return {
            suspeito: false,
            aviso: true,
            nota: `"${value}" sem erro ao sair do campo (pode validar só ao salvar)`,
        };
    }
    if (type === 'texto' && attempt.length > 100 && value.length >= attempt.length) {
        return {
            suspeito: false,
            aviso: true,
            nota: `aceitou ${value.length} caracteres, sem limite na tela`,
        };
    }
    return { suspeito: false, nota: `ficou "${value.slice(0, 30)}"` };
}

/** A etapa costuma ter o mesmo texto de algo da tela de trás: procura primeiro no modal aberto. */
async function insideOpenPanel(page, selector) {
    const inPanel = page.locator('[role="dialog"]:visible').last().locator(selector);
    return (await inPanel.count()) ? inPanel.first() : page.locator(selector).first();
}

/** Abre cada select (nativo ou combobox), lê as opções, procura texto cortado na lista e fecha. */
async function readOptions(page) {
    const found = [];
    const native = await page.evaluate(() =>
        [...document.querySelectorAll('select')]
            .filter((el) => el.getBoundingClientRect().width > 0)
            .map((el) => ({
                campo: (el.labels && el.labels[0] ? el.labels[0].textContent : el.name || '(sem rótulo)')
                    .replace(/\s+/g, ' ')
                    .trim(),
                opcoes: [...el.options]
                    .map((option) => option.textContent.replace(/\s+/g, ' ').trim())
                    .filter(Boolean),
                cortados: [],
            })),
    );
    found.push(...native);

    const dialogCount = await page.locator('[role="dialog"]:visible').count();
    const container = dialogCount ? page.locator('[role="dialog"]:visible').last() : page;
    // DsFieldSelect usa button[aria-haspopup="listbox"]; selects Radix/shadcn usam button[role="combobox"].
    const triggers = container.locator(
        'button[aria-haspopup="listbox"]:visible:not([disabled]), button[role="combobox"]:visible:not([disabled])',
    );
    const count = await triggers.count();
    for (let i = 0; i < count; i += 1) {
        const trigger = triggers.nth(i);
        const campo = await trigger.evaluate((el) => {
            if (el.id) {
                const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
                if (label) return label.textContent.replace(/\s+/g, ' ').trim();
            }
            const aria = el.getAttribute('aria-label');
            if (aria) return aria.replace(/\s+/g, ' ').trim();
            let node = el.parentElement;
            for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
                const label = node.querySelector('label');
                if (label && !label.contains(el)) return label.textContent.replace(/\s+/g, ' ').trim();
            }
            return '(sem rótulo)';
        });
        try {
            await trigger.click({ timeout: 3000 });
            await page.waitForTimeout(300);
            const opcoes = await page.locator('[role="listbox"]:visible [role="option"]').allInnerTexts();
            const cortados = await page.evaluate(findCutText, '[role="listbox"]');
            found.push({
                campo,
                opcoes: opcoes.map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean),
                cortados,
            });
        } catch (error) {
            found.push({
                campo,
                opcoes: [],
                cortados: [],
                nota: `não abriu: ${error.message.split('\n')[0]}`,
            });
        }
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(150);
    }

    const placeholder = /^(selecione|escolha|todos|todas|nenhum|nenhuma)\b/i;
    return found.map((select) => {
        const sortable = select.opcoes.filter((t) => !placeholder.test(t));
        const sorted = [...sortable].sort((a, b) =>
            a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }),
        );
        return {
            ...select,
            alfabetica: sortable.length < 3 || sortable.every((t, i) => t === sorted[i]),
        };
    });
}

/** O botão de gravar do painel aberto (ou da página), pelo rótulo. null quando não acha. */
async function saveButtonEnabled(page, label) {
    if (!label) return null;
    const inPanel = page
        .locator('[role="dialog"]:visible')
        .last()
        .getByRole('button', { name: label, exact: true });
    const button = (await inPanel.count())
        ? inPanel.first()
        : page.getByRole('button', { name: label, exact: true }).first();
    if (!(await button.count())) return null;
    return button.evaluate((el) => !el.disabled && el.getAttribute('aria-disabled') !== 'true');
}

async function checkStage(page, stageName, overrides, buttonLabel) {
    const { fields, skipped } = await page.evaluate(discoverFields);
    const cortados = await page.evaluate(findCutText, null);
    const opcoes = await readOptions(page);
    const iniciais = [];
    const results = [];
    const botao = buttonLabel ? { rotulo: buttonLabel, problemas: [] } : null;
    if (botao) {
        const values = await Promise.all(
            fields.map((field) =>
                page.locator(`[data-qa-campo="${field.index}"]`).inputValue().catch(() => ''),
            ),
        );
        const emptyRequired = fields
            .filter((field, i) => field.required && !values[i].trim())
            .map((field) => field.label);
        const enabled = await saveButtonEnabled(page, buttonLabel);
        botao.aoAbrir = enabled === null ? 'não achado' : enabled ? 'habilitado' : 'desabilitado';
        if (enabled && emptyRequired.length) {
            botao.problemas.push(
                `"${buttonLabel}" habilitado ao abrir, com obrigatório vazio: ${emptyRequired.join(', ')}`,
            );
        } else if (enabled && fields.length && values.every((value) => value.trim())) {
            botao.problemas.push(
                `"${buttonLabel}" habilitado ao abrir a edição, sem nada mudado`,
            );
        }
    }
    for (const field of fields) {
        const type = guessType(field, overrides);
        const input = page.locator(`[data-qa-campo="${field.index}"]`);
        const original = await input.inputValue().catch(() => '');
        if (original.trim()) iniciais.push({ campo: field.label, valor: original.slice(0, 60) });
        for (const attempt of ATTEMPTS[type]) {
            try {
                await input.click({ timeout: 3000 });
                await input.press('ControlOrMeta+a');
                await input.press('Backspace');
                await input.pressSequentially(attempt, { delay: 5 });
                await input.press('Tab');
                await page.waitForTimeout(150);
                const after = await page.evaluate(readState, field.index);
                if (botao) {
                    const withError =
                        after.invalid ||
                        Boolean(after.errorText) ||
                        (field.required && !(after.value ?? '').trim());
                    if (withError && (await saveButtonEnabled(page, buttonLabel))) {
                        botao.problemas.push(
                            `"${buttonLabel}" habilitado com "${field.label}" = "${attempt.length > 20 ? `${attempt.length} caracteres` : attempt}"${after.errorText ? ` (erro na tela: "${after.errorText}")` : ' (obrigatório vazio)'}`,
                        );
                    }
                }
                results.push({
                    etapa: stageName,
                    campo: field.label,
                    tipo: type,
                    tentativa: attempt.length > 20 ? `${attempt.length} caracteres` : attempt,
                    valor: after.value,
                    ...verdict(type, attempt, after),
                });
            } catch (error) {
                results.push({
                    etapa: stageName,
                    campo: field.label,
                    tipo: type,
                    tentativa: attempt,
                    suspeito: false,
                    nota: `não deu para digitar: ${error.message.split('\n')[0]}`,
                });
                break;
            }
        }
        await input.fill(original).catch(() => {});
        await input.press('Tab').catch(() => {});
    }
    return {
        fields: fields.length,
        obrigatorios: fields.filter((field) => field.required).map((field) => field.label),
        skipped,
        results,
        cortados,
        opcoes,
        iniciais,
        botao,
    };
}

const args = parseArgs(process.argv.slice(2));
assertHttpUrl(
    args.url,
    "Uso: node tools/playwright/qa-mestre/campos.mjs '<url>' [--click ...] [--etapa ...] [--tipo 'Rótulo=tipo'] [--botao 'Salvar'] [--saida arquivo.json]",
);

const playwright = loadPlaywright();
const browser = await playwright.chromium.launch({ headless: true });
const context = await browser.newContext({
    viewport: { width: args.width, height: args.height },
});
const page = await context.newPage();
const blocked = [];
const report = { url: args.url, etapas: [], gravacoesBarradas: blocked };

try {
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
    const stages = ['inicial', ...args.steps];
    for (const [index, stage] of stages.entries()) {
        if (index > 0) {
            await (await insideOpenPanel(page, stage)).click({ timeout: 10000 });
            await page.waitForTimeout(500);
        }
        const name = index === 0 ? 'inicial' : stage.replace(/^text=/, '');
        report.etapas.push({
            etapa: name,
            ...(await checkStage(page, name, args.types, args.button)),
        });
    }
} catch (error) {
    fs.mkdirSync(outDir, { recursive: true });
    const shot = `${outDir}/campos-erro.png`;
    await page.screenshot({ path: shot }).catch(() => {});
    console.error(`${error.message.split('\n')[0]} (tela no momento: ${shot})`);
    process.exitCode = 1;
} finally {
    await browser.close();
}

if (args.out) fs.writeFileSync(args.out, JSON.stringify(report, null, 2));

const all = report.etapas.flatMap((stage) => stage.results);
const flagged = all.filter((row) => row.suspeito || row.aviso);
const lines = ['| Etapa | Campo | Tipo | Tentativa | Resultado |', '|---|---|---|---|---|'];
for (const row of flagged) {
    lines.push(
        `| ${row.etapa} | ${row.campo} | ${row.tipo} | \`${row.tentativa}\` | ${row.suspeito ? '**SUSPEITO**' : 'aviso'}: ${row.nota} |`,
    );
}
const fieldCount = report.etapas.reduce((sum, stage) => sum + stage.fields, 0);
console.log(flagged.length ? lines.join('\n') : 'Nenhum campo aceitou valor inválido sem erro.');

const cut = report.etapas.flatMap((stage) => [
    ...stage.cortados.map((item) => ({ ...item, etapa: stage.etapa })),
    ...stage.opcoes.flatMap((select) =>
        select.cortados.map((item) => ({
            ...item,
            etapa: stage.etapa,
            onde: `opção de "${select.campo}"`,
        })),
    ),
]);
if (cut.length) {
    console.log('\nTexto cortado (SUSPEITO):');
    for (const item of cut) console.log(`- [${item.etapa}] ${item.onde}: "${item.texto}"`);
}
const unsorted = report.etapas.flatMap((stage) =>
    stage.opcoes
        .filter((select) => !select.alfabetica)
        .map((select) => ({ ...select, etapa: stage.etapa })),
);
if (unsorted.length) {
    console.log(
        '\nOpções fora da ordem alfabética (o padrão é alfabética; outra ordem só se a tarefa disser):',
    );
    for (const select of unsorted) {
        console.log(`- [${select.etapa}] ${select.campo}: ${select.opcoes.join(' | ')}`);
    }
}
for (const stage of report.etapas.filter((item) => item.botao)) {
    console.log(
        `\nBotão de gravar "${stage.botao.rotulo}" [${stage.etapa}]: ${stage.botao.aoAbrir} ao abrir`,
    );
    if (stage.botao.aoAbrir === 'não achado') console.log('- confira o rótulo passado em --botao');
    for (const problem of stage.botao.problemas) console.log(`- **SUSPEITO**: ${problem}`);
    if (stage.botao.aoAbrir !== 'não achado' && !stage.botao.problemas.length) {
        console.log('- desabilitado sempre que o formulário não podia ser gravado');
    }
}
const initial = report.etapas.flatMap((stage) =>
    stage.iniciais.map((item) => ({ ...item, etapa: stage.etapa })),
);
if (initial.length) {
    console.log('\nCampos que já abrem preenchidos (confira com a tarefa):');
    for (const item of initial) console.log(`- [${item.etapa}] ${item.campo} = "${item.valor}"`);
}
console.log(
    `\n${fieldCount} campos, ${all.length} tentativas, ${all.filter((r) => r.suspeito).length} suspeitos, ${all.filter((r) => r.aviso).length} avisos.`,
);
console.log('Tipos adivinhados: ' + [...new Set(all.map((r) => `${r.campo} = ${r.tipo}`))].join('; '));
const skipped = report.etapas.flatMap((stage) =>
    stage.skipped.map((label) => `${label} (${stage.etapa})`),
);
if (skipped.length) {
    console.log(`Não testados (só abrem por clique ou estão travados): ${skipped.join('; ')}`);
}
if (blocked.length) console.log(`Gravações barradas: ${[...new Set(blocked)].join(', ')}`);
if (process.exitCode) process.exit();
