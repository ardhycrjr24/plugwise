import js from '@eslint/js';
import path from 'node:path';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

// Browser APIs the Domain_Layer must never reference (30.2), also via globalThis/self.
const DOMAIN_FORBIDDEN_GLOBALS = [
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'navigator',
  'location',
  'history',
  'indexedDB',
  'fetch',
  'XMLHttpRequest',
];

const DOMAIN_FORBIDDEN_GLOBAL_MESSAGE =
  'The domain layer must not reference browser globals (requirement 30.2).';

// Unsafe-API selectors for all PlugWise-authored sources (32.5).
const UNSAFE_API_SELECTORS = [
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML is not allowed (requirement 32.5).',
  },
  {
    selector: "Identifier[name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML is not allowed (requirement 32.5).',
  },
  {
    selector: "MemberExpression[property.name='innerHTML']",
    message: 'innerHTML is not allowed (requirement 32.5).',
  },
  {
    selector: "MemberExpression[property.value='innerHTML']",
    message: 'innerHTML is not allowed (requirement 32.5).',
  },
  {
    selector: "MemberExpression[property.name='outerHTML']",
    message: 'outerHTML is not allowed (requirement 32.5).',
  },
  {
    selector: "MemberExpression[property.value='outerHTML']",
    message: 'outerHTML is not allowed (requirement 32.5).',
  },
  {
    selector: "MemberExpression[property.name='insertAdjacentHTML']",
    message: 'insertAdjacentHTML is not allowed (requirement 32.5).',
  },
  {
    selector: "MemberExpression[property.value='insertAdjacentHTML']",
    message: 'insertAdjacentHTML is not allowed (requirement 32.5).',
  },
  {
    selector: "MemberExpression[object.name='document'][property.name='write']",
    message: 'document.write is not allowed (requirement 32.5).',
  },
  {
    selector: "MemberExpression[object.name='document'][property.value='write']",
    message: 'document.write is not allowed (requirement 32.5).',
  },
];

// 30.1 also covers dynamic import() and require, which no-restricted-imports does not check.
const DOMAIN_DYNAMIC_IMPORT_SELECTORS = [
  {
    selector: 'ImportExpression',
    message: 'The domain layer must not use dynamic import() (requirement 30.1).',
  },
  {
    selector: "CallExpression[callee.name='require']",
    message: 'The domain layer must not use require (requirement 30.1).',
  },
];

/** Builds import patterns that forbid a layer directory via alias or relative specifier. */
function layerPatterns(directoryNames, message) {
  return directoryNames.map((directoryName) => ({
    group: [
      `@/${directoryName}`,
      `@/${directoryName}/**`,
      `**/${directoryName}`,
      `**/${directoryName}/**`,
    ],
    message,
  }));
}

// Any specifier whose path has an `app` segment, except exactly `.../app/state/app-state`.
const SERVICES_APP_EXCEPT_APP_STATE_REGEX = '(^|/)app(/(?!state/app-state$).*)?$';
// The single src/app module src/services may reference, type-only (design 2.1).
const SERVICES_TYPE_ONLY_APP_STATE_ALIAS = '@/app/state/app-state';
const SERVICES_TYPE_ONLY_APP_STATE_RELATIVE = '**/app/state/app-state';

const domainRestrictedPaths = [
  { name: 'react', message: 'The domain layer must not import react (requirement 30.1).' },
  { name: 'react-dom', message: 'The domain layer must not import react-dom (requirement 30.1).' },
  { name: 'fs', message: 'The domain layer must not import Node.js built-ins (requirement 30.1).' },
  {
    name: 'path',
    message: 'The domain layer must not import Node.js built-ins (requirement 30.1).',
  },
  {
    name: 'process',
    message: 'The domain layer must not import Node.js built-ins (requirement 30.1).',
  },
];

const domainAliasPatterns = [
  {
    group: ['react-dom/*', 'node:*'],
    message: 'The domain layer must not import react-dom or Node.js built-ins (requirement 30.1).',
  },
  ...['components', 'pages', 'app', 'hooks', 'repositories', 'services'].map((directoryName) => ({
    group: [`@/${directoryName}`, `@/${directoryName}/**`],
    message: `The domain layer must not import from src/${directoryName} (requirement 30.1).`,
  })),
];

const DOMAIN_ROOT = path.resolve(import.meta.dirname, 'src', 'domain');

/** True when a relative specifier, resolved from the importing file, leaves src/domain. */
function escapesDomain(filename, specifier) {
  if (!specifier.startsWith('.')) return false;
  const relativePath = path.relative(DOMAIN_ROOT, path.resolve(path.dirname(filename), specifier));
  return (
    path.isAbsolute(relativePath) ||
    relativePath === '..' ||
    relativePath.startsWith(`..${path.sep}`)
  );
}

// Depth-independent check for relative imports escaping src/domain (30.1; design 13.9).
// Built-in no-restricted-imports patterns cannot express this for arbitrary nesting depth.
const domainBoundaryPlugin = {
  rules: {
    'no-relative-escape': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          escape: 'The domain layer must not import outside src/domain (requirement 30.1).',
        },
      },
      create(context) {
        /** @param {import('estree').Node} node @param {unknown} source */
        const check = (node, source) => {
          if (typeof source === 'string' && escapesDomain(context.filename, source)) {
            context.report({ node, messageId: 'escape' });
          }
        };
        return {
          ImportDeclaration: (node) => check(node.source, node.source.value),
          ExportNamedDeclaration: (node) => node.source && check(node.source, node.source.value),
          ExportAllDeclaration: (node) => check(node.source, node.source.value),
          ImportExpression: (node) =>
            node.source.type === 'Literal' && check(node.source, node.source.value),
          CallExpression: (node) =>
            node.callee.type === 'Identifier' &&
            node.callee.name === 'require' &&
            node.arguments[0]?.type === 'Literal' &&
            check(node.arguments[0], node.arguments[0].value),
        };
      },
    },
  },
};

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'coverage', 'playwright-report', 'test-results'] },

  // Application sources: type-checked rules, React hooks, and the unsafe-API bans (32.5).
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-eval': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-syntax': ['error', ...UNSAFE_API_SELECTORS],
    },
  },

  // Domain layer: pure, no browser globals (30.1, 30.2, 30.6; design 13.9).
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    languageOptions: {
      // Replaces the browser globals of the block above; ES built-ins remain available.
      globals: { ...globals.es2021 },
    },
    plugins: { 'plugwise-domain': domainBoundaryPlugin },
    rules: {
      'plugwise-domain/no-relative-escape': 'error',
      'no-restricted-imports': [
        'error',
        { paths: domainRestrictedPaths, patterns: domainAliasPatterns },
      ],
      'no-restricted-globals': [
        'error',
        ...DOMAIN_FORBIDDEN_GLOBALS.map((name) => ({
          name,
          message: DOMAIN_FORBIDDEN_GLOBAL_MESSAGE,
        })),
      ],
      'no-restricted-properties': [
        'error',
        ...['globalThis', 'self'].flatMap((object) =>
          DOMAIN_FORBIDDEN_GLOBALS.map((property) => ({
            object,
            property,
            message: DOMAIN_FORBIDDEN_GLOBAL_MESSAGE,
          }))
        ),
      ],
      'no-restricted-syntax': [
        'error',
        ...UNSAFE_API_SELECTORS,
        ...DOMAIN_DYNAMIC_IMPORT_SELECTORS,
      ],
    },
  },

  // Repositories: never import from the application or presentation layers (design 2.1).
  {
    files: ['src/repositories/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: layerPatterns(
            ['app', 'components', 'pages'],
            'src/repositories must not import from src/app, src/components, or src/pages (design 2.1).'
          ),
        },
      ],
    },
  },
  // Services: same, except one `import type` of the AppState type (design 2.1). The first pattern
  // rejects every src/app path except app-state; the second rejects a runtime import of app-state.
  {
    files: ['src/services/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: SERVICES_APP_EXCEPT_APP_STATE_REGEX,
              message:
                'src/services must not import from src/app; only `import type` from src/app/state/app-state is allowed (design 2.1).',
            },
            {
              group: [SERVICES_TYPE_ONLY_APP_STATE_ALIAS, SERVICES_TYPE_ONLY_APP_STATE_RELATIVE],
              allowTypeImports: true,
              message:
                'src/services may only use `import type` from src/app/state/app-state, never a runtime import (design 2.1).',
            },
            ...layerPatterns(
              ['components', 'pages'],
              'src/services must not import from src/components or src/pages (design 2.1).'
            ),
          ],
        },
      ],
    },
  },
  // Presentation: reach persistence only through src/app hooks (design 2.1).
  {
    files: ['src/components/**/*.{ts,tsx}', 'src/pages/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: layerPatterns(
            ['repositories', 'services'],
            'src/components and src/pages must not import from src/repositories or src/services; use src/app hooks (design 2.1).'
          ),
        },
      ],
    },
  },

  // Tests and configuration files (FR-11): linted without type information.
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['tests/**/*.{ts,tsx}', '*.config.{js,ts}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser, ...globals.vitest },
    },
  }
);
