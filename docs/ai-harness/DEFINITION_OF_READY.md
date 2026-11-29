# Definição de Preparado (DoR)

A Definição de Pronto (`DEFINITION_OF_DONE.md`) diz quando uma tarefa terminou.
Esta diz quando dá para **começar**: quando uma funcionalidade está pronta para
virar plano e quando uma tarefa está pronta para alguém pegar.

Faltou um item? **A IA pergunta ao usuário.** Ela nunca preenche sozinha uma
decisão que ninguém tomou.

## 1. Funcionalidade pronta para o plano

A skill `refinar` usa esta lista durante a entrevista e só para quando todos
os itens estão resolvidos. No fim, o subagente `revisor-de-requisitos`, que não
participou da entrevista, confere a lista item por item e devolve o que ficou
vago como pergunta para o usuário.

- **Quem usa e permissão:** admin do painel master, clínica (`admin`,
  `physiotherapist`, `secretary`) ou paciente? Qual papel e qual Policy liberam
  cada ação?
- **Isolamento:** o que uma clínica nunca pode ver nem alterar de outra, e o que
  um paciente nunca pode ver nem alterar de outro paciente.
- **Onde vive:** qual módulo de `modules/` é o dono do dado e da regra (e se
  outro módulo participa por contrato ou evento), qual área do SPA
  (`pages/admin`, `pages/clinic`, área do paciente) e se a tela é v1 (shadcn) ou
  v2 (`@/components/ds`).
- **Dados e LGPD:** precisa de migration? Mexe em tabela grande? Há dado antigo
  para converter? É dado de saúde (LGPD)?
- **Fila, integrações e plano:** algo roda em job (PDF, upload para R2,
  WhatsApp, Google Calendar, e-mail)? Depende de funcionalidade liberada no
  plano da clínica?
- **Critérios de sucesso:** como conferir que funcionou por teste, comando ou
  tela.
- **Fora do escopo:** o que fica explicitamente para depois.
- **Nada em aberto:** a seção "Em aberto" do `decisoes.md` saiu ou ficou vazia.

## 2. Tarefa pronta para ser pega

A skill `criar-tarefas` confere cada tarefa antes de salvar.

- **Todo critério de aceite pode ser conferido:** por um teste, um comando ou
  uma tela que alguém abre.
- **Nada depende de uma decisão que ninguém tomou.**
- **Tem o critério de outra clínica** ("Um usuário de outra clínica não vê nem
  altera nada desta funcionalidade") e, na área do paciente, também o de outro
  paciente.
- **"Histórias" preenchido:** os números das histórias do plano que a tarefa
  cobre, com cobertura conferida na tabela História → Fatias.
- **"Depende de" preenchido:** as tarefas que vêm antes, ou "Nada: pode começar
  já".
