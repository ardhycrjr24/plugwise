import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// Guards design §2.1: src/services may only `import type` the AppState module from src/app.
// Existing files are used as the lint target path (the type-aware config needs a real file);
// the source text is replaced in memory, so nothing is written to disk.
const SERVICES_FILE = 'src/services/log-error.ts';
const REPOSITORIES_FILE = 'src/repositories/storage-keys.ts';

// The first type-aware lint pays a cold-start cost that exceeds the 5 s default under coverage.
const LINT_TEST_TIMEOUT_MS = 60_000;

// One shared instance so only the first call pays the cold cost.
let sharedEslint: ESLint | null = null;

function getEslint(): ESLint {
  sharedEslint ??= new ESLint({ cwd: process.cwd() });
  return sharedEslint;
}

async function restrictedImportMessages(code: string, filePath: string): Promise<number> {
  const eslint = getEslint();
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((message) => message.ruleId === 'no-restricted-imports')
    .length;
}

describe('src/services import rules (design 2.1)', { timeout: LINT_TEST_TIMEOUT_MS }, () => {
  it('allows `import type` of AppState from src/app/state/app-state', async () => {
    const code =
      "import type { AppState } from '@/app/state/app-state';\nexport type A = AppState;\n";
    expect(await restrictedImportMessages(code, SERVICES_FILE)).toBe(0);
  });

  it('rejects a runtime import from src/app/state/app-state', async () => {
    const code = "import { APP } from '@/app/state/app-state';\nexport const a = APP;\n";
    expect(await restrictedImportMessages(code, SERVICES_FILE)).toBeGreaterThan(0);
  });

  it('rejects a runtime import from another src/app path', async () => {
    const code =
      "import { EMPTY_WORKING } from '@/app/state/initial-state';\nexport const a = EMPTY_WORKING;\n";
    expect(await restrictedImportMessages(code, SERVICES_FILE)).toBeGreaterThan(0);
  });

  it('rejects an `import type` from any other src/app path', async () => {
    const code = "import type { X } from '@/app/state/initial-state';\nexport type A = X;\n";
    expect(await restrictedImportMessages(code, SERVICES_FILE)).toBeGreaterThan(0);
    const relative = "import type { X } from '../app/hooks';\nexport type A = X;\n";
    expect(await restrictedImportMessages(relative, SERVICES_FILE)).toBeGreaterThan(0);
  });

  it('still rejects src/components in services', async () => {
    const code = "import type { X } from '@/components/shared';\nexport type A = X;\n";
    expect(await restrictedImportMessages(code, SERVICES_FILE)).toBeGreaterThan(0);
  });

  it('keeps src/repositories fully closed to src/app, including type imports', async () => {
    const code =
      "import type { AppState } from '@/app/state/app-state';\nexport type A = AppState;\n";
    expect(await restrictedImportMessages(code, REPOSITORIES_FILE)).toBeGreaterThan(0);
  });
});
