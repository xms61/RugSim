import { describe, expect, it } from 'vitest';
import { attributesAt, availableTiers, fillTooltip, mainEffect } from './cards.ts';
import type { Card } from './gameData.ts';

function tier(attributes: Record<string, number>) {
  return { attributes, abilityIds: [], auraIds: [], tooltipIds: [] };
}

const katana: Card = {
  id: 'k',
  internalName: 'Katana',
  name: 'Katana',
  size: 'Medium',
  heroes: ['Vanessa'],
  tags: ['Weapon'],
  hiddenTags: ['Damage'],
  startingTier: 'Bronze',
  tiers: {
    Bronze: tier({ CooldownMax: 2000, DamageAmount: 15 }),
    Silver: tier({ DamageAmount: 30 }),
    Gold: tier({ DamageAmount: 60 }),
  },
  abilities: { '0': { Action: { $type: 'TActionPlayerDamage' } } },
  auras: {},
  enchantments: {},
  tooltips: [{ text: 'Deal {ability.0} Damage', type: 'Active' }],
  spawning: 'Always',
  gainsTypesInRun: false,
  givesTypesInRun: false,
};

const puffer: Card = {
  ...katana,
  id: 'p',
  name: 'Pufferfish',
  startingTier: 'Silver',
  tiers: {
    Silver: tier({ CooldownMax: 8000, PoisonApplyAmount: 10, ChargeAmount: 2000, ChargeTargets: 1 }),
    Gold: tier({ CooldownMax: 7000, PoisonApplyAmount: 20 }),
  },
  abilities: {
    '0': { Action: { $type: 'TActionPlayerPoisonApply' } },
    '1': { Action: { $type: 'TActionCardCharge' } },
    '2': {
      Action: {
        $type: 'TActionPlayerDamage',
        ReferenceValue: {
          $type: 'TReferenceValueCardAttribute',
          AttributeType: 'DamageAmount',
          Target: { $type: 'TTargetCardRandom' },
        },
      },
    },
  },
};

describe('attributesAt', () => {
  it('starts from the starting tier and lets each later tier overwrite what it lists', () => {
    expect(attributesAt(katana, 'Bronze')).toEqual({ CooldownMax: 2000, DamageAmount: 15 });
    expect(attributesAt(katana, 'Gold')).toEqual({ CooldownMax: 2000, DamageAmount: 60 });
    expect(attributesAt(puffer, 'Gold')).toEqual({
      CooldownMax: 7000,
      PoisonApplyAmount: 20,
      ChargeAmount: 2000,
      ChargeTargets: 1,
    });
  });
});

describe('availableTiers', () => {
  it('lists the tiers the Item has, lowest first', () => {
    expect(availableTiers(puffer)).toEqual(['Silver', 'Gold']);
  });
});

describe('fillTooltip', () => {
  it("fills each ability's amount from the attribute its action uses", () => {
    expect(fillTooltip(katana, 'Silver', 'Deal {ability.0} Damage')).toBe('Deal 30 Damage');
  });

  it('treats an action whose Value and ReferenceValue are null as using its default attribute', () => {
    const nulls: Card = {
      ...katana,
      abilities: { '0': { Action: { $type: 'TActionPlayerDamage', Value: null, ReferenceValue: null } } },
    };
    expect(fillTooltip(nulls, 'Bronze', 'Deal {ability.0} Damage')).toBe('Deal 15 Damage');
  });

  it('shows times in seconds', () => {
    expect(fillTooltip(puffer, 'Silver', 'When you Haste, Charge this {ability.1} second(s)')).toBe(
      'When you Haste, Charge this 2 second(s)',
    );
  });

  it('leaves a ? where the amount comes from elsewhere, so nothing is guessed', () => {
    expect(fillTooltip(puffer, 'Silver', 'Deal {ability.2} and {ability.9} and {custom_0}')).toBe('Deal ? and ? and ?');
  });
});

describe('mainEffect', () => {
  it('picks the first effect an Item deals, for its tile', () => {
    expect(mainEffect(attributesAt(katana, 'Bronze'))).toEqual({ fx: 'damage', amount: 15 });
    expect(mainEffect(attributesAt(puffer, 'Silver'))).toEqual({ fx: 'poison', amount: 10 });
    expect(mainEffect({ CooldownMax: 1000 })).toBeNull();
  });
});

describe('fillTooltip with values the Item fixes itself', () => {
  const selfRef = (attribute: string, modifier: unknown = null) => ({
    $type: 'TReferenceValueCardAttribute',
    AttributeType: attribute,
    Target: { $type: 'TTargetCardSelf', Conditions: null },
    DefaultValue: 0,
    Modifier: modifier,
  });
  const truck: Card = {
    ...katana,
    tiers: { Bronze: tier({ FreezeAmount: 1000, FreezeTargets: 2, Custom_0: 8, Custom_1: 10 }) },
    abilities: {
      '0': { Action: { $type: 'TActionCardFreeze', Value: null, TargetCount: null } },
      '1': {
        Action: { $type: 'TActionCardModifyAttribute', AttributeType: 'DamageAmount', Value: selfRef('Custom_0') },
      },
      '2': { Action: { $type: 'TActionCardHaste', Value: { $type: 'TFixedValue', Value: 3000 } } },
      '3': {
        Action: { $type: 'TActionCardFreeze', Value: null, TargetCount: { $type: 'TFixedValue', Value: 3 } },
      },
      '4': {
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Value: {
            $type: 'TReferenceValueCardAttribute',
            AttributeType: 'DamageAmount',
            Target: { $type: 'TTargetCardRandom' },
          },
        },
      },
    },
    auras: {
      '0': {
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'PercentCooldownReduction',
          Value: selfRef('Custom_1', {
            ModifyMode: 'Multiply',
            Value: { $type: 'TFixedValue', Value: 0.5 },
            ShouldRound: true,
          }),
        },
      },
    },
  };

  it('fills target counts, self-referenced attributes, fixed values and aura values', () => {
    expect(fillTooltip(truck, 'Bronze', 'Freeze {ability.0.targets} item(s) {ability.0} second(s)')).toBe(
      'Freeze 2 item(s) 1 second(s)',
    );
    expect(fillTooltip(truck, 'Bronze', 'gains {ability.1} Damage')).toBe('gains 8 Damage');
    expect(fillTooltip(truck, 'Bronze', 'Haste {ability.2} second(s)')).toBe('Haste 3 second(s)');
    expect(fillTooltip(truck, 'Bronze', 'Freeze {ability.3.targets} items')).toBe('Freeze 3 items');
    expect(fillTooltip(truck, 'Bronze', 'Cooldowns reduced by {aura.0}%')).toBe('Cooldowns reduced by 5%');
    expect(fillTooltip(truck, 'Bronze', 'counter {custom_0}')).toBe('counter 8');
  });

  it('shows cooldown changes in seconds', () => {
    const workshop: Card = {
      ...katana,
      auras: {
        '0': {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'FlatCooldownReduction',
            Value: { $type: 'TFixedValue', Value: 1000 },
          },
        },
      },
    };
    expect(fillTooltip(workshop, 'Bronze', 'Cooldown reduced by {aura.0} second(s)')).toBe(
      'Cooldown reduced by 1 second(s)',
    );
  });

  it('keeps ? for values read from other Items during the Fight', () => {
    expect(fillTooltip(truck, 'Bronze', 'gains {ability.4} Damage')).toBe('gains ? Damage');
  });
});
