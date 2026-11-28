/**
 * Synchronous key-value storage the repository depends on (design §7.1). The repository never
 * touches `window.localStorage`; the caller injects a `StorageLike`.
 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
