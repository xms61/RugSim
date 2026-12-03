import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Fixture Items shaped like the game's ability JSON (docs/GAME_DATA.md); names and numbers are invented.
// The rules they check are in docs/design-docs/combat-rules.md.

const constants: FightConstants = {
  critPercentMultiplier: 200,
  effectDelayMs: 250,
  burnDecrementPercent: 3,
  sandstorm: {
    startsAtMs: 30000,
    baseTickMs: 250,
    tickDecrementMs: 10,
    tickFloorMs: 150,
    baseDamage: 1,
    damageIncrement: 2,
  },
};

const opponent = { $type: 'TTargetPlayerRelative', TargetMode: 'Opponent' };
const self = { $type: 'TTargetPlayerRelative', TargetMode: 'Self' };
const fired = { $type: 'TTriggerOnCardFired' };

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  actions: Record<string, unknown>,
): FightCard {
  const abilities: Record<string, unknown> = {};
  for (const [id, action] of Object.entries(actions)) abilities[id] = { Id: id, Trigger: fired, Action: action };
  return { key, name: key, socket, width: 1, attributes, abilities, abilityIds: Object.keys(actions) };
}

const blade = (key = 'blade', socket = 0, extra: Record<string, number> = {}) =>
  card(
    key,
    socket,
    { CooldownMax: 2000, DamageAmount: 15, ...extra },
    { '0': { $type: 'TActionPlayerDamage', Target: opponent } },
  );

const dummy = (health: number, cards: FightCard[] = []) => ({ health, cards });

describe('simulateFight', () => {
  it('fires an Item each time its cooldown fills and ends when the Enemy reaches 0 Health', () => {
    const result = simulateFight({ player: dummy(1000, [blade()]), enemy: dummy(100), constants, seed: 1 });
    expect(result.winner).toBe('player');
    expect(result.endMs).toBe(14000);
    expect(result.byCard.blade).toMatchObject({ uses: 7, damage: 105 });
  });

  it('lets Shield absorb Damage, Burn and the sandstorm, but not Poison', () => {
    const wall = card(
      'wall',
      0,
      { CooldownMax: 1000, ShieldApplyAmount: 100 },
      {
        '0': { $type: 'TActionPlayerShieldApply', Target: self },
      },
    );
    const venom = card(
      'venom',
      0,
      { CooldownMax: 1000, PoisonApplyAmount: 5 },
      {
        '0': { $type: 'TActionPlayerPoisonApply', Target: opponent },
      },
    );
    const result = simulateFight({
      player: dummy(1000, [venom]),
      enemy: dummy(1000, [wall]),
      constants,
      seed: 1,
      maxMs: 3000,
    });
    // Poison 5 at 1 s, 10 at 2 s, 15 at 3 s; it ticks every second and ignores the enemy's Shield.
    expect(result.final.enemy.health).toBe(1000 - 5 - 10 - 15);
    expect(result.final.enemy.shield).toBe(300);
  });

  it('ticks Burn twice a second and decays it by 3%, at least 1, each tick', () => {
    const torch = card(
      'torch',
      0,
      { CooldownMax: 3000, BurnApplyAmount: 4 },
      {
        '0': { $type: 'TActionPlayerBurnApply', Target: opponent },
      },
    );
    const result = simulateFight({ player: dummy(1000, [torch]), enemy: dummy(1000), constants, seed: 1, maxMs: 5000 });
    // Burn 4 lands at 3.0 s and ticks at 3.0, 3.5, 4.0, 4.5: 4 + 3 + 2 + 1.
    expect(result.byCard.torch?.burn).toBe(10);
    expect(result.final.enemy.health).toBe(990);
  });

  it('doubles an Item cooldown speed while Hasted, halves it while Slowed and stops it while Frozen', () => {
    const hasted = card(
      'hasted',
      0,
      { CooldownMax: 8000, DamageAmount: 1 },
      { '0': { $type: 'TActionPlayerDamage', Target: opponent } },
    );
    const haster = card(
      'haster',
      1,
      { CooldownMax: 1000, HasteAmount: 8000, HasteTargets: 1 },
      {
        '0': {
          $type: 'TActionCardHaste',
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard' },
        },
      },
    );
    const freezer = card(
      'freezer',
      0,
      { CooldownMax: 1000, FreezeAmount: 2000, FreezeTargets: 1 },
      {
        '0': { $type: 'TActionCardFreeze', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    );
    const run = (player: FightCard[], enemy: FightCard[] = []) =>
      simulateFight({ player: dummy(1000, player), enemy: dummy(1000, enemy), constants, seed: 1, maxMs: 9000 });
    expect(run([hasted]).byCard.hasted?.uses).toBe(1);
    // Hasted from 1 s on (no cooldown is shorter), the 8 s Item fires at 4.5 s and 8.5 s instead of 8 s.
    expect(run([hasted, haster]).byCard.hasted?.uses).toBe(2);
    // Frozen 2 s of every second from 1 s on: it never fills.
    expect(run([hasted], [freezer]).byCard.hasted?.uses).toBe(0);
  });

  it('repeats a multicast use, and a crit doubles Damage, Burn, Poison and Shield', () => {
    const twin = blade('twin', 0, { Multicast: 2 });
    const sure = blade('sure', 0, { CritChance: 100 });
    const twinRun = simulateFight({ player: dummy(1000, [twin]), enemy: dummy(1000), constants, seed: 1, maxMs: 2500 });
    // Each Multicast hit is a use of its own (bazaardb).
    expect(twinRun.byCard.twin).toMatchObject({ uses: 2, damage: 30 });
    const critRun = simulateFight({ player: dummy(1000, [sure]), enemy: dummy(1000), constants, seed: 1, maxMs: 2000 });
    expect(critRun.byCard.sure).toMatchObject({ uses: 1, crits: 1, damage: 30 });
  });

  it('starts the sandstorm at 30 s and speeds it up, hitting both players', () => {
    const result = simulateFight({ player: dummy(1000), enemy: dummy(1000), constants, seed: 1, maxMs: 31000 });
    // Hits at 30.05, 30.30, 30.54, 30.77 and 30.99 s, each landing in its step and dealing 1 to each player.
    expect(result.final.player.health).toBe(995);
    expect(result.final.enemy.health).toBe(995);
  });

  it('gives a draw to the active player, and ends with no winner at 90 s', () => {
    const both = (key: string) =>
      card(
        key,
        0,
        { CooldownMax: 1000, DamageAmount: 50 },
        {
          '0': { $type: 'TActionPlayerDamage', Target: opponent },
        },
      );
    const draw = simulateFight({ player: dummy(50, [both('a')]), enemy: dummy(50, [both('b')]), constants, seed: 1 });
    expect(draw).toMatchObject({ winner: 'player', endMs: 1000 });
    const stall = simulateFight({ player: dummy(1e9), enemy: dummy(1e9), constants, seed: 1 });
    expect(stall).toMatchObject({ winner: null, endMs: 90000 });
  });

  it('records the Fight as snapshots for the chart', () => {
    const result = simulateFight({ player: dummy(1000, [blade()]), enemy: dummy(100), constants, seed: 1 });
    const at = (ms: number) => result.snapshots.find((s) => s.t === ms);
    expect(at(0)?.dealt.player.damage).toBe(0);
    expect(at(4000)?.dealt.player.damage).toBe(30);
    expect(result.snapshots.at(-1)?.t).toBe(14000);
  });

  it('reports abilities it cannot run yet instead of ignoring them silently', () => {
    // The action is made up: Transform, the example before, is simulated now.
    const odd = card('odd', 0, { CooldownMax: 1000 }, { '0': { $type: 'TActionCardUnknown' } });
    odd.abilities['1'] = {
      Id: '1',
      Trigger: { $type: 'TTriggerOnPlayerDied' },
      Action: { $type: 'TActionPlayerHeal' },
    };
    odd.abilityIds.push('1');
    const result = simulateFight({ player: dummy(1000, [odd]), enemy: dummy(1000), constants, seed: 1, maxMs: 1000 });
    expect(result.unsupported).toEqual([
      { cardKey: 'odd', ability: '0', reason: 'action TActionCardUnknown is not simulated yet' },
      { cardKey: 'odd', ability: '1', reason: 'trigger TTriggerOnPlayerDied is not simulated yet' },
    ]);
  });

  it('reports an aura kind it cannot run yet', () => {
    // Made up: the engine runs every aura kind in the data now.
    const glow = {
      ...blade('glow'),
      auras: { '0': { Id: '0', Action: { $type: 'TAuraActionCardUnknown' } } },
      auraIds: ['0'],
    };
    const result = simulateFight({ player: dummy(1000, [glow]), enemy: dummy(1000), constants, seed: 1, maxMs: 100 });
    expect(result.unsupported).toEqual([
      { cardKey: 'glow', ability: 'aura 0', reason: 'aura action TAuraActionCardUnknown is not simulated yet' },
    ]);
  });
});

describe('simulateFight, more rules', () => {
  const eight = (key: string, socket: number) =>
    card(
      key,
      socket,
      { CooldownMax: 8000, DamageAmount: 1 },
      { '0': { $type: 'TActionPlayerDamage', Target: opponent } },
    );
  const effect = (key: string, socket: number, type: string, amount: string, target: unknown) =>
    card(key, socket, { CooldownMax: 1000, [amount]: 90000 }, { '0': { $type: type, Target: target } });
  const left = { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard' };
  const uses = (cards: FightCard[], maxMs: number, key: string) =>
    simulateFight({ player: dummy(1000, cards), enemy: dummy(1000), constants, seed: 1, maxMs }).events.filter(
      (e) => e.kind === 'use' && e.cardKey === key,
    );

  it('records each use and each hit as events', () => {
    const result = simulateFight({ player: dummy(1000, [blade()]), enemy: dummy(100), constants, seed: 1 });
    expect(result.events.slice(0, 2)).toEqual([
      { t: 2000, kind: 'use', by: 'player', cardKey: 'blade', target: 'blade', amount: 1, crit: false },
      { t: 2000, kind: 'damage', by: 'player', cardKey: 'blade', target: 'enemy', amount: 15, crit: false },
    ]);
    expect(result.events.filter((e) => e.kind === 'use').map((e) => e.t)).toEqual([
      2000, 4000, 6000, 8000, 10000, 12000, 14000,
    ]);
  });

  it('halves cooldown speed while Slowed, and Haste with Slow cancel out', () => {
    const slow = effect('slow', 1, 'TActionCardSlow', 'SlowAmount', left);
    // Slowed from 1 s on, the 8 s Item charges 1 s, then 7 s at half speed: it fires at 15 s.
    expect(uses([eight('a', 0), slow], 17000, 'a').map((e) => e.t)).toEqual([15000]);
    const haste = effect('haste', 2, 'TActionCardHaste', 'HasteAmount', {
      $type: 'TTargetCardPositional',
      Origin: 'Self',
      TargetMode: 'AllLeftCards',
    });
    expect(uses([eight('a', 0), slow, haste], 9000, 'a').map((e) => e.t)).toEqual([8000]);
  });

  it('lets Charge advance a cooldown by its amount', () => {
    const charger = card(
      'charger',
      1,
      { CooldownMax: 1000, ChargeAmount: 1000 },
      { '0': { $type: 'TActionCardCharge', Target: left } },
    );
    expect(uses([eight('a', 0), charger], 5000, 'a').map((e) => e.t)).toEqual([4050]);
  });

  it('holds a Frozen Item that Charge filled until the Freeze ends', () => {
    const opponents = { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' };
    const freezer = card(
      'freezer',
      0,
      { CooldownMax: 3000, FreezeAmount: 2000 },
      {
        '0': { $type: 'TActionCardFreeze', Target: opponents },
      },
    );
    const charger = card(
      'charger',
      1,
      { CooldownMax: 4000, ChargeAmount: 8000 },
      {
        '0': { $type: 'TActionCardCharge', Target: opponents },
      },
    );
    // Frozen from 3 s to 5 s and Charged full at 4 s, it fires in the first step after 5 s.
    const result = simulateFight({
      player: dummy(1000, [eight('a', 0)]),
      enemy: dummy(1000, [freezer, charger]),
      constants,
      seed: 1,
      maxMs: 5500,
    });
    expect(result.events.filter((e) => e.kind === 'use' && e.cardKey === 'a').map((e) => e.t)).toEqual([5050]);
  });

  it('targets both neighbours, or a whole section', () => {
    const neighbours = effect('mid', 1, 'TActionCardHaste', 'HasteAmount', {
      $type: 'TTargetCardPositional',
      Origin: 'Self',
      TargetMode: 'Neighbor',
    });
    const both = simulateFight({
      player: dummy(1000, [eight('a', 0), neighbours, eight('b', 2)]),
      enemy: dummy(1000),
      constants,
      seed: 1,
      maxMs: 4600,
    });
    // Hasted from 1 s on, both 8 s neighbours fire at 4.5 s.
    expect([both.byCard.a?.uses, both.byCard.b?.uses]).toEqual([1, 1]);
    const freezeAll = card(
      'ice',
      0,
      { CooldownMax: 1000, FreezeAmount: 90000 },
      {
        '0': { $type: 'TActionCardFreeze', Target: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' } },
      },
    );
    const frozen = simulateFight({
      player: dummy(1000, [eight('a', 0), eight('b', 2)]),
      enemy: dummy(1000, [freezeAll]),
      constants,
      seed: 1,
      maxMs: 9000,
    });
    expect([frozen.byCard.a?.uses, frozen.byCard.b?.uses]).toEqual([0, 0]);
  });

  it('heals no higher than max Health, and Regen heals every second', () => {
    const mender = card(
      'mender',
      0,
      { CooldownMax: 1000, HealAmount: 10 },
      { '0': { $type: 'TActionPlayerHeal', Target: self } },
    );
    const healed = simulateFight({
      player: dummy(100, [mender]),
      enemy: dummy(1000, [blade('foe')]),
      constants,
      seed: 1,
      maxMs: 3000,
    });
    expect(healed.final.player.health).toBe(95);
    expect(healed.byCard.mender?.heal).toBe(10);
    const spring = card(
      'spring',
      0,
      { CooldownMax: 1000, RegenApplyAmount: 5 },
      { '0': { $type: 'TActionPlayerRegenApply', Target: self } },
    );
    const regen = simulateFight({
      player: dummy(100, [spring]),
      enemy: dummy(1000, [blade('foe')]),
      constants,
      seed: 1,
      maxMs: 2000,
    });
    expect(regen.final.player.health).toBe(95);
  });

  it('never counts Burn or Damage a card does to its own side as dealt to the Enemy', () => {
    const flare = card(
      'flare',
      0,
      { CooldownMax: 1000, BurnApplyAmount: 2, DamageAmount: 5 },
      {
        '0': { $type: 'TActionPlayerBurnApply', Target: self },
        '1': { $type: 'TActionPlayerDamage', Target: self },
      },
    );
    const result = simulateFight({ player: dummy(1000, [flare]), enemy: dummy(1000), constants, seed: 1, maxMs: 1000 });
    expect(result.final.player.health).toBe(1000 - 5 - 2);
    expect(result.dealtTotal).toEqual({
      player: { damage: 0, burn: 0, poison: 0, storm: 0 },
      enemy: { damage: 0, burn: 0, poison: 0, storm: 0 },
    });
    expect(result.byCard.flare).toMatchObject({ damage: 0, burn: 0 });
  });

  it('reports amounts it cannot read and abilities missing from the card', () => {
    const vague = card('vague', 0, { CooldownMax: 1000 }, { '0': { $type: 'TActionPlayerDamage', Target: opponent } });
    vague.abilityIds.push('9');
    const result = simulateFight({ player: dummy(1000, [vague]), enemy: dummy(1000), constants, seed: 1, maxMs: 100 });
    expect(result.unsupported).toEqual([
      { cardKey: 'vague', ability: '0', reason: 'its amount (DamageAmount) is not set at this tier' },
      { cardKey: 'vague', ability: '9', reason: 'ability 9 is listed for this tier but missing from the card' },
    ]);
  });
});
