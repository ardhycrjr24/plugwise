/**
 * Tests of the ranking and category comparators (Task 11.4, design §4.1, §8.5; requirements 13.5,
 * 13.6, 13.7, 14.1, 14.3; assumption A-15; design defaults DP-8 and DP-9).
 *
 * The comparators decide the Dashboard order, so they must be total, antisymmetric, transitive and
 * independent of the browser locale. Property 19 (ranking through `buildBaselineSummary`) is in
 * `summary.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  compareApplianceRank,
  compareCategoryRank,
  compareScenarioRecency,
  type CategoryKey,
  type RankingKey,
} from '@/domain/calculations';
import { APPLIANCE_CATEGORIES } from '@/domain/models/appliance';

function key(id: string, name: string, energyKwh: number): RankingKey {
  return { id, name, energyKwh };
}

/** -1, 0 or 1, so results can be compared whatever magnitude a comparator returns. */
function sign(value: number): -1 | 0 | 1 {
  if (value < 0) {
    return -1;
  }
  return value > 0 ? 1 : 0;
}

/** Deterministic Fisher-Yates shuffle (linear congruential generator); no randomness in tests. */
function shuffled<Item>(items: readonly Item[], seed: number): Item[] {
  const result = [...items];
  let state = seed;
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    const swapWith = state % (index + 1);
    const current = result[index];
    const other = result[swapWith];
    if (current !== undefined && other !== undefined) {
      result[index] = other;
      result[swapWith] = current;
    }
  }
  return result;
}

describe('compareApplianceRank (13.5, 13.6, A-15, DP-9)', () => {
  it('ranks the higher energy first, whatever the names and ids are', () => {
    const high = key('z', 'Zebra', 10);
    const low = key('a', 'Aardvark', 9.999);
    expect(compareApplianceRank(high, low)).toBeLessThan(0);
    expect(compareApplianceRank(low, high)).toBeGreaterThan(0);
  });

  it('breaks an energy tie by name, ascending', () => {
    const first = key('2', 'Fan', 5);
    const second = key('1', 'Heater', 5);
    expect(compareApplianceRank(first, second)).toBeLessThan(0);
    expect(compareApplianceRank(second, first)).toBeGreaterThan(0);
  });

  it('breaks a tie of energy and name by id, ascending', () => {
    const first = key('a-1', 'Fan', 5);
    const second = key('a-2', 'Fan', 5);
    expect(compareApplianceRank(first, second)).toBeLessThan(0);
    expect(compareApplianceRank(second, first)).toBeGreaterThan(0);
  });

  it('returns 0 for equal energy, name and id', () => {
    expect(compareApplianceRank(key('a', 'Fan', 5), key('a', 'Fan', 5))).toBe(0);
  });

  it('compares the unrounded energy exactly, with no tolerance (DP-9)', () => {
    // 0.1 + 0.2 is 0.30000000000000004 in binary floating point: not equal to 0.3, so no tie.
    const slightlyMore = key('b', 'B', 0.1 + 0.2);
    const exact = key('a', 'A', 0.3);
    expect(compareApplianceRank(slightlyMore, exact)).toBeLessThan(0);
    expect(compareApplianceRank(exact, slightlyMore)).toBeGreaterThan(0);
  });

  it('orders names by UTF-16 code unit, so every capital letter precedes every lowercase letter', () => {
    const capital = key('1', 'B', 1);
    const lowercase = key('2', 'a', 1);
    expect(compareApplianceRank(capital, lowercase)).toBeLessThan(0);
    // `localeCompare` ranks 'a' before 'B'; the code-unit rule must not follow it.
    expect(sign(lowercase.name.localeCompare(capital.name))).toBe(-1);
  });

  it('puts an accented letter after "z" by code unit (U+00E9 > U+007A), unlike the locale order', () => {
    const accented = key('1', 'é', 1);
    const plain = key('2', 'z', 1);
    expect(compareApplianceRank(accented, plain)).toBeGreaterThan(0);
    expect(sign(accented.name.localeCompare(plain.name))).toBe(-1);
  });

  it('compares astral characters by their surrogate code units, not by code point', () => {
    // U+1F600 is the surrogate pair D83D DE00; U+FF5E is one code unit. D83D < FF5E.
    const astral = key('1', '\u{1F600}', 1);
    const fullwidth = key('2', '\uFF5E', 1);
    expect(compareApplianceRank(astral, fullwidth)).toBeLessThan(0);
    expect(compareApplianceRank(fullwidth, astral)).toBeGreaterThan(0);
  });

  it('ranks a name that is a prefix of another name first', () => {
    expect(compareApplianceRank(key('1', 'Fan', 1), key('2', 'Fan 2', 1))).toBeLessThan(0);
  });

  it('compares ids by code unit as well', () => {
    expect(compareApplianceRank(key('B', 'Fan', 1), key('a', 'Fan', 1))).toBeLessThan(0);
  });

  it('is antisymmetric: sign(cmp(a, b)) = −sign(cmp(b, a)) for every pair of a mixed pool', () => {
    const pool = [
      key('1', 'AC', 120),
      key('2', 'AC', 120),
      key('3', 'Ac', 120),
      key('4', 'Laptop', 15.6),
      key('5', 'Laptop', 15.6),
      key('6', 'é', 3),
      key('7', 'z', 3),
      key('8', 'B', 3),
      key('9', 'a', 3),
      key('9', 'a', 3),
    ];
    for (const left of pool) {
      for (const right of pool) {
        expect(
          sign(compareApplianceRank(left, right)) + sign(compareApplianceRank(right, left))
        ).toBe(0);
      }
    }
  });

  it('is transitive: cmp(a, b) ≤ 0 and cmp(b, c) ≤ 0 imply cmp(a, c) ≤ 0 for every triple of a pool', () => {
    const pool = [
      key('1', 'AC', 120),
      key('2', 'AC', 120),
      key('3', 'B', 120),
      key('4', 'a', 120),
      key('5', 'a', 15.6),
      key('6', 'é', 15.6),
      key('6', 'é', 3),
      key('7', '\u{1F600}', 3),
    ];
    for (const first of pool) {
      for (const second of pool) {
        for (const third of pool) {
          if (
            compareApplianceRank(first, second) <= 0 &&
            compareApplianceRank(second, third) <= 0
          ) {
            expect(compareApplianceRank(first, third)).toBeLessThanOrEqual(0);
          }
        }
      }
    }
  });

  it('sorts to one result whatever the input order', () => {
    const pool = [
      key('1', 'AC', 120),
      key('2', 'AC', 120),
      key('3', 'B', 15.6),
      key('4', 'a', 15.6),
      key('5', 'é', 15.6),
      key('6', 'z', 15.6),
      key('7', 'Laptop', 3),
      key('8', 'LED', 0.5),
    ];
    const expected = [...pool].sort(compareApplianceRank).map((entry) => entry.id);
    expect(expected).toStrictEqual(['1', '2', '3', '4', '6', '5', '7', '8']);
    for (let seed = 1; seed <= 25; seed += 1) {
      const result = shuffled(pool, seed)
        .sort(compareApplianceRank)
        .map((entry) => entry.id);
      expect(result).toStrictEqual(expected);
    }
  });
});

describe('compareCategoryRank (13.7, 14.3, DP-8)', () => {
  function categoryKey(category: CategoryKey['category'], energyKwh: number): CategoryKey {
    return { category, energyKwh };
  }

  it('ranks the category with the higher energy first', () => {
    const cooling = categoryKey('Cooling', 1);
    const other = categoryKey('Other', 2);
    expect(compareCategoryRank(other, cooling)).toBeLessThan(0);
    expect(compareCategoryRank(cooling, other)).toBeGreaterThan(0);
  });

  it('breaks an energy tie by the canonical order of APPLIANCE_CATEGORIES', () => {
    const indexes = APPLIANCE_CATEGORIES.map((category, index) => ({ category, index }));
    for (const left of indexes) {
      for (const right of indexes) {
        const result = compareCategoryRank(
          categoryKey(left.category, 7),
          categoryKey(right.category, 7)
        );
        expect(sign(result)).toBe(sign(left.index - right.index));
      }
    }
  });

  it('returns 0 for the same category with the same energy', () => {
    expect(compareCategoryRank(categoryKey('Kitchen', 4), categoryKey('Kitchen', 4))).toBe(0);
  });

  it('compares the unrounded energy exactly, with no tolerance', () => {
    const lastCategory = categoryKey('Other', 0.1 + 0.2);
    const firstCategory = categoryKey('Cooling', 0.3);
    // Not a tie, so the canonical order does not apply: the larger energy comes first.
    expect(compareCategoryRank(lastCategory, firstCategory)).toBeLessThan(0);
  });

  it('orders categories whose totals exceed the energy limit by their raw sums (13.7)', () => {
    // The sort key is the raw sum, which stays comparable when the guarded total is out of range.
    const huge = categoryKey('Other', 2_000_000_000);
    const larger = categoryKey('Cooling', 3_000_000_000);
    expect(compareCategoryRank(huge, larger)).toBeGreaterThan(0);
    expect(compareCategoryRank(larger, huge)).toBeLessThan(0);
  });

  it('is antisymmetric and sorts to the canonical order for equal energies in any input order', () => {
    const all = APPLIANCE_CATEGORIES.map((category) => categoryKey(category, 5));
    for (const left of all) {
      for (const right of all) {
        expect(
          sign(compareCategoryRank(left, right)) + sign(compareCategoryRank(right, left))
        ).toBe(0);
      }
    }
    for (let seed = 1; seed <= 25; seed += 1) {
      const result = shuffled(all, seed)
        .sort(compareCategoryRank)
        .map((entry) => entry.category);
      expect(result).toStrictEqual([...APPLIANCE_CATEGORIES]);
    }
  });

  it('is transitive over a pool with mixed energies and categories', () => {
    const pool = [
      categoryKey('Cooling', 10),
      categoryKey('Computing', 10),
      categoryKey('Lighting', 3),
      categoryKey('Other', 10),
      categoryKey('Kitchen', 3),
      categoryKey('Entertainment', 0.5),
    ];
    for (const first of pool) {
      for (const second of pool) {
        for (const third of pool) {
          if (compareCategoryRank(first, second) <= 0 && compareCategoryRank(second, third) <= 0) {
            expect(compareCategoryRank(first, third)).toBeLessThanOrEqual(0);
          }
        }
      }
    }
  });
});

describe('compareScenarioRecency (17.7, DP-8, A-22)', () => {
  const scenarioKey = (id: string, createdAt: string) => ({ id, createdAt });
  it('lists the newer Scenario first', () => {
    const older = scenarioKey('b', '2026-01-01T10:00:00.000Z');
    const newer = scenarioKey('a', '2026-01-01T10:00:00.001Z');
    expect(compareScenarioRecency(newer, older)).toBeLessThan(0);
    expect(compareScenarioRecency(older, newer)).toBeGreaterThan(0);
  });
  it('compares across year boundaries', () => {
    const lastYear = scenarioKey('a', '2025-12-31T23:59:59.999Z');
    const thisYear = scenarioKey('b', '2026-01-01T00:00:00.000Z');
    expect(compareScenarioRecency(thisYear, lastYear)).toBeLessThan(0);
  });
  it('breaks a createdAt tie by id ascending, by code unit', () => {
    const at = '2026-03-01T08:00:00.000Z';
    expect(compareScenarioRecency(scenarioKey('s-1', at), scenarioKey('s-2', at))).toBeLessThan(0);
    expect(compareScenarioRecency(scenarioKey('s-2', at), scenarioKey('s-1', at))).toBeGreaterThan(
      0
    );
    // Code-unit order: uppercase before lowercase, unlike a locale-aware comparison.
    expect(compareScenarioRecency(scenarioKey('B', at), scenarioKey('a', at))).toBeLessThan(0);
  });
  it('returns 0 for equal createdAt and id', () => {
    const at = '2026-03-01T08:00:00.000Z';
    expect(compareScenarioRecency(scenarioKey('s', at), scenarioKey('s', at))).toBe(0);
  });
  it('gives the same order for every shuffle and leaves the input untouched', () => {
    const pool = [
      scenarioKey('c', '2026-02-01T00:00:00.000Z'),
      scenarioKey('a', '2026-02-01T00:00:00.000Z'),
      scenarioKey('d', '2026-03-01T00:00:00.000Z'),
      scenarioKey('b', '2025-12-31T23:59:59.999Z'),
    ];
    const expected = ['d', 'a', 'c', 'b'];
    for (let seed = 1; seed <= 25; seed += 1) {
      const input = shuffled(pool, seed);
      const before = input.map((entry) => entry.id);
      const result = [...input].sort(compareScenarioRecency).map((entry) => entry.id);
      expect(result).toStrictEqual(expected);
      expect(input.map((entry) => entry.id)).toStrictEqual(before);
    }
  });
});
