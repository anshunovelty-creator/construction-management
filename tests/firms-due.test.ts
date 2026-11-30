import { describe, expect, it } from 'vitest';
import { firmsDue } from '@/app/(app)/between/data';

describe('firmsDue', () => {
  // "a/b" above zero: firm b owes firm a.
  const dues = new Map([['a/b', 500], ['a/c', -200], ['a/d', -50], ['b/a', -500], ['c/a', 200]]);
  it('adds what a firm owes its other firms, each on its own side', () => {
    expect(firmsDue(dues, 'a', 'party')).toBe(250);
    expect(firmsDue(dues, 'a', 'client')).toBe(500);
    expect(firmsDue(dues, 'b', 'party')).toBe(500);
    expect(firmsDue(dues, 'b', 'client')).toBe(0);
  });
});
