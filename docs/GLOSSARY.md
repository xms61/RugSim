---
status: draft
last-verified: 2026-12-01
---

# Glossary

RugSim's own terms, for code, tickets and docs. Where the game's data uses another word, the mapping is in [GAME_DATA.md](GAME_DATA.md); only the importer uses the game's words.

## Language

### Builds

**Board**:
A player's row of up to 10 sockets whose **Items** fight; their order matters, because items affect their neighbours. The game's data calls it the Hand.
_Avoid_: hand, carpet

**Stash**:
A player's storage for **Items** that don't fight. A **Fight** ignores it.

**Item**:
A card placed on the **Board**, with a size, a tier and optionally an enchantment, that acts during a **Fight**.

**Skill**:
A card a player holds off the **Board** that adds its effects to a **Fight** without taking a socket.

**Build**:
The **Items** on a **Board**, with their tiers and enchantments, plus the **Skills** and the player level: what a user assembles, saves and compares.

### Fights

**Fight**:
One simulated battle between a **Build** and an **Enemy**, from the start until one side dies or time runs out.

**Enemy**:
The opponent a **Build** is tested against: an **Archetype** or a **Monster**.

**Archetype**:
A configurable **Enemy** built around one play style, such as Shield, Poison or Burn, with a health and a level that scale it.

**Monster**:
An **Enemy** taken from the game's own data, with its **Board**, **Skills** and health.

### Screens

**Workspace**:
The main screen, where a user edits a **Build**, picks an **Enemy** and sees the **Fight**'s results update as they go.

**Compare view**:
The screen that sets saved **Builds** side by side against one **Enemy**, or one **Build** against every **Archetype**.
