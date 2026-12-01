---
name: grill-with-docs
description: Grill the user about a plan or design in rounds of numbered questions, each with a recommended answer, and write settled terms into docs/GLOSSARY.md and hard-to-reverse decisions into design docs as they settle. Use at the start of a project or feature, when bootstrapping the repo, when a request leaves design choices open, or when the user says "grill me".
---

# Grill with docs

An interview that ends in a shared understanding and leaves it in the repo: settled terms in the glossary, hard-to-reverse decisions in design docs, the rest in the exec plan's Decision log. Finding facts is your job; the decisions are the user's.

## 1. Restate the goal
In a few sentences, say in your own words what the user wants, the problem it solves, and what "done" will look like. Let them correct it before the first round.

## 2. Map the decisions
If the work spans sessions and has no exec plan yet, create it first with Purpose and Context ([exec-plan](../exec-plan/SKILL.md), Start steps 1 and 2), so decisions have a Decision log to go to. A small change keeps them in `docs/scratch/<topic>.md` until its pull request. Then read what exists: AGENTS.md, `docs/GLOSSARY.md` if there is one, [docs/design-docs/index.md](../../../docs/design-docs/index.md), the active exec plans, and the code the topic touches. Then list the open decisions as a tree, each branching into the decisions that depend on it. The frontier is every open decision whose prerequisites are settled.

## 3. Ask in rounds
Ask the whole frontier in one round. Number the questions, give each your recommended answer and its reason, and word it so that "yes" accepts the recommendation:

```md
**Q1. <title>**: <the question, with the options if there are several>
Recommended: <answer>, because <reason>.
```

With four questions or fewer, the AskUserQuestion tool works too: put the recommended answer first and mark it. Then wait for the answers.

- A question whose answer depends on another question in the same round belongs to a later round.
- When a question needs a fact from the code, the tools or the docs, look it up, or send an Explore subagent with a fresh context, instead of asking. Ask the rest of the frontier while it runs; only the questions that depend on that fact wait.
- After each round, recompute the frontier from the answers and ask the next round.
- Stop when the frontier is empty: every branch visited and nothing silently assumed. Summarise the decisions and ask the user to confirm that you understand each other. Act on nothing before they do.

## 4. Sharpen the language as you go
- **Challenge against the glossary.** When the user uses a term in a sense that differs from `docs/GLOSSARY.md`, say so at once and ask which they mean.
- **Name fuzzy terms.** When a word could mean two things ("account": the customer, or their login?), propose one precise term.
- **Test with scenarios.** Invent concrete edge cases that force the boundary between two concepts.
- **Check the code.** When the user says how something works, check that the code agrees, and raise any contradiction.

## 5. Write it down as it settles
Write each item in the round where it settles, not in a batch at the end.
- **Glossary.** Add a settled term to `docs/GLOSSARY.md`. If the file doesn't exist yet, create it with the frontmatter from [KNOWLEDGE_BASE.md](../../../docs/KNOWLEDGE_BASE.md#doc-metadata) and give it a row in the AGENTS.md map ("Naming things in code, tickets or docs"). Only the project's own domain terms go in; general programming terms stay out.
- **Design doc.** When a decision clears the bar in [docs/design-docs/index.md](../../../docs/design-docs/index.md) (hard to reverse, surprising without context, a real trade-off), offer to write one: a file in `docs/design-docs/` named after the decision, with frontmatter, one paragraph of context, decision and reason, and a row in the index with the same status. Add the rejected alternatives only when someone would otherwise propose them again.
- **Everything else** goes in the Decision log of the exec plan the work belongs to ([PLANS.md](../../../docs/PLANS.md)); at a project start, the bootstrap plan's. A small change keeps them in its `docs/scratch/` note and copies them into the pull request description.

## 6. Hand off
Go back to where the grill started: exec-plan Start step 4 to plan the milestones, the plan step that was waiting on the decision, or the build of a small change.

Glossary format:

```md
## Language

**Order**:
A request from a **Customer** for one or more products.
_Avoid_: purchase, transaction
```

One or two sentences on what the term is, never how it is built. Bold other glossary terms inside a definition. Where several words exist for one thing, pick one and list the others under `_Avoid_`. Group terms under subheadings once clusters form.

Adapted from Matt Pocock's [grill-with-docs](https://github.com/mattpocock/skills/blob/main/skills/engineering/grill-with-docs/SKILL.md), [grilling](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md) and [domain-modeling](https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/SKILL.md) skills (MIT License, Copyright (c) 2026 Matt Pocock). The opening restatement follows pstack's [in-your-own-words](https://github.com/cursor/plugins/blob/main/pstack/skills/in-your-own-words/SKILL.md) skill (MIT License, Copyright (c) 2026 Lauren Tan).
