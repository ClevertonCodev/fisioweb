---
trigger: glob
globs: "**/resources/js/components/**, **/resources/js/pages/**, **/resources/css/**"
---

# Frontend UI

**Só para telas v1.** Tela v2, `resources/js/components/ds/**` e `resources/css/ds/**` seguem [`design-system`](../../.claude/skills/design-system/SKILL.md) (componentes `Ds*`, tokens `--ds-*`). Nunca as duas bibliotecas na mesma tela.

Antes de criar ou estilizar telas v1, menus ou componentes visuais:

1. Leia [`frontend-ui-patterns`](../../.claude/skills/frontend-ui-patterns/SKILL.md)
2. Identifique e siga o arquivo canônico do repo antes de criar layout, cor ou interação nova
3. Popover flutuante = fundo claro (`bg-popover`); sidebar = escuro (`bg-sidebar`)
4. Elementos clicáveis = `cursor-pointer`
5. Forms/listagens usam [`forms-shadcn`](../../.claude/skills/forms-shadcn/SKILL.md); estrutura de feature usa [`frontend-ddd`](../../.claude/skills/frontend-ddd/SKILL.md)
