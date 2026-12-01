---
name: create-verification-skill
description: Write and prove .claude/skills/verify-<app>/, the skill that drives the real app the way a user does. Use when the app gets its first user-facing feature, or the bootstrap plan reaches that step.
---

# Create a verification skill

What the verification skill must contain is in [docs/TESTING.md](../../../docs/TESTING.md#verification-skill); this is the procedure for writing it. A library skips it: its tests already call it the way its users do.

## 1. Interview the repo, not the user
Answer these from the code, scripts, docs and existing test harnesses. Ask the user only what the repo can't answer, after you have looked.
1. **Surface:** how a user meets the app: a browser UI, a CLI, an HTTP API, a desktop or mobile app.
2. **Run:** the command that starts it from an empty data directory, with migrations and seed data, and the signal that it is ready to use, not only running.
3. **Drive:** what acts on it the way a user does: a browser automation tool, a terminal driver, an HTTP client. Prefer one the repo already depends on; a new one is a dependency, so ask first.
4. **Observe:** what proves an action worked: the screen, the response, a file written, a row stored, a message sent.
5. **Isolate:** whether two instances can run side by side (ports, data directories). If not, a run drives only an instance it started itself.
6. **Sandbox:** whether the run works inside Claude Code's sandbox: a localhost server, a server reached from a later command, Docker, a browser ([AGENT_TOOLS.md](../../../docs/AGENT_TOOLS.md#settings)). Propose the settings change to the user; never route around the sandbox.

If the checkout doesn't build or start, fix that first, or stop and report what is broken.

## 2. Write the skill
1. Create `.claude/skills/verify-<app>/SKILL.md` with `name: verify-<app>` and a description that starts with the trigger: "Use to prove a change to <app> works on the running app".
2. Write the Launch, Doctor, Drive, Evidence and Cleanup sections TESTING.md lists, each with this repo's real commands and handles. Drive through stable handles such as accessible names, data attributes, routes and commands, never screen coordinates.
3. Put helper scripts beside the skill and call each through its interpreter (`node drive.mjs`), since the sandbox can't mark files under `.claude/` executable. Cleanup stops what the run started by the process ID it recorded, never by process name.

## 3. Seed the feature map
Create `features/README.md` in the skill's folder, indexing the user-facing features. Give the three to five most used features a file each, with the sections Sub-features, How to get to it (user POV), Driving it, and Gotchas; the others get an index row marked "not mapped yet".

## 4. Prove it
Run the new skill once end to end: Launch, Doctor, drive one feature, capture its evidence, Cleanup. Check that the evidence still exists and that nothing the run started is still running. Where the run went wrong, fix the skill and run it again, until one run is clean.

## 5. Finish
Run `npm run check:skills` and `npm run verify`. If this was the bootstrap plan's step, tick it. The [doc-gardening pass](../doc-gardening/SKILL.md) drives the feature map again later and fixes the skill where it has drifted.

The method follows pstack's [create-verification-skill](https://github.com/cursor/plugins/blob/main/pstack/skills/create-verification-skill/SKILL.md) skill (MIT License, Copyright (c) 2026 Lauren Tan).
