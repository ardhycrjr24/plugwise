/**
 * Iterative scan for disallowed object keys at any depth (requirement 23.8, design §7.8).
 * No recursion, so deeply nested input cannot overflow the call stack.
 */

export const FORBIDDEN_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype'];

interface PendingEntry {
  readonly value: unknown;
  readonly path: string;
  /** Own object key that led here; null for the root and for array elements. */
  readonly key: string | null;
}

function isTraversable(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

/**
 * Returns the path of the first forbidden key, or null when there is none. Paths are zero-based
 * JSON paths such as `appliances[2].constructor` (design §7.8); a hit at the top level is the key
 * itself. Traversal is depth-first pre-order: own enumerable keys in `Object.keys` order, array
 * elements by index. `JSON.parse` creates `"__proto__"` as an own key, which `Object.keys` lists.
 * Inherited properties are ignored and the input is never modified.
 */
export function findForbiddenKeyPath(root: unknown): string | null {
  const stack: PendingEntry[] = [{ value: root, path: '', key: null }];
  // Guards against cycles and repeated shared objects; parsed JSON has neither.
  const seen = new Set<object>();

  while (stack.length > 0) {
    const entry = stack.pop() as PendingEntry;
    if (entry.key !== null && FORBIDDEN_KEYS.includes(entry.key)) {
      return entry.path;
    }
    const { value, path } = entry;
    if (!isTraversable(value) || seen.has(value)) {
      continue;
    }
    seen.add(value);

    const children: PendingEntry[] = Array.isArray(value)
      ? value.map((item: unknown, index) => ({
          value: item,
          path: `${path}[${index}]`,
          key: null,
        }))
      : Object.keys(value).map((key) => ({
          value: (value as Record<string, unknown>)[key],
          path: path === '' ? key : `${path}.${key}`,
          key,
        }));
    // Pushed in reverse so the first child is popped first.
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push(children[index] as PendingEntry);
    }
  }
  return null;
}
