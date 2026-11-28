import { describe, expect, it } from 'vitest';
import { systemClock, type Clock } from '@/lib/clock';
import { cn } from '@/lib/cn';

describe('systemClock', () => {
  it('returns a Date close to now', () => {
    const clock: Clock = systemClock;
    const before = Date.now();
    const value = clock().getTime();
    const after = Date.now();
    expect(value).toBeGreaterThanOrEqual(before);
    expect(value).toBeLessThanOrEqual(after);
  });
});

describe('cn', () => {
  it('joins strings and skips falsy values', () => {
    expect(cn('a', false, 'b', null, undefined, '', 'c')).toBe('a b c');
    expect(cn()).toBe('');
  });
});
