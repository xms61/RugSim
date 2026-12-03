import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// "Do all of these": `TActionAnd`, on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const fired = { $type: 'TTriggerOnCardFired' };
const self = { $type: 'TTargetCardSelf' };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const both = (...actions: Record<string, unknown>[]) => ({ $type: 'TActionAnd', Actions: actions });
const hit = (value: number) => ({ $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(value) });
const burn = (value: number) => ({ $type: 'TActionPlayerBurnApply', Target: opponent, Value: fixed(value) });

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
  };
}

const run = (player: FightCard[], enemy: FightCard[], maxMs: number, seed = 1) =>
  simulateFight({
    player: { health: 5000, cards: player },
    enemy: { health: 5000, cards: enemy },
    constants,
    seed,
    maxMs,
  });

describe('doing all of several actions', () => {
  it('does each in turn (Bomb Voyage: Damage and Burn)', () => {
    const bomb = card('bomb', 0, { CooldownMax: 1000 }, [{ Trigger: fired, Action: both(hit(10), burn(3)) }]);
    const result = run([bomb], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.cardKey === 'bomb').map((e) => [e.kind, e.amount])).toEqual([
      ['use', 1],
      ['damage', 10],
      ['burn', 3],
    ]);
  });

  it('crits every part a crit multiplies, on one roll', () => {
    const sure = card('sure', 0, { CooldownMax: 1000, CritChance: 100 }, [
      { Trigger: fired, Action: both(hit(10), burn(3)) },
    ]);
    const result = run([sure], [], 1000);
    expect(
      result.events.filter((e) => e.kind === 'damage' || e.kind === 'burn').map((e) => [e.amount, e.crit]),
    ).toEqual([
      [20, true],
      [6, true],
    ]);
    expect(result.byCard.sure?.crits).toBe(1);
  });

  it('rolls a crit for a triggered one that holds a part a crit multiplies', () => {
    const watcher = card('watcher', 1, { CritChance: 100 }, [
      {
        Trigger: {
          $type: 'TTriggerOnItemUsed',
          Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand', ExcludeSelf: true },
        },
        Action: both(hit(10)),
      },
    ]);
    // Only an Item with a cooldown can crit.
    const result = run(
      [
        card('clock', 0, { CooldownMax: 1000 }, []),
        { ...watcher, attributes: { CooldownMax: 60000, CritChance: 100 } },
      ],
      [],
      1000,
    );
    expect(result.byCard.watcher?.damage).toBe(20);
  });

  const tempoCost = { $type: 'TActionCostPlayerAttribute', PlayerAttributeType: 'Tempo', Value: fixed(1) };
  const tempo = (item: FightCard): FightCard => ({ ...item, hiddenTags: ['TempoReference'] });

  it('pays its own cost once, for all of them', () => {
    const pair = card('pair', 0, { CooldownMax: 3000 }, [
      { Trigger: fired, Action: { ...both(hit(10), hit(5)), Cost: tempoCost } },
    ]);
    // 2 Tempo by 3 s (1.05 and 2.1 s), and one use: 1 spent.
    const result = run([tempo(pair)], [], 3000);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.pair?.damage).toBe(15);
    expect(result.final.player.tempo).toBe(1);
  });

  it('pays a part’s cost when that part runs, and skips it when its player can’t pay (Amp)', () => {
    const amp = card('amp', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: both(hit(1), { ...hit(10), Cost: tempoCost }, hit(100)) },
    ]);
    // At 1 s there is no Tempo yet (the first comes at 1.05 s); at 2 s there is 1.
    const result = run([tempo(amp)], [], 2000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => [e.t, e.amount])).toEqual([
      [1000, 1],
      [1000, 100],
      [2000, 1],
      [2000, 10],
      [2000, 100],
    ]);
    expect(result.final.player.tempo).toBe(0);
  });

  it('reports a part it cannot run, an empty list, a transform among them, and a triggered attribute change', () => {
    const used = { $type: 'TTriggerOnItemUsed', Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' } };
    const gain = {
      $type: 'TActionCardModifyAttribute',
      AttributeType: 'DamageAmount',
      Operation: 'Add',
      Value: fixed(1),
      Target: self,
    };
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: both(hit(1), { $type: 'TActionCardUnknown' }) },
      { Trigger: fired, Action: both() },
      { Trigger: fired, Action: both(hit(1), { $type: 'TActionCardTransform', Target: self }) },
      { Trigger: used, Action: both(hit(1), gain) },
      // Under "when used" an attribute change runs.
      { Trigger: fired, Action: both(hit(1), gain) },
    ]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'action TActionCardUnknown is not simulated yet',
      'an empty list of actions is not simulated yet',
      'a transform among several actions is not simulated yet',
      'an attribute change among several triggered actions is not simulated yet',
    ]);
  });

  it('still does the rest when an earlier part Destroys its Item (Sunlight Vault)', () => {
    const vault = card('vault', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: both({ $type: 'TActionCardDisable', Target: self }, hit(10)) },
    ]);
    const result = run([vault], [], 1000);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => e.target)).toEqual(['vault']);
    expect(result.byCard.vault?.damage).toBe(10);
  });
});
