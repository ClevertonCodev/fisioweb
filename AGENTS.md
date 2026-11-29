# AGENTS.md

Orientação para os agentes de IA neste repositório (Claude Code, Cursor e Antigravity). O `CLAUDE.md` só importa este arquivo. **Detalhes vivem nas skills em `.claude/skills/`**, lidas pelo Claude Code, pelo Cursor e pelo Antigravity (via `.agents/skills.json`) — este arquivo aponta para onde olhar.

## Project Overview

SaaS de gestão de clínica de fisioterapia. **Backend** Laravel 12 REST API com guards JWT separados (`admin` e `clinic`). **Frontend** SPA React 19 + TypeScript. Dois perfis principais: **admin** (gerencia clínicas, planos, funcionalidades, exercícios catálogo) e **clinic** (gerencia pacientes, programas de tratamento, agendamento).

## Commands

```bash
# Desenvolvimento — sobe Laravel + queue + Pail logs + Vite concorrentes
composer run dev

# Build / type check / lint / format
npm run build
npm run types
npm run lint
npm run format
./vendor/bin/pint     # PHP formatter

# Testes
composer run test     # PHPUnit (backend)
npm run test          # Vitest (frontend)
npm run test:watch
bin/code-review [nível] [alvo]   # /code-review numa sessão nova (padrão: high, diff atual)

# Navegador headless (skill qa-navegador; 1ª vez: cd tools/playwright && npm install)
node tools/playwright/screenshot.mjs 'http://localhost:8000/clinica/pacientes' impl
node tools/playwright/flow.mjs roteiro.json            # fluxo caçando erro (--video só para bug)
node tools/playwright/frames.mjs video.webm --at 8,17  # vídeo → storyboard.png
php tools/playwright/qa-mestre/usuarios.php clinica --clinica <id> --alvo <tarefa>  # usuários QA por papel (skill qa-mestre)
node tools/playwright/qa-mestre/campos.mjs '<url>' --click '<abrir>'               # campos inválidos por tipo e --botao (guia: tools/playwright/qa-mestre/README.md)
node tools/playwright/listagem.mjs '<url>'                                         # padrões de listagem: célula vazia, formato, Buscar, tempo (testador-de-tela)
```

## Várias tarefas ao mesmo tempo (Docker por worktree)

`bin/fisio-app` dá a cada pasta (checkout ou `git worktree`) o próprio PHP,
Postgres e fila no Docker, com portas sorteadas: `fisio-app new <tarefa>` cria a
worktree `../fisioweb-<tarefa>` e sobe tudo; `fisio-app remove <tarefa>` apaga.
Numa worktree, o `CLAUDE.local.md` (Claude Code) ou a regra
`.cursor/rules/ambiente-docker.mdc` (Cursor) da pasta diz como testar e ver no
navegador. Detalhes em [`docker/README.md`](docker/README.md).

## Cursor Cloud

Ambiente versionado em `.cursor/environment.json` (Dockerfile + `cloud-agent-install.sh`).
O Build roda o mesmo fluxo do CI: `composer install`, `npm install`, `npm run build`,
`.env` a partir de `.env.example`, `key:generate`, `jwt:secret` se faltar, migrate em
SQLite e `./vendor/bin/phpunit` (igual ao job `tests` do GitHub Actions).

**Secrets no dashboard** ([Cloud Agents → Secrets](https://cursor.com/dashboard/cloud-agents)):
só se a tarefa precisar de integração real (R2, Google OAuth, WhatsApp, etc.). Tarefas
só de código/teste costumam bastar com o `.env.example` (SQLite, `MAIL_MAILER=log`).

**Verificar mudança:** `bash bin/verificar.sh` (ou `composer run test` + `npm run test -- --run`).

**Dev server na VM (smoke no browser):** `php artisan serve --host=0.0.0.0 --port=8000` e
`npm run dev` em terminal separado; usar port forwarding no painel do agente.

Não use `bin/fisio-app` / Docker local na nuvem — é fluxo de worktree no Mac.

## Initial Setup

```bash
composer install && npm install
cp .env.example .env
php artisan key:generate
php artisan jwt:secret
php artisan migrate
npm run build
```

## Stack

| Área | Tecnologia |
|------|-----------|
| Backend | Laravel 12, PHP 8.2+, PHPUnit 11, Mockery 1.6 |
| Auth | JWT (tymon/jwt-auth) com guards `admin` + `clinic` |
| DB | MySQL/PostgreSQL via Eloquent |
| Filas | Laravel Queues (default redis/sync) |
| Storage | Cloudflare R2 (S3-compatible) |
| PDF | barryvdh/laravel-dompdf |
| Frontend | React 19, TypeScript strict, Vite |
| Roteamento | react-router-dom v6 (`createBrowserRouter` + loaders) |
| Estado servidor | TanStack Query v5 |
| HTTP | axios singleton (`apiClient` com JWT interceptor + auto-refresh) |
| Forms | React Hook Form + Zod |
| UI | shadcn/ui (Radix) + Tailwind + lucide-react |
| Toasts | sonner |
| Testes FE | Vitest 4 + @testing-library/react 16 |

## Estrutura de pastas (alto nível)

```
modules/                            # módulos backend (NÃO em app/Modules)
├── Admin/                          # admin auth, clinics, plans, features, exercises catalog
├── Clinic/                         # clinic auth, patients, treatment plans, scheduling
├── Patient/                        # paciente final
├── Media/                          # vídeo/mídia
├── Pdf/                            # geração de PDF
├── Cloudflare/                     # R2 storage
└── WhatsApp/                       # Twilio/WhatsApp

resources/js/                       # frontend SPA
├── domain/                         # entidades puras (camelCase)
├── application/                    # hooks React Query + ports + use-cases puros
├── infrastructure/                 # apiClient + repositórios concretos
├── pages/{admin,clinic}/<recurso>/ # páginas: EntityListPage/NewPage/EditPage
├── components/{ui,admin,clinic}/   # UI
├── contexts/AuthContext.tsx        # sessão JWT
├── routes/                         # RouteObject[] por contexto + recurso
└── App.tsx                         # createBrowserRouter
```

Path alias: `@` → `resources/js/` (definido em `tsconfig.json` e `vite.config.ts`).

## Skill Map — sempre consulte antes de implementar

Skills vivem só em **`.claude/skills/`** e subagentes só em **`.claude/agents/`** (fonte única). O Claude Code e o Cursor leem essas pastas diretamente; o Antigravity lê `.claude/skills/` via `.agents/skills.json` e registra os subagentes por pontes finas em `.agents/plugins/fisioweb/agents/` (que apontam para `.claude/agents/`). Não crie cópias de skills em `.cursor/skills/` nem `.agents/skills/`, nem duplique o conteúdo de subagentes em `.cursor/agents/` ou `.agents/`: uma cópia em `.cursor/` passa na frente da `.claude/` no Cursor e cópias saem de sincronia. Cada skill tem `SKILL.md` (resumo + decisão rápida) e `references/`. No frontmatter de subagente, escreva a `description` numa linha só: o Cursor não lê o bloco `>` de várias linhas.

### Backend
| Vou fazer | Skill |
|-----------|-------|
| SOLID, Clean Code, DTO, Service/UseCase, inversão de dependência e separação de camadas | [`backend-clean-code`](.claude/skills/backend-clean-code/SKILL.md) |
| Fronteira entre módulos backend, CRUD dentro do módulo, contratos públicos, eventos, ADR e extração futura | [`architecture-paradigm-modular-monolith`](.claude/skills/architecture-paradigm-modular-monolith/SKILL.md) |
| Modelar Eloquent (Model, scopes, casts, observers, relacionamentos, transações) | [`laravel-eloquent`](.claude/skills/laravel-eloquent/SKILL.md) |
| Job async (WhatsApp, PDF, upload R2, e-mail) | [`laravel-queues`](.claude/skills/laravel-queues/SKILL.md) |
| Tipos modernos (Enum, DTO readonly, Value Object, match, never) | [`php-modern`](.claude/skills/php-modern/SKILL.md) |
| Postgres: migration, índice, tipo de coluna, query lenta e `EXPLAIN`, lock e deadlock, paginação, upsert | [`postgres`](.claude/skills/postgres/SKILL.md) |
| Testes PHPUnit + Mockery + Laravel fakes | [`php-testing`](.claude/skills/php-testing/SKILL.md) |

### Frontend
| Vou fazer | Skill |
|-----------|-------|
| Estrutura DDD (domain → application → infra → page → route) | [`frontend-ddd`](.claude/skills/frontend-ddd/SKILL.md) |
| Hooks customizados, performance, React 19 (useActionState, useOptimistic, use()) | [`frontend-react`](.claude/skills/frontend-react/SKILL.md) |
| Testes Vitest + React Testing Library | [`frontend-testing`](.claude/skills/frontend-testing/SKILL.md) |
| **UI: componentes, cores, sidebar, popover, cursor, layouts** | [`frontend-ui-patterns`](.claude/skills/frontend-ui-patterns/SKILL.md) |
| **Telas v2: design system `@/components/ds` (tokens `--ds-*`, Poppins, dark mode)** | [`design-system`](.claude/skills/design-system/SKILL.md) |
| ListPage com DataTable, Forms RHF+Zod, Dialog, componentes custom | [`forms-shadcn`](.claude/skills/forms-shadcn/SKILL.md) |
| Usar `apiClient`, criar Repository, JWT multi-guard, impersonation | [`api-client`](.claude/skills/api-client/SKILL.md) |

### Cross-cutting
| Vou fazer | Skill |
|-----------|-------|
| Revisão de segurança e autorização (Policies, `clinic_id`, permissions.ts, RequireClinicAdmin) | [`security-audit`](.claude/skills/security-audit/SKILL.md) |
| Protótipo descartável para responder uma dúvida de desenho (lógica/estado em HTML único, ou variantes de UI via `?variant=`) | [`prototype`](.claude/skills/prototype/SKILL.md) |
| Testar tela no navegador, smoke test de tela, caçar bug, gravar ou assistir vídeo de bug (`tools/playwright/`, Chromium headless) | [`qa-navegador`](.claude/skills/qa-navegador/SKILL.md) |
| Revisão da branch inteira antes da PR (3 instâncias paralelas do `revisor-codigo` + `lacunas` + `verificador-de-achados` + teste vermelho) | [`revisao-codigo`](.claude/skills/revisao-codigo/SKILL.md) |
| QA de aceite por modo (`testes`, `tela`, `prototipo`, `quebrar`, `acesso`; ex.: `/qa-mestre prototipo` só compara com o protótipo): conferir os critérios de aceite da entrega com vídeo e decidir se dispensa o QA humano; mostra o plano de fatias com tempo e tokens, o operador escolhe quais rodar, e pergunta antes de cada rodada nova (`docs/ai-harness/DEFINICAO_DE_QA.md`; só o usuário chama) | [`qa-mestre`](.claude/skills/qa-mestre/SKILL.md) |

### Diagnóstico e arquitetura
| Vou fazer | Skill |
|-----------|-------|
| Levantar pontos de melhoria e candidatos a refatoração (relatório HTML com antes e depois; só o usuário chama) | [`improve-codebase-architecture`](.claude/skills/improve-codebase-architecture/SKILL.md) |
| Desenhar a interface de um módulo, decidir onde fica a costura, desenhar duas vezes antes de refatorar | [`codebase-design`](.claude/skills/codebase-design/SKILL.md) |
| Auditar o débito técnico com arquivo e linha em `.ai-workbench/TECH_DEBT_AUDIT.md` (só o usuário chama) | [`tech-debt-audit`](.claude/skills/tech-debt-audit/SKILL.md) |
| Explicar uma área antiga em linguagem simples, glossário (`docs/glossario.md`) e ADR | [`domain-modeling`](.claude/skills/domain-modeling/SKILL.md) |
| Investigar bug, teste falhando ou comportamento estranho antes de sair corrigindo | [`systematic-debugging`](.claude/skills/systematic-debugging/SKILL.md) |
| Resolver conflito de merge ou rebase (trazer a `main` para a branch da worktree ou levar a branch de volta) | [`conflitos-de-merge`](.claude/skills/conflitos-de-merge/SKILL.md) |
| Bug simples ou ajuste pequeno fora do ciclo (três linhas, teste vermelho, correção mínima) | [`correcao-rapida`](.claude/skills/correcao-rapida/SKILL.md) |

### Produto e negócio (fora do ciclo do harness)

Estas skills não fazem parte do ciclo (`refinar` → … → `revisao-adversaria`), não contam para a Definição de Pronto e não mudam código: entregam análise ou texto. Só rodam quando o usuário chamar; não sugira nem rode por conta própria. Se o resultado virar funcionalidade, ela entra no ciclo pelo `refinar`, como qualquer pedido.

| Vou fazer | Skill |
|-----------|-------|
| Decidir preço e planos (Start, Performance, Premium), o que entra em cada um, cobrança por usuário, aumento de preço, página de preços | [`pricing`](.claude/skills/pricing/SKILL.md) |
| Desenhar ou melhorar sequências e textos de e-mail: boas-vindas e primeiros passos da clínica, reativação, comunicação com o paciente (com os cuidados de LGPD) | [`emails`](.claude/skills/emails/SKILL.md) |
| Mapear a jornada da clínica, do fisioterapeuta, da secretária ou do paciente num trecho do produto, sem inventar dado de pesquisa | [`jornada-do-cliente`](.claude/skills/jornada-do-cliente/SKILL.md) |

## Princípios não-negociáveis

1. **Backend é fonte de verdade.** Frontend nunca decide autorização efetiva, validação de segurança, ou regra de negócio crítica. Frontend esconde para UX; backend protege para valer.
2. **Backend limpo por padrão.** Controller não pensa; Service/UseCase decide; Repository busca/salva; DTO transporta; Entity/Model protege regra pequena; Interface desacopla. Veja [`backend-clean-code`](.claude/skills/backend-clean-code/SKILL.md).
3. **Monólito modular no backend.** Módulos não importam internals de outros módulos para regra de negócio. Veja [`architecture-paradigm-modular-monolith`](.claude/skills/architecture-paradigm-modular-monolith/SKILL.md).
4. **Camadas separadas no frontend.** Loader chama `application/`, nunca `infrastructure/`. Página não importa `apiClient`. Veja [`frontend-ddd`](.claude/skills/frontend-ddd/SKILL.md).
5. **`apiClient` é o único caminho HTTP.** Sem `fetch` direto. Veja [`api-client`](.claude/skills/api-client/SKILL.md).
6. **Domain puro.** `domain/` só tem entidade em camelCase, sem `_at`, sem `ApiXxx`, sem `WriteDto`, sem constantes de UI.
7. **Form com 2+ campos → RHF + Zod.** Algumas pages legadas usam `useState` (ex.: `FeatureNewPage`) — não copiar. Veja [`frontend-ddd/references/forms.md`](.claude/skills/frontend-ddd/references/forms.md).
8. **Comentários:** não escreva comentário por padrão. O código se explica por nome e estrutura. Só ficam: tipagem tanto no frontend quando no backend exemplo (`@param`, `@return`, `@throws`, `@var` com shape de array) e um comentário curto quando o motivo for difícil de entender (lock, réplica, bug de terceiro, regra que o código não mostra). **Nunca** comente o que o código faz, id de tarefa ou decisão (`D36`, `tarefa 008`, `001`), nem o passo a passo do assert em teste. Vale para PHP, TS, Vue, CSS e testes. Na dúvida, apague.

## Code Style

- **PHP:** Laravel Pint (`./vendor/bin/pint`). Sem `declare(strict_types=1)` por convenção atual — ver [`php-modern`](.claude/skills/php-modern/SKILL.md). Null com `is_null()` / `!is_null()`; string vazia com `empty()` / `!empty()`.
- **JS/TS:** Prettier (4 espaços, single quotes, organized imports), ESLint, TypeScript strict.
- **Tipos:** entidades de negócio só em `domain/`. Sem `any` novo sem justificativa.

## `.env` e segredos

O agente pode ler o `.env` (para saber a `APP_URL`, o banco, a fila). O que não
pode é **mostrar valor dele na conversa**: senha, token, chave, segredo ou URL
com credencial. Para citar uma chave, use só o nome (`DB_PASSWORD`), nunca o
valor. Se um valor aparecer na conversa (na saída de um comando, por exemplo),
avise o usuário na hora, dizendo qual chave apareceu. Nunca commite o `.env`.

## Referências complementares

- `frontend-standards-fisio.md` — documento original de padrões frontend (mantido como histórico; a fonte canônica agora são as skills).

<!-- BEGIN ai-harness -->
## Antes de começar: vibe code ou spec

Todo **pedido novo do usuário** que muda código começa com uma pergunta, feita
com a ferramenta de pergunta do agente (`AskUserQuestion` no Claude Code,
`ask_question` no Antigravity) ou em texto com as opções numeradas:

1. **Classifique** o pedido: bug, ajuste (tela, texto, regra pequena) ou
   funcionalidade.
2. **Recomende** um caminho, com o motivo em uma linha:
   - **Vibe code** (skill `correcao-rapida`): bug com reprodução clara ou ajuste
     pequeno, sem migration, sem endpoint novo nem mudança no formato da
     resposta, sem mexer em Policy, guard, papel ou filtro por `clinic_id` ou
     por paciente, sem cruzar módulos, até uns 5 arquivos.
   - **Spec** (o ciclo abaixo): todo o resto. Para bug de isolamento entre
     clínicas, de permissão ou de dado de paciente, a recomendação é sempre
     Spec, por menor que pareça.
3. **Pergunte** "Vibe code ou Spec?", com a recomendação como primeira opção, e
   siga a escolha do usuário. Se ele escolher Vibe code onde você recomendou
   Spec, diga o risco numa linha e siga.

Não pergunte quando:

- o usuário já disse o caminho: `vibe:` ou `spec:` no começo do pedido, ou em
  palavras;
- o problema apareceu **durante** um processo em andamento (implementar uma
  tarefa, smoke test, revisão adversária, correção rápida). Ele não é pedido
  novo e segue a regra do próprio processo: corrija na tarefa, se for dela, ou
  registre no `DEFERRED.md` da feature (ou da raiz) e avise o usuário. Nunca
  abra um caminho novo por conta própria por causa dele;
- o pedido não muda código: pergunta, explicação, documentação ou o próprio
  harness (skills, regras, hooks).

## Ciclo de trabalho

Cada etapa tem uma skill em `.claude/skills/`, e cada uma diz qual é a próxima:

`refinar` (grava cada decisão no `decisoes.md` da feature) → `escrever-plano`
(cria a pasta, se ainda não existe, com `README.md` e `plans/`) →
`criar-tarefas` (salva em `tasks/` da feature e confere que toda história do
plano virou tarefa) → `implementar-tarefa` (teste primeiro, termina na
Definição de Pronto) → `revisao-adversaria`.

O QA de aceite (skill `qa-mestre`) fica fora do ciclo e da Definição de Pronto:
só roda quando o desenvolvedor chama. Não sugira nem rode por conta própria.

Cada feature tem a própria pasta em `.ai-workbench/` com `README.md`,
`decisoes.md`, `plans/`, `tasks/`, `evidence/`, `review/`, `qa/` e `DEFERRED.md`; a
raiz tem um `DEFERRED.md` para o que não pertence a nenhuma feature. Detalhes
na seção "Pasta de trabalho" da Definição de Pronto.

## Definição de Preparado

Antes de começar, a feature e a tarefa passam por
`docs/ai-harness/DEFINITION_OF_READY.md`: a `refinar` só termina quando a seção
1 passa, conferida pelo subagente `revisor-de-requisitos`, e a `criar-tarefas`
só salva uma tarefa que passa na seção 2. Faltou um item, pergunte ao usuário.

## Definição de Pronto

Uma tarefa **não** está pronta só porque o código roda. Antes de dizer que
terminou, passe por cada item que se aplica de
`docs/ai-harness/DEFINITION_OF_DONE.md` e só afirme que está pronto quando todos
passarem, dizendo qual item pulou e por quê.

Dois itens são os mais fáceis de pular:

- **Smoke test com evidência** em `.ai-workbench/<feature>/evidence/<tarefa>/`, com o
  `SUMMARY.md` que o revisor lê, incluindo o caso de outra clínica. Pulou? Diga
  o motivo também no pedido ao revisor.
- **Revisão adversária** com a skill `revisao-adversaria`, até o veredito
  APROVADO, no máximo 3 rodadas.

`bash bin/verificar.sh` roda os testes e as verificações nos arquivos que
mudaram desde a `main`. O que ficar fora do escopo vai para o `DEFERRED.md` da
feature na hora em que a decisão for tomada.
<!-- END ai-harness -->
