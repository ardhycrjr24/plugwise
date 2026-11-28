/**
 * Router tests (Task 19.2; design §9.1, §13.3; requirements 27.2, 27.3, 27.4, 27.7, 27.8).
 *
 * Property 46 compares `parseHash` with an independent oracle: literal string equality against the
 * five route hashes and the three redirect hashes. It never reuses the implementation's pattern.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createHashStore, type HashWindow } from '@/app/router/hash-store';
import {
  ROUTES,
  isCurrentRoute,
  isLeavingSimulator,
  pageTitle,
  parseHash,
  type RouteId,
  type RouteMatch,
} from '@/app/router';
import { PROPERTY_NUM_RUNS } from '../../support/arbitraries';

const MIN_RUNS = 100;

/** Independent expectation table: exact hash -> route. */
const EXPECTED_PAGES: ReadonlyArray<readonly [string, RouteId]> = [
  ['#/dashboard', 'dashboard'],
  ['#/appliances', 'appliances'],
  ['#/simulator', 'simulator'],
  ['#/scenarios', 'scenarios'],
  ['#/settings', 'settings'],
];
const REDIRECT_LITERALS: readonly string[] = ['', '#', '#/'];

const SIX_TITLES = {
  dashboard: 'Dashboard — PlugWise',
  appliances: 'Appliances — PlugWise',
  simulator: 'Simulator — PlugWise',
  scenarios: 'Scenarios — PlugWise',
  settings: 'Settings — PlugWise',
  notFound: 'Page not found — PlugWise',
} as const;

/** Reference implementation by explicit equality. */
function expectedMatch(hash: string): RouteMatch {
  for (const [literal, route] of EXPECTED_PAGES) {
    if (hash === literal) return { kind: 'page', route };
  }
  for (const literal of REDIRECT_LITERALS) {
    if (hash === literal) return { kind: 'redirectToDashboard' };
  }
  return { kind: 'notFound' };
}

const ALL_LITERALS: readonly string[] = [...EXPECTED_PAGES.map(([h]) => h), ...REDIRECT_LITERALS];

const MUTATIONS: ReadonlyArray<(hash: string) => string> = [
  (h) => h, // unchanged
  (h) => h.toUpperCase(),
  (h) => h.charAt(0) + h.charAt(1).toUpperCase() + h.slice(2),
  (h) => h.replace('#/', '#'), // missing slash
  (h) => `${h}/`, // trailing slash
  (h) => `${h}?x=1`, // query string
  (h) => `${h}#frag`,
  (h) => `${h}/abc`, // extra segment
  (h) => `${h}/../dashboard`,
  (h) => ` ${h}`, // leading whitespace
  (h) => `${h} `, // trailing whitespace
  (h) => `${h}\n`,
  (h) => `${h}\t`,
  (h) => `/${h}`,
  (h) => `${h}${h}`,
  (h) => h.replace('#', '\uFF03'), // fullwidth number sign
  (h) => h.replace('/', '\u2215'), // division slash
  (h) => h.replace('a', '\u0430'), // Cyrillic a
  (h) => h.replace('e', '\u0435'), // Cyrillic e
  (h) => h.replace('s', '\u017F'), // long s
  (h) => h.replace('i', '\u0131'), // dotless i
  (h) => `${h}\u200B`, // zero-width space
  (h) => `${h}\u0000`,
  (h) => h.slice(0, -1), // truncated
  (h) => h.replace('#/', '#//'),
  (h) => encodeURIComponent(h),
  (h) => `${h}%20`,
];

const arbMutatedLiteral = fc
  .tuple(
    fc.constantFrom(...ALL_LITERALS),
    fc.nat({ max: MUTATIONS.length - 1 }),
    fc.string({ maxLength: 4 })
  )
  .map(([literal, index, suffix]) => {
    const mutate = MUTATIONS[index];
    const mutated = mutate === undefined ? literal : mutate(literal);
    return index % 5 === 0 ? mutated + suffix : mutated;
  });

const arbHash = fc.oneof(
  fc.constantFrom(...ALL_LITERALS),
  arbMutatedLiteral,
  fc.string({ maxLength: 30 }),
  fc.string({ unit: 'grapheme', maxLength: 20 }),
  fc.stringMatching(/^#\/[A-Za-z]{0,12}$/)
);

describe('Property 46: Hash parsing is exact', () => {
  // Feature: plugwise, Property 46: Hash parsing is exact
  // **Validates: Requirements 27.3, 27.4, 27.8**
  it('returns page, redirectToDashboard or notFound exactly as the literal tables say', () => {
    let runs = 0;
    const seen = { page: 0, redirect: 0, notFound: 0, nearMiss: 0 };
    fc.assert(
      fc.property(arbHash, (hash) => {
        runs += 1;
        const expected = expectedMatch(hash);
        const actual = parseHash(hash);
        expect(actual).toEqual(expected);
        // Deterministic and pure: same input, same structural result, input unchanged.
        expect(parseHash(hash)).toEqual(actual);
        if (expected.kind === 'page') seen.page += 1;
        else if (expected.kind === 'redirectToDashboard') seen.redirect += 1;
        else {
          seen.notFound += 1;
          if (hash.toLowerCase().includes('dashboard')) seen.nearMiss += 1;
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(PROPERTY_NUM_RUNS).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(seen.page).toBeGreaterThan(0);
    expect(seen.redirect).toBeGreaterThan(0);
    expect(seen.notFound).toBeGreaterThan(0);
  });

  it('is total: never throws, whatever the string', () => {
    let runs = 0;
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 40 }), (hash) => {
        runs += 1;
        expect(() => parseHash(hash)).not.toThrow();
        expect(['page', 'redirectToDashboard', 'notFound']).toContain(parseHash(hash).kind);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

describe('parseHash examples', () => {
  it.each(EXPECTED_PAGES)('%s is the %s page', (hash, route) => {
    expect(parseHash(hash)).toEqual({ kind: 'page', route });
  });

  it.each(['', '#', '#/'])('%j redirects to the Dashboard', (hash) => {
    expect(parseHash(hash)).toEqual({ kind: 'redirectToDashboard' });
  });

  it.each([
    '#/Dashboard',
    '#/DASHBOARD',
    '#/Simulator',
    '#dashboard',
    '#/dashboard/',
    '#/simulator?x=1',
    '#/scenarios/abc',
    '#/unknown',
    '#//',
    '#///',
    '#//dashboard',
    '/dashboard',
    'dashboard',
    ' #/dashboard',
    '#/dashboard ',
    '#/dashboard#x',
    '#/d\u0430shboard',
    '\uFF03/dashboard',
  ])('%j is not found', (hash) => {
    expect(parseHash(hash)).toEqual({ kind: 'notFound' });
  });
});

describe('pageTitle (27.7)', () => {
  const matches: ReadonlyArray<readonly [string, RouteMatch]> = [
    [SIX_TITLES.dashboard, { kind: 'page', route: 'dashboard' }],
    [SIX_TITLES.appliances, { kind: 'page', route: 'appliances' }],
    [SIX_TITLES.simulator, { kind: 'page', route: 'simulator' }],
    [SIX_TITLES.scenarios, { kind: 'page', route: 'scenarios' }],
    [SIX_TITLES.settings, { kind: 'page', route: 'settings' }],
    [SIX_TITLES.notFound, { kind: 'notFound' }],
  ];

  it.each(matches)('is %j', (title, match) => {
    expect(pageTitle(match)).toBe(title);
  });

  it('gives six pairwise distinct titles that name the page and PlugWise', () => {
    const titles = matches.map(([, match]) => pageTitle(match));
    expect(new Set(titles).size).toBe(6);
    for (const title of titles) expect(title).toContain('PlugWise');
  });

  it('shows the Dashboard title for the transient redirect', () => {
    expect(pageTitle({ kind: 'redirectToDashboard' })).toBe(SIX_TITLES.dashboard);
  });
});

describe('isCurrentRoute (27.2)', () => {
  it.each(ROUTES)('marks exactly %s on its own page match', (current) => {
    const flags = ROUTES.map((route) => isCurrentRoute({ kind: 'page', route: current }, route));
    expect(flags.filter(Boolean)).toHaveLength(1);
    expect(isCurrentRoute({ kind: 'page', route: current }, current)).toBe(true);
  });

  it.each([{ kind: 'notFound' }, { kind: 'redirectToDashboard' }] as const)(
    'marks no route on $kind',
    (match) => {
      for (const route of ROUTES) expect(isCurrentRoute(match, route)).toBe(false);
    }
  );
});

describe('isLeavingSimulator (27.5)', () => {
  const simulator: RouteMatch = { kind: 'page', route: 'simulator' };
  const dashboard: RouteMatch = { kind: 'page', route: 'dashboard' };

  it('is false on the first render', () => {
    expect(isLeavingSimulator(null, simulator)).toBe(false);
    expect(isLeavingSimulator(null, dashboard)).toBe(false);
  });

  it.each(ROUTES.filter((route) => route !== 'simulator'))(
    'is true from simulator to %s',
    (route) => {
      expect(isLeavingSimulator(simulator, { kind: 'page', route })).toBe(true);
    }
  );

  it('is true from simulator to notFound and to a redirect', () => {
    expect(isLeavingSimulator(simulator, { kind: 'notFound' })).toBe(true);
    expect(isLeavingSimulator(simulator, { kind: 'redirectToDashboard' })).toBe(true);
  });

  it('is false for simulator to simulator, other to simulator and notFound to a page', () => {
    expect(isLeavingSimulator(simulator, simulator)).toBe(false);
    expect(isLeavingSimulator(dashboard, simulator)).toBe(false);
    expect(isLeavingSimulator({ kind: 'notFound' }, dashboard)).toBe(false);
    expect(isLeavingSimulator({ kind: 'notFound' }, simulator)).toBe(false);
    expect(isLeavingSimulator(dashboard, { kind: 'notFound' })).toBe(false);
  });
});

describe('ROUTES', () => {
  it('lists the five pages in navigation order', () => {
    expect([...ROUTES]).toEqual(['dashboard', 'appliances', 'simulator', 'scenarios', 'settings']);
  });
});

describe('createHashStore (27.8)', () => {
  interface FakeWindow extends HashWindow {
    hash: string;
    replaceCalls: Array<{ data: unknown; url: string | URL | null | undefined }>;
    listenerCount(): number;
    fire(): void;
  }

  function createFakeWindow(initialHash: string): FakeWindow {
    const listeners = new Set<() => void>();
    const replaceCalls: FakeWindow['replaceCalls'] = [];
    const state = { marker: 'state' };
    const fake: FakeWindow = {
      hash: initialHash,
      replaceCalls,
      location: {
        get hash() {
          return fake.hash;
        },
      },
      history: {
        state,
        replaceState(data, _unused, url) {
          replaceCalls.push({ data, url });
          if (typeof url === 'string') fake.hash = url;
        },
      },
      addEventListener(_type, listener) {
        listeners.add(listener);
      },
      removeEventListener(_type, listener) {
        listeners.delete(listener);
      },
      listenerCount: () => listeners.size,
      fire() {
        listeners.forEach((listener) => {
          listener();
        });
      },
    };
    return fake;
  }

  it.each(REDIRECT_LITERALS)('replaces %j with #/dashboard and notifies subscribers', (hash) => {
    const win = createFakeWindow('#/settings');
    const store = createHashStore(win);
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getSnapshot()));
    win.hash = hash;
    win.fire();
    expect(win.replaceCalls).toEqual([{ data: { marker: 'state' }, url: '#/dashboard' }]);
    expect(store.getSnapshot()).toBe('#/dashboard');
    expect(seen).toEqual(['#/dashboard']);
  });

  it.each(['#/unknown', '#/dashboard/', '#/Dashboard', '#/settings'])(
    'leaves %j untouched and still notifies',
    (hash) => {
      const win = createFakeWindow('#/dashboard');
      const store = createHashStore(win);
      let notified = 0;
      store.subscribe(() => (notified += 1));
      win.hash = hash;
      win.fire();
      expect(win.replaceCalls).toHaveLength(0);
      expect(store.getSnapshot()).toBe(hash);
      expect(notified).toBe(1);
    }
  );

  it('adds one window listener for all subscribers and removes it with the last unsubscribe', () => {
    const win = createFakeWindow('#/dashboard');
    const store = createHashStore(win);
    expect(win.listenerCount()).toBe(0);
    const first = store.subscribe(() => undefined);
    const second = store.subscribe(() => undefined);
    expect(win.listenerCount()).toBe(1);
    first();
    expect(win.listenerCount()).toBe(1);
    second();
    expect(win.listenerCount()).toBe(0);
  });

  it('does not notify an unsubscribed listener', () => {
    const win = createFakeWindow('#/dashboard');
    const store = createHashStore(win);
    let notified = 0;
    const other = store.subscribe(() => undefined);
    const unsubscribe = store.subscribe(() => (notified += 1));
    unsubscribe();
    win.fire();
    expect(notified).toBe(0);
    other();
  });
});
