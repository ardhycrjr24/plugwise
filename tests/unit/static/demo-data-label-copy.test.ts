import { describe, expect, it } from 'vitest';
import { readSourceFiles } from '../support/source-scan';

// Earlier Demo_Data_Label wordings must not come back as hard-coded copy in src/.
const OLD_TEXT_START = 'These appliances are demonstration data';
const INTERMEDIATE_TEXT_PART = '(demonstration data from the PRD reference example)';

describe('Demo_Data_Label copy (static)', () => {
  it.each([
    ['original', OLD_TEXT_START],
    ['intermediate', INTERMEDIATE_TEXT_PART],
  ])('does not contain the %s wording anywhere in src/', (_name, text) => {
    const offenders = readSourceFiles('src')
      .filter((file) => file.text.includes(text))
      .map((file) => file.relativePath);
    expect(offenders).toEqual([]);
  });
});
