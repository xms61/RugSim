import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Removing Burn and Poison ("Cleanse half your Burn"): `TActionPlayerBurnRemove` and `PoisonRemove`, on fixture Items
// shaped like the game's JSON (docs/GAME_DATA.md).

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
const me = { $type: 'TTargetPlayerRelative', TargetMode: 'Self' };
const fired = { $type: 'TTriggerOnCardFired' };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[] = [],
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

const run = (player: FightCard[], enemy: FightCard[], maxMs: number) =>
  simulateFight({
    player: { health: 5000, cards: player },
    enemy: { health: 5000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });

/** "Cleanse half your Burn and Poison" (Yarrow Paste): each amount an aura sets to half the player's stack. */
function cleanser(socket: number, cooldown: number, kinds: ('Burn' | 'Poison')[]): FightCard {
  const item = card(
    'cleanser',
    socket,
    // The data sets each amount to 0 at the tier and lets the aura raise it.
    { CooldownMax: cooldown, ...Object.fromEntries(kinds.map((kind) => [`${kind}RemoveAmount`, 0])) },
    kinds.map((kind) => ({ Trigger: fired, Action: { $type: `TActionPlayer${kind}Remove`, Target: me } })),
  );
  item.auras = Object.fromEntries(
    kinds.map((kind) => [
      kind,
      {
        Id: kind,
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: `${kind}RemoveAmount`,
          Operation: 'Add',
          Value: {
            $type: 'TReferenceValuePlayerAttribute',
            AttributeType: kind,
            Target: me,
            DefaultValue: 0,
            Modifier: { ModifyMode: 'Multiply', Value: fixed(0.5), ShouldRound: true },
          },
          Target: { $type: 'TTargetCardSelf' },
        },
      },
    ]),
  );
  item.auraIds = [...kinds];
  return item;
}

/** An enemy Item that applies Burn and Poison every second, before the player's Items act (it sits on the left). */
const igniter = (burn: number, poison: number) =>
  card('igniter', 0, { CooldownMax: 1000, BurnApplyAmount: burn, PoisonApplyAmount: poison }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerBurnApply', Target: opponent } },
    { Trigger: fired, Action: { $type: 'TActionPlayerPoisonApply', Target: opponent } },
  ]);

describe('removing Burn and Poison', () => {
  it('takes half the stack off, as it is at that moment (Yarrow Paste)', () => {
    // The player's Items act before the enemy's, so the cleanse at 2 s sees what is left of the 1 s stacks.
    const result = run([cleanser(0, 2000, ['Burn', 'Poison'])], [igniter(20, 10)], 2000);
    expect(result.unsupported).toEqual([]);
    const removed = result.events.filter((e) => e.kind === 'burnRemove' || e.kind === 'poisonRemove');
    expect(removed.map((e) => [e.t, e.kind, e.target])).toEqual([
      [2000, 'burnRemove', 'player'],
      [2000, 'poisonRemove', 'player'],
    ]);
    // Poison doesn't decay, so it is 10 at 2 s and half of it goes; then the igniter adds 10.
    expect(removed[1]?.amount).toBe(5);
    expect(result.final.player.poison).toBe(15);
  });

  it('reads a stack added earlier in the same moment', () => {
    // Burn from the player's own Item to the left, at the same moment as the cleanse.
    const selfBurn = card('selfBurn', 0, { CooldownMax: 1000, BurnApplyAmount: 40 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerBurnApply', Target: me } },
    ]);
    const result = run([selfBurn, cleanser(1, 1000, ['Burn'])], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'burnRemove').map((e) => e.amount)).toEqual([20]);
    // 40 - 20, then the Burn tick at 1 s decays it by 1.
    expect(result.final.player.burn).toBe(19);
  });

  /** The player's own Item to the left that Burns them for 40 every second. */
  const selfBurn = () =>
    card('selfBurn', 0, { CooldownMax: 1000, BurnApplyAmount: 40 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerBurnApply', Target: me } },
    ]);

  it('never takes off more than the stack holds', () => {
    const fixedAmount = card('fixed', 1, { CooldownMax: 1000, BurnRemoveAmount: 50 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerBurnRemove', Target: me } },
    ]);
    const result = run([selfBurn(), fixedAmount], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'burnRemove').map((e) => e.amount)).toEqual([40]);
    expect(result.final.player.burn).toBe(0);
  });

  it('is not doubled by a crit, and its event says so', () => {
    const sure = cleanser(1, 1000, ['Burn']);
    sure.attributes.CritChance = 100;
    // A Heal, so the use can crit at all.
    sure.attributes.HealAmount = 10;
    (sure.abilities as Record<string, unknown>).h = {
      Id: 'h',
      Trigger: fired,
      Action: { $type: 'TActionPlayerHeal', Target: me },
    };
    sure.abilityIds = [...(sure.abilityIds ?? []), 'h'];
    const result = run([selfBurn(), sure], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'heal').map((e) => e.crit)).toEqual([true]);
    expect(result.events.filter((e) => e.kind === 'burnRemove').map((e) => [e.amount, e.crit])).toEqual([[20, false]]);
  });

  it('takes from each source’s share in proportion, so later ticks are credited right', () => {
    const poisoner = (key: string, socket: number, cooldown: number) =>
      card(key, socket, { CooldownMax: cooldown, PoisonApplyAmount: 10 }, [
        { Trigger: fired, Action: { $type: 'TActionPlayerPoisonApply', Target: opponent } },
      ]);
    // a Poisons at 1 s and 2 s; at 2 s the player first removes half (a's 10 becomes 5), then a and b add 10 each.
    const result = run([cleanser(0, 2000, ['Poison'])], [poisoner('a', 0, 1000), poisoner('b', 1, 2000)], 2000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'poisonRemove').map((e) => e.amount)).toEqual([5]);
    // The 2 s tick of 25 splits 15 to a and 10 to b; unscaled shares (a 20, b 10) would give b about 8.3.
    expect(result.byCard.b?.poison).toBe(10);
  });

  it('removes nothing from an empty stack, and doesn’t heal', () => {
    const result = run([cleanser(0, 1000, ['Burn', 'Poison'])], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(
      result.events.filter((e) => e.kind === 'burnRemove' || e.kind === 'poisonRemove').map((e) => e.amount),
    ).toEqual([0, 0]);
    expect(result.final.player.health).toBe(5000);
  });

  it('sets off "when your Burn goes down" with what it removed', () => {
    const selfBurn = card('selfBurn', 0, { CooldownMax: 1000, BurnApplyAmount: 40 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerBurnApply', Target: me } },
    ]);
    const watcher = card('watcher', 2, {}, [
      {
        Trigger: { $type: 'TTriggerOnPlayerAttributeChanged', AttributeType: 'Burn', ChangeType: 'Loss', Subject: me },
        Action: {
          $type: 'TActionPlayerShieldApply',
          Target: me,
          Value: { $type: 'TReferenceValueAttributeChange' },
        },
      },
    ]);
    const result = run([selfBurn, cleanser(1, 1000, ['Burn']), watcher], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'shield').map((e) => e.amount)).toEqual([20]);
  });
});
