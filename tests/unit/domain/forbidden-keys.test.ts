import { describe, expect, it } from 'vitest';

import { FORBIDDEN_KEYS, findForbiddenKeyPath } from '@/domain/validation/forbidden-keys';

const parse = (json: string): unknown => JSON.parse(json);

describe('findForbiddenKeyPath', () => {
  it('lists the three forbidden keys', () => {
    expect([...FORBIDDEN_KEYS]).toEqual(['__proto__', 'constructor', 'prototype']);
  });

  it.each([null, undefined, 1, 'text', true, {}, [], { a: [1, 'x', null] }])(
    'returns null for %j',
    (value) => {
      expect(findForbiddenKeyPath(value)).toBeNull();
    }
  );

  it('finds an own __proto__ key created by JSON.parse at the root', () => {
    const value = parse('{"__proto__":1}');
    expect(Object.keys(value as object)).toContain('__proto__');
    expect(findForbiddenKeyPath(value)).toBe('__proto__');
  });

  it.each(['constructor', 'prototype'])('finds %s at the root', (key) => {
    expect(findForbiddenKeyPath(parse(`{"${key}":{}}`))).toBe(key);
  });

  it('reports the path of a nested hit', () => {
    expect(findForbiddenKeyPath(parse('{"a":{"b":{"prototype":1}}}'))).toBe('a.b.prototype');
  });

  it('reports array indexes in the path', () => {
    const value = parse('{"appliances":[{"id":"x"},{"id":"y","constructor":1}]}');
    expect(findForbiddenKeyPath(value)).toBe('appliances[1].constructor');
  });

  it('finds a hit inside nested arrays', () => {
    expect(findForbiddenKeyPath(parse('[[{"__proto__":{}}]]'))).toBe('[0][0].__proto__');
  });

  it('does not flag values equal to a forbidden name', () => {
    expect(
      findForbiddenKeyPath({ id: 'constructor', list: ['__proto__', 'prototype'] })
    ).toBeNull();
  });

  it('does not flag similar safe keys', () => {
    expect(
      findForbiddenKeyPath({
        constructors: 1,
        proto: 2,
        _prototype: 3,
        Constructor: 4,
        prototypes: 5,
      })
    ).toBeNull();
  });

  it('ignores inherited properties', () => {
    const inherited = Object.create({ constructor: 1 }) as object;
    expect(findForbiddenKeyPath(inherited)).toBeNull();
    expect(findForbiddenKeyPath({ nested: inherited })).toBeNull();
    expect(findForbiddenKeyPath({ plain: {} })).toBeNull();
  });

  it('returns the first hit in depth-first key order', () => {
    expect(
      findForbiddenKeyPath(parse('{"a":{"constructor":1},"b":{"__proto__":2},"prototype":3}'))
    ).toBe('a.constructor');
    expect(findForbiddenKeyPath(parse('{"x":1,"prototype":1,"constructor":2}'))).toBe('prototype');
    expect(findForbiddenKeyPath(parse('[{"a":1},{"constructor":1},{"__proto__":1}]'))).toBe(
      '[1].constructor'
    );
  });

  it('does not modify its input', () => {
    const value = parse('{"a":[{"b":1},{"constructor":2}],"c":{"d":[]}}');
    const before = structuredClone(value);
    expect(findForbiddenKeyPath(value)).toBe('a[1].constructor');
    expect(value).toEqual(before);
  });

  it('terminates on cyclic and shared references', () => {
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    expect(findForbiddenKeyPath(cyclic)).toBeNull();
    const shared = { k: 1 };
    expect(findForbiddenKeyPath({ x: shared, y: shared })).toBeNull();
  });

  it('handles 100,000 levels of nested objects without overflowing the stack', () => {
    const depth = 100_000;
    let deepest: Record<string, unknown> = { constructor: 1 };
    for (let level = 0; level < depth; level += 1) {
      deepest = { n: deepest };
    }
    const path = findForbiddenKeyPath(deepest);
    expect(path).toBe(`${Array.from({ length: depth }, () => 'n').join('.')}.constructor`);
  });

  it('handles 100,000 levels of nested arrays without overflowing the stack', () => {
    const depth = 100_000;
    let deepest: unknown[] = [];
    for (let level = 0; level < depth; level += 1) {
      deepest = [deepest];
    }
    expect(findForbiddenKeyPath(deepest)).toBeNull();
  });
});
