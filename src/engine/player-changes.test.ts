import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Triggers on a player's attributes changing, on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const hurt = (amount: number) => ({ $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(amount) });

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

const changed = (subject: unknown, attribute: string, change: 'Gain' | 'Loss', source: unknown = null) => ({
  $type: 'TTriggerOnPlayerAttributeChanged',
  Subject: subject,
  AttributeType: attribute,
  ChangeType: change,
  Source: source,
});

const started = { $type: 'TTriggerOnFightStarted', CombatType: null };
const changeValue = { $type: 'TReferenceValueAttributeChange', Modifier: null };
/** Deals the opponent as much as the player attribute changed. */
const echo = (key: string, socket: number, subject: unknown, attribute: string, change: 'Gain' | 'Loss') =>
  card(key, socket, {}, [
    {
      Trigger: changed(subject, attribute, change),
      Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: changeValue },
    },
  ]);

const doer = (key: string, type: string, attribute: string, target: unknown) =>
  card(key, 0, { CooldownMax: 1000, [attribute]: 10 }, [{ Trigger: fired, Action: { $type: type, Target: target } }]);

const run = (player: FightCard[], enemy: FightCard[], maxMs: number, playerHealth = 1000) =>
  simulateFight({
    player: { health: playerHealth, cards: player },
    enemy: { health: 1000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });

describe('player attribute change triggers', () => {
  it('fire when your Health drops', () => {
    const grit = card('grit', 0, {}, [{ Trigger: changed(self, 'Health', 'Loss'), Action: hurt(2) }]);
    const foe = doer('foe', 'TActionPlayerDamage', 'DamageAmount', opponent);
    expect(run([grit], [foe], 2000).byCard.grit?.damage).toBe(4);
  });

  it('fire when your Health rises from a Heal or a Regen tick, and not when it drops', () => {
    const medic = card('medic', 0, { CooldownMax: 2000, HealAmount: 10 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerHeal', Target: self } },
      { Trigger: started, Action: { $type: 'TActionPlayerRegenApply', Target: self, Value: fixed(3) } },
    ]);
    const mend = echo('mend', 1, self, 'Health', 'Gain');
    const foe = card('foe', 0, { CooldownMax: 1000, DamageAmount: 50 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    // The Heal and the Regen tick at 4 s set mend off twice in one moment; the second waits 0.25 s, so run past it.
    const result = run([medic, mend], [foe], 4300);
    const healed = result.byCard.medic?.heal ?? 0;
    const regenerated = result.events
      .filter((e) => e.kind === 'regenTick')
      .reduce((sum, e) => sum + (e.amount ?? 0), 0);
    expect(healed).toBeGreaterThan(0);
    expect(regenerated).toBeGreaterThan(0);
    expect(result.byCard.mend?.damage).toBe(healed + regenerated);
  });

  it('resolve what a Burn tick sets off before anyone is checked for 0 Health', () => {
    const torch = card('torch', 0, { BurnApplyAmount: 10 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerBurnApply', Target: opponent } },
    ]);
    const saver = card('saver', 0, {}, [
      {
        Trigger: changed(self, 'Health', 'Loss'),
        Action: { $type: 'TActionPlayerHeal', Target: self, Value: fixed(5) },
      },
    ]);
    // The first Burn tick, at 0.5 s, takes the player from 10 Health to 0; the Heal it sets off lands first.
    expect(run([], [torch], 500, 10).winner).toBe('enemy');
    const saved = run([saver], [torch], 500, 10);
    expect(saved.winner).toBe(null);
    expect(saved.byCard.saver?.heal).toBe(5);
  });

  it('fire for Health lost to Poison ticks and Shield lost to the sandstorm', () => {
    const venom = card('venom', 0, { PoisonApplyAmount: 3 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerPoisonApply', Target: opponent } },
    ]);
    const sick = echo('sick', 0, self, 'Health', 'Loss');
    expect(run([sick], [venom], 1000).byCard.sick?.damage).toBe(3);

    const wall = card('wall', 0, { ShieldApplyAmount: 100 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerShieldApply', Target: self } },
    ]);
    const brace = echo('brace', 1, self, 'Shield', 'Loss');
    // The sandstorm's first hit, at 30.05 s, deals 1, which the Shield absorbs.
    expect(run([wall, brace], [], 30050).byCard.brace?.damage).toBe(1);
  });

  it('fire for Burn gained and for Burn decaying', () => {
    const torch = card('torch', 0, { BurnApplyAmount: 40 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerBurnApply', Target: opponent } },
    ]);
    const stoke = echo('stoke', 1, opponent, 'Burn', 'Gain');
    const fade = echo('fade', 2, opponent, 'Burn', 'Loss');
    // 40 Burn loses 3%, rounded to 1, at each tick: once by 0.5 s.
    const result = run([torch, stoke, fade], [], 500);
    expect([result.byCard.stoke?.damage, result.byCard.fade?.damage]).toEqual([40, 1]);
  });

  it('fire for Shield gained and lost, and for the opponent gaining Poison', () => {
    const wall = doer('wall', 'TActionPlayerShieldApply', 'ShieldApplyAmount', self);
    const onShield = card('onShield', 1, {}, [{ Trigger: changed(self, 'Shield', 'Gain'), Action: hurt(1) }]);
    const venom = card('venom', 2, { CooldownMax: 1000, PoisonApplyAmount: 3 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerPoisonApply', Target: opponent } },
    ]);
    const onPoison = card('onPoison', 3, {}, [{ Trigger: changed(opponent, 'Poison', 'Gain'), Action: hurt(5) }]);
    const result = run([wall, onShield, venom, onPoison], [], 1000);
    expect([result.byCard.onShield?.damage, result.byCard.onPoison?.damage]).toEqual([1, 5]);

    const brace = card('brace', 0, {}, [{ Trigger: changed(self, 'Shield', 'Loss'), Action: hurt(7) }]);
    const foe = card('foe', 0, { CooldownMax: 2000, DamageAmount: 4 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    // The wall fires first at 2 s; the foe's 4 Damage then comes off that Shield, once.
    expect(run([brace, { ...wall, socket: 1 }], [foe], 2000).byCard.brace?.damage).toBe(7);
  });

  it('can read how much changed', () => {
    const thorns = card('thorns', 0, {}, [
      {
        Trigger: changed(self, 'Health', 'Loss'),
        Action: {
          $type: 'TActionPlayerDamage',
          Target: opponent,
          Value: {
            $type: 'TReferenceValueAttributeChange',
            Modifier: { ModifyMode: 'Multiply', Value: fixed(2), ShouldRound: false },
          },
        },
      },
    ]);
    const foe = card('foe', 0, { CooldownMax: 1000, DamageAmount: 6 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    expect(run([thorns], [foe], 1000).byCard.thorns?.damage).toBe(12);
  });

  it('report attributes the engine does not track, and trigger sources', () => {
    const tempo = card('tempo', 0, {}, [{ Trigger: changed(self, 'Tempo', 'Gain'), Action: hurt(1) }]);
    const sourced = card('sourced', 1, {}, [
      { Trigger: changed(self, 'Health', 'Loss', { $type: 'TTargetCardSelf' }), Action: hurt(1) },
    ]);
    const set = card('set', 2, {}, [
      { Trigger: { ...changed(self, 'Health', 'Loss'), ChangeType: 'Set' }, Action: hurt(1) },
    ]);
    expect(run([tempo, sourced, set], [], 50).unsupported).toEqual([
      { cardKey: 'tempo', ability: '0', reason: 'player attribute Tempo is not simulated yet' },
      { cardKey: 'sourced', ability: '0', reason: 'trigger sources are not simulated yet' },
      { cardKey: 'set', ability: '0', reason: 'change type Set is not simulated yet' },
    ]);
  });

  it('report the amount that changed wherever no player change sets the ability off', () => {
    const misplaced = card('misplaced', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: changeValue } },
      {
        Trigger: { $type: 'TTriggerOr', Triggers: [fired, changed(self, 'Health', 'Loss')] },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: changeValue },
      },
    ]);
    const reason = 'the amount that changed is only known to a player-change trigger';
    expect(run([misplaced], [], 50).unsupported.map((u) => u.reason)).toEqual([reason, reason]);

    const aura = {
      Id: 'a',
      Action: {
        $type: 'TAuraActionCardModifyAttribute',
        AttributeType: 'DamageAmount',
        Operation: 'Add',
        Value: changeValue,
        Target: { $type: 'TTargetCardSelf' },
      },
    };
    const glow = { ...card('glow', 1, {}, []), auras: { a: aura }, auraIds: ['a'] };
    expect(run([glow], [], 50).unsupported).toEqual([{ cardKey: 'glow', ability: 'aura a', reason }]);
  });
});
