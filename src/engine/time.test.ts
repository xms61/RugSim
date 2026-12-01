import { describe, expect, it } from 'vitest';
import { formatSeconds } from './time';

describe('formatSeconds', () => {
  it('shows game milliseconds as seconds with one decimal and a unit', () => {
    expect(formatSeconds(2000)).toBe('2.0 s');
    expect(formatSeconds(31_900)).toBe('31.9 s');
    expect(formatSeconds(0)).toBe('0.0 s');
  });

  it('rounds to the nearest tenth of a second', () => {
    expect(formatSeconds(1_049)).toBe('1.0 s');
    expect(formatSeconds(1_050)).toBe('1.1 s');
  });

  it('rejects values that are not a time', () => {
    expect(() => formatSeconds(-1)).toThrow('formatSeconds: expected milliseconds >= 0, got -1');
    expect(() => formatSeconds(Number.NaN)).toThrow('formatSeconds: expected milliseconds >= 0, got NaN');
  });
});
