const UUID_BYTE_COUNT = 16;
const VERSION_BYTE_INDEX = 6;
const VARIANT_BYTE_INDEX = 8;

/** Hyphen positions (in hex digits) of the canonical 8-4-4-4-12 UUID layout. */
const UUID_HYPHEN_POSITIONS: ReadonlySet<number> = new Set([4, 6, 8, 10]);

function formatUuid(bytes: Uint8Array): string {
  let text = '';
  bytes.forEach((byte, index) => {
    if (UUID_HYPHEN_POSITIONS.has(index)) text += '-';
    text += byte.toString(16).padStart(2, '0');
  });
  return text;
}

/**
 * Creates a unique id (design 3.9, DP-10).
 *
 * `crypto.randomUUID` exists only in secure contexts (HTTPS, localhost). On other origins,
 * for example a LAN IP served by `vite preview --host`, it is missing, so the fallback builds
 * an RFC 4122 version 4 UUID from `crypto.getRandomValues`, which is available everywhere.
 */
export function createId(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(UUID_BYTE_COUNT));
  bytes[VERSION_BYTE_INDEX] = ((bytes[VERSION_BYTE_INDEX] ?? 0) & 0x0f) | 0x40;
  bytes[VARIANT_BYTE_INDEX] = ((bytes[VARIANT_BYTE_INDEX] ?? 0) & 0x3f) | 0x80;
  return formatUuid(bytes);
}
