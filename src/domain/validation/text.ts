/**
 * Text helpers shared by the validators and the form drafts (design §10.3, DP-7, A-21).
 */

const WHITESPACE_ONLY = /^\s*$/u;

/**
 * Length in Unicode code points (design §10.3), so an emoji counts as one character. The string
 * iterator yields a lone surrogate as one code point; the design does not say otherwise.
 */
export function codePointLength(value: string): number {
  return Array.from(value).length;
}

/**
 * True for the empty string and for text made only of whitespace. `\s` covers space, tab, CR, LF
 * and the non-breaking space U+00A0 (requirement 6.1, design §10.4).
 */
export function isWhitespaceOnly(value: string): boolean {
  return WHITESPACE_ONLY.test(value);
}

/**
 * Removes leading and trailing whitespace for form input (DP-7). Interior whitespace is kept.
 * Only the draft layer calls this: the value layer never trims (design §10.3, 25.1(c)).
 */
export function trimText(value: string): string {
  return value.trim();
}
