---
name: codebase-design
description: Shared vocabulary for designing deep modules. Use when the user wants to design or improve a module's interface, find deepening opportunities, decide where a seam goes, make code more testable or AI-navigable, or when another skill needs the deep-module vocabulary.
---

# Codebase Design

## No fisioweb

Esta seção vale por cima do texto original, que está abaixo dela. Origem: `mattpocock/skills@5beb35b`, `skills/engineering/codebase-design`.

- **Escreva em português.** Use os termos assim, sempre os mesmos:

  | Original | No fisioweb |
  |---|---|
  | module | módulo |
  | interface | interface |
  | implementation | implementação |
  | depth, deep, shallow | profundidade, profundo, raso |
  | seam | costura |
  | adapter | adaptador |
  | leverage | alavancagem |
  | locality | localidade |

- **"Módulo" aqui não é `modules/*`.** Nesta skill, módulo é qualquer coisa com interface e implementação (uma função, um Service, um hook, uma pasta). Quando falar de `modules/Clinic`, `modules/Admin` etc., diga **módulo backend**. A palavra **fronteira** fica reservada para a divisa entre módulos backend, como na skill `architecture-paradigm-modular-monolith`. Isso bate com o original, que evita "boundary" pelo mesmo motivo.
- **As regras do projeto valem por cima das propostas.** Um desenho novo não pode furar:
  - `architecture-paradigm-modular-monolith`: um módulo backend não usa Model, Repository ou tabela de outro;
  - `backend-clean-code`: Controller não pensa, Service/UseCase decide, Repository busca e salva;
  - `frontend-ddd`: loader chama `application/`, página não importa `apiClient`, `domain/` é puro.

  Se a melhor interface pede para furar uma dessas regras, diga isso como conflito, igual a um ADR (veja `docs/adr/`), em vez de propor como se fosse permitido.
- **"Um adaptador é costura hipotética" não derruba as Interfaces de Repository do backend.** No fisioweb, toda Interface de Repository tem o adaptador Eloquent e o mock do Mockery nos testes, ou seja, dois adaptadores. Não proponha apagar essas Interfaces por terem "um adaptador só".
- **Categorias de dependência no fisioweb** ([DEEPENING.md](DEEPENING.md)):
  - substituível localmente: o banco nos testes PHPUnit com `RefreshDatabase`;
  - externa de verdade (mock): Twilio/WhatsApp, Cloudflare R2, Google Calendar e o envio de e-mail. Entram por Interface ligada no ServiceProvider do módulo.
- **"Aceite a dependência, não crie"**, em PHP, é injeção pelo construtor de uma Interface ligada no ServiceProvider. No React, é receber pela prop ou pelo hook de `application/`.
- **Desenhar duas vezes** ([DESIGN-IT-TWICE.md](DESIGN-IT-TWICE.md)): os subagentes (no Antigravity, `invoke_subagent` com `TypeName: "research"` em paralelo) recebem também os caminhos das skills do projeto que valem para a área (backend ou frontend). O desenho escolhido vai para o `decisoes.md` da feature (skill `refinar`). Se cumprir os três critérios de ADR da skill `domain-modeling`, vira ADR em `docs/adr/`.
- **Glossário:** onde o texto diz `GLOSSARY.md`, use `docs/glossario.md` (skill `domain-modeling`).

Design **deep modules**: a lot of behaviour behind a small interface, placed at a clean seam, testable through that interface. Use this language and these principles wherever code is being designed or restructured. The aim is leverage for callers, locality for maintainers, and testability for everyone.

## Glossary

Use these terms exactly: don't substitute "component," "service," "API," or "boundary." Consistent language is the whole point.

**Module**: anything with an interface and an implementation. Deliberately scale-agnostic: a function, class, package, or tier-spanning slice. _Avoid_: unit, component, service.

**Interface**: everything a caller must know to use the module correctly: the type signature, but also invariants, ordering constraints, error modes, required configuration, and performance characteristics. _Avoid_: API, signature (too narrow, they refer only to the type-level surface).

**Implementation**: what's inside a module, its body of code. Distinct from **Adapter**: a thing can be a small adapter with a large implementation (a Postgres repo) or a large adapter with a small implementation (an in-memory fake). Reach for "adapter" when the seam is the topic; "implementation" otherwise.

**Depth**: leverage at the interface. The amount of behaviour a caller (or test) can exercise per unit of interface they have to learn. A module is **deep** when a large amount of behaviour sits behind a small interface, **shallow** when the interface is nearly as complex as the implementation.

**Seam** _(Michael Feathers)_: a place where you can alter behaviour without editing in that place; the *location* at which a module's interface lives. Where to put the seam is its own design decision, distinct from what goes behind it. _Avoid_: boundary (overloaded with DDD's bounded context).

**Adapter**: a concrete thing that satisfies an interface at a seam. Describes *role* (what slot it fills), not substance (what's inside).

**Leverage**: what callers get from depth. More capability per unit of interface they learn. One implementation pays back across N call sites and M tests.

**Locality**: what maintainers get from depth. Change, bugs, knowledge, and verification concentrate in one place rather than spreading across callers. Fix once, fixed everywhere.

## Deep vs shallow

**Deep module** = small interface + lots of implementation:

```
┌─────────────────────┐
│   Small Interface   │  ← Few methods, simple params
├─────────────────────┤
│                     │
│  Deep Implementation│  ← Complex logic hidden
│                     │
└─────────────────────┘
```

**Shallow module** = large interface + little implementation (avoid):

```
┌─────────────────────────────────┐
│       Large Interface           │  ← Many methods, complex params
├─────────────────────────────────┤
│  Thin Implementation            │  ← Just passes through
└─────────────────────────────────┘
```

When designing an interface, ask:

- Can I reduce the number of methods?
- Can I simplify the parameters?
- Can I hide more complexity inside?

## Principles

- **Depth is a property of the interface, not the implementation.** A deep module can be internally composed of small, mockable, swappable parts; they just aren't part of the interface. A module can have **internal seams** (private to its implementation, used by its own tests) as well as the **external seam** at its interface.
- **The deletion test.** Imagine deleting the module. If complexity vanishes, it was a pass-through. If complexity reappears across N callers, it was earning its keep.
- **The interface is the test surface.** Callers and tests cross the same seam. If you want to test *past* the interface, the module is probably the wrong shape.
- **One adapter means a hypothetical seam. Two adapters means a real one.** Don't introduce a seam unless something actually varies across it.

## Designing for testability

Good interfaces make testing natural:

1. **Accept dependencies, don't create them.**

   ```typescript
   // Testable
   function processOrder(order, paymentGateway) {}

   // Hard to test
   function processOrder(order) {
     const gateway = new StripeGateway();
   }
   ```

2. **Return results, don't produce side effects.**

   ```typescript
   // Testable
   function calculateDiscount(cart): Discount {}

   // Hard to test
   function applyDiscount(cart): void {
     cart.total -= discount;
   }
   ```

3. **Small surface area.** Fewer methods = fewer tests needed. Fewer params = simpler test setup.

## Relationships

- A **Module** has exactly one **Interface** (the surface it presents to callers and tests).
- **Depth** is a property of a **Module**, measured against its **Interface**.
- A **Seam** is where a **Module**'s **Interface** lives.
- An **Adapter** sits at a **Seam** and satisfies the **Interface**.
- **Depth** produces **Leverage** for callers and **Locality** for maintainers.

## Rejected framings

- **Depth as ratio of implementation-lines to interface-lines** (Ousterhout): rewards padding the implementation. We use depth-as-leverage instead.
- **"Interface" as the TypeScript `interface` keyword or a class's public methods**: too narrow: interface here includes every fact a caller must know.
- **"Boundary"**: overloaded with DDD's bounded context. Say **seam** or **interface**.

## Going deeper

- **Deepening a cluster given its dependencies**, see [DEEPENING.md](DEEPENING.md): dependency categories, seam discipline, and replace-don't-layer testing.
- **Exploring alternative interfaces**, see [DESIGN-IT-TWICE.md](DESIGN-IT-TWICE.md): spin up parallel sub-agents to design the interface several radically different ways, then compare on depth, locality, and seam placement.
