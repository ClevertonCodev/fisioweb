---
name: revisao-codigo
description: Revisa a branch inteira do fisioweb (todos os commits de todas as tarefas) antes de abrir a PR. Chama o subagente revisor-codigo em três instâncias em paralelo, cada uma com seus ângulos, procura o que faltou com o ângulo lacunas, passa os achados pelo verificador-de-achados, confirma cada Crítico e Major com um teste que fica vermelho antes da correção e corrige. Minor vai para a descrição da PR; o que já existia vai para o DEFERRED.md. Use antes de abrir a PR ou quando pedirem para revisar a branch inteira ou fazer code review da branch (funciona em Claude Code, Cursor e Antigravity sem precisar do CLI externo).
---

# Revisão da branch inteira

A revisão adversária de cada tarefa olha só a tarefa. Esta olha **todos os
commits da branch juntos** e pega o que só aparece quando as tarefas se juntam:
uma tarefa que quebra o que outra fez, uma proteção apagada, um chamador que
ficou para trás.

Quem procura os problemas é o subagente `revisor-codigo`. Esta skill o chama,
junta os relatórios, passa pelo `verificador-de-achados`, confirma com teste e
corrige.

## Como chamar os subagentes

As instruções ficam em `.claude/agents/revisor-codigo.md` e
`.claude/agents/verificador-de-achados.md`:

| Agente | Como chamar |
|---|---|
| Claude Code | ferramenta Agent com `subagent_type: "revisor-codigo"` ou `"verificador-de-achados"` |
| Cursor | os subagentes de mesmo nome, carregados de `.claude/agents/` |
| Antigravity | `invoke_subagent` com `TypeName: "revisor-codigo"` ou `"verificador-de-achados"` (carregados pelo plugin `.agents/plugins/fisioweb/`); fallback: `define_subagent` (sem `EnableWriteTools`) usando `.claude/agents/<nome>.md` |

## Passo a passo

1. **Escopo.** A base é o destino da PR (padrão: `main`). Confira com
   `git log --oneline main..HEAD` e `git diff --stat main...HEAD`, mais
   `git status` para o que ainda não foi commitado. Diff vazio: diga e pare.

2. **Revisores em paralelo.** Antes de chamar, ache o plano da feature (o
   arquivo em `.ai-workbench/<feature>/plans/`). Se existir, guarde o caminho
   para passar à instância C. Chame o subagente `revisor-codigo` em três
   instâncias **na mesma mensagem**, cada uma com a base, a branch e os ângulos
   dela:
   - A: `seguranca`, `regras-fisioweb`, `quem-chama`
   - B: `casos-de-borda`, `comportamento-removido`, `armadilhas-da-linguagem`
   - C: `lacuna-de-verificacao`, `estrutura`, `design-e-clareza`, mais
     `fidelidade-a-spec` com o caminho do plano **se houver plano**. Sem plano, C
     roda só os três primeiros.

3. **Junte e procure o que faltou.** Junte os três relatórios e tire os
   repetidos (mesmo defeito, mesmo lugar, mesmo motivo: fica um). Depois chame
   uma instância do `revisor-codigo` com o ângulo `lacunas` e a lista já sem
   repetidos.

4. **Verificador.** Chame o `verificador-de-achados` com a lista final, a base e
   a branch. Ele decide cada achado (`CONFIRMADO`, `REBAIXADO`,
   `REAL-FORA-DO-ESCOPO`, `OPCIONAL`, `FALSO`). Com mais de uns 6 achados,
   divida entre verificadores em paralelo.

5. **Confirme com teste e corrija cada Crítico e Major confirmado:**
   - **Achado com comportamento:** escreva o teste do campo "Teste que
     reproduz" e rode só ele (`php artisan test --filter=<Teste>` no backend ou
     `npx vitest run <arquivo>` no frontend). Ele tem que ficar **vermelho pelo
     motivo do achado**. Confira quantos testes rodaram: zero não é vermelho.
     Depois corrija e veja o teste ficar verde.
   - **O teste passou antes da correção:** o achado não se reproduz. Não
     corrija: mostre o achado e o teste ao usuário e pergunte o que fazer.
   - **Achado sem comportamento para testar** (nome, código morto, camada
     pulada): o verificador já confirmou. Corrija direto.
   - **Minor e `OPCIONAL`:** não corrija. Vão para a descrição da PR.
   - **`REAL-FORA-DO-ESCOPO` e a seção "Já existia" do revisor:** não corrija.
     Vão para o `.ai-workbench/DEFERRED.md` da raiz (ou da feature se pertence a
     ela).

6. **Confira a correção.** Rode `bash bin/verificar.sh`. Se corrigiu algo, chame
   mais uma instância do `revisor-codigo` só com `seguranca` e
   `regras-fisioweb`, sobre o que a correção mudou: uma correção pode abrir uma
   brecha de `clinic_id`.

7. **Registre** em `.ai-workbench/<feature>/review/branch/decisoes.md` (ou em
   `.ai-workbench/code-review/review/<branch>-decisoes.md` quando não houver
   feature): cada achado, a decisão do verificador, o teste que o reproduziu e o
   que foi feito. Sem dados pessoais de pacientes.

## Saída

Mostre ao usuário:

- quantos achados cada instância trouxe e quantos o verificador confirmou;
- o que foi corrigido, com o teste que ficou vermelho e depois verde;
- a lista de Minor, pronta para a descrição da PR;
- o que foi para o `DEFERRED.md`.

**Não faça `git add` nem commit.** Liste os arquivos alterados e sugira uma
mensagem de commit no estilo do repositório.
