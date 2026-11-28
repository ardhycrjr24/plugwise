/**
 * `StorageLike` test doubles (design §7.1).
 *
 * The doubles implement the production interface from `src/repositories/storage-like.ts`, which is
 * re-exported here so existing test imports keep working.
 */
import type { StorageLike } from '@/repositories/storage-like';

export type { StorageLike };

export type StorageMethod = 'getItem' | 'setItem' | 'removeItem';

/** In-memory storage. `peek`, `has`, `keys` and `size` read without any recording. */
export class MemoryStorage implements StorageLike {
  private readonly entries = new Map<string, string>();

  constructor(initialEntries: Readonly<Record<string, string>> = {}) {
    for (const [key, value] of Object.entries(initialEntries)) this.entries.set(key, value);
  }

  getItem(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.entries.set(key, value);
  }

  removeItem(key: string): void {
    this.entries.delete(key);
  }

  peek(key: string): string | null {
    return this.getItem(key);
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  keys(): string[] {
    return [...this.entries.keys()];
  }

  get size(): number {
    return this.entries.size;
  }
}

/** One recorded call. `value` is set for `setItem`, `result` for `getItem`. */
export interface StorageCall {
  readonly method: StorageMethod;
  readonly key: string;
  readonly value?: string;
  /** What `getItem` returned: the stored string, or `null` for a missing key. */
  readonly result?: string | null;
  /** True when the call threw (throwing double only). */
  readonly threw: boolean;
}

export interface SpyStorage extends StorageLike {
  /** Every call in order, including `getItem` calls that returned `null`. */
  readonly calls: readonly StorageCall[];
  callsOf(method: StorageMethod): StorageCall[];
  callsForKey(key: string): StorageCall[];
  clearCalls(): void;
  /** Reads the wrapped storage without recording a call. */
  peek(key: string): string | null;
}

/** Which calls throw: every key unless `keys` is given, every method listed in `methods`. */
export interface FailureConfig {
  readonly methods: readonly StorageMethod[];
  readonly keys?: readonly string[];
  readonly error?: () => Error;
}

export interface ThrowingStorage extends SpyStorage {
  /** Replaces the failure rule; `null` makes the double behave like a spy on the wrapped storage. */
  failOn: FailureConfig | null;
}

const ALL_METHODS: readonly StorageMethod[] = ['getItem', 'setItem', 'removeItem'];

/** Default error: shaped like the browser's quota or security failures (20.5, 21.7). */
function createStorageError(): Error {
  const error = new Error('Storage operation failed');
  error.name = 'StorageError';
  return error;
}

/**
 * Wraps `inner` (default: a fresh `MemoryStorage`) and records every call with its key, also the
 * ones that return `null` or throw. An optional failure rule makes selected calls throw before
 * touching `inner`, which models quota errors (`setItem`) and inaccessible storage (all methods).
 */
function createRecordingStorage(
  inner: MemoryStorage,
  failure: () => FailureConfig | null
): SpyStorage {
  const calls: StorageCall[] = [];

  const run = <T>(
    method: StorageMethod,
    key: string,
    value: string | undefined,
    operation: () => T,
    resultOf?: (result: T) => string | null
  ): T => {
    const rule = failure();
    const shouldThrow =
      rule !== null &&
      rule.methods.includes(method) &&
      (rule.keys === undefined || rule.keys.includes(key));
    if (shouldThrow) {
      calls.push({ method, key, ...(value === undefined ? {} : { value }), threw: true });
      throw (rule.error ?? createStorageError)();
    }
    const result = operation();
    calls.push({
      method,
      key,
      ...(value === undefined ? {} : { value }),
      ...(resultOf === undefined ? {} : { result: resultOf(result) }),
      threw: false,
    });
    return result;
  };

  return {
    calls,
    getItem: (key) =>
      run(
        'getItem',
        key,
        undefined,
        () => inner.getItem(key),
        (result) => result
      ),
    setItem: (key, value) => run('setItem', key, value, () => inner.setItem(key, value)),
    removeItem: (key) => run('removeItem', key, undefined, () => inner.removeItem(key)),
    callsOf: (method) => calls.filter((call) => call.method === method),
    callsForKey: (key) => calls.filter((call) => call.key === key),
    clearCalls: () => {
      calls.length = 0;
    },
    peek: (key) => inner.peek(key),
  };
}

/** Spy double: behaves like `MemoryStorage` and records every `getItem`, `setItem`, `removeItem`. */
export function createSpyStorage(
  initialEntries: Readonly<Record<string, string>> = {}
): SpyStorage & { readonly inner: MemoryStorage } {
  const inner = new MemoryStorage(initialEntries);
  return { ...createRecordingStorage(inner, () => null), inner };
}

/**
 * Throwing double. With no `failure` every method throws (inaccessible storage, 21.7). Pass
 * `{ methods: ['setItem'], keys: [BACKUP_KEY] }` for a failing backup write (21.6). Calls that
 * do not match the rule reach the wrapped `MemoryStorage`. Every call is recorded.
 */
export function createThrowingStorage(
  failure: FailureConfig | null = { methods: ALL_METHODS },
  initialEntries: Readonly<Record<string, string>> = {}
): ThrowingStorage & { readonly inner: MemoryStorage } {
  const inner = new MemoryStorage(initialEntries);
  const state: { failOn: FailureConfig | null } = { failOn: failure };
  const recording = createRecordingStorage(inner, () => state.failOn);
  // An object literal keeps the accessor pair live; Object.assign would copy its value once.
  return {
    ...recording,
    inner,
    get failOn(): FailureConfig | null {
      return state.failOn;
    },
    set failOn(next: FailureConfig | null) {
      state.failOn = next;
    },
  };
}
