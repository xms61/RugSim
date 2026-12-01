---
status: draft
last-verified: 2026-10-14
---

# Design docs

Technical decisions and why they were made, one doc per decision, named after it (for example `storage-choice.md`). Each doc gets a row here; the doc checks fail when a row is missing or its status differs from the doc's.

Write one only when the decision is all three of these:
1. **Hard to reverse:** changing your mind later costs real work.
2. **Surprising without context:** a future reader would ask why it was done this way, and might "fix" it.
3. **A real trade-off:** there were genuine alternatives, and this one won for reasons.

If any is missing, skip the doc; an exec plan's decision log is enough for smaller calls. A design doc can be one paragraph: the context, the decision, and why. Add the rejected alternatives only when someone would otherwise propose them again, and constraints the code can't show, such as a compliance rule or a partner's API contract.

| Doc | Status | Summary |
| :-- | :-- | :-- |
| [Core beliefs](core-beliefs.md) | draft | How the repo is run so that agents can do most of the work safely |
| [Game data stays local](game-data-stays-local.md) | draft | The game's data and art are imported from the local install into git-ignored files, never committed |
| [Combat rules](combat-rules.md) | draft | The rules no game file holds: tick rates, Shield, Haste, Slow, Freeze, crit, Flying, Enrage, draws, each marked owner, researched, data or assumed |
| [Engine interprets game data](engine-interprets-game-data.md) | draft | The fight engine runs any item from the game's ability JSON instead of hand-written item code, and reports what it can't run |
