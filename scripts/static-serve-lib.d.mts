export interface SourceFile {
  path: string;
  text: string;
}
export interface ClassTokenResult {
  tokens: Map<string, string[]>;
  partialTokens: Array<{ file: string; text: string }>;
  literalCount: number;
}
export interface ClassifiedRequest {
  kind: 'same-origin' | 'inline' | 'violation';
  violations: string[];
}
export interface ServedRequest {
  method: string;
  pathname: string;
  status: number;
}
export function collectClassTokens(files: readonly SourceFile[]): ClassTokenResult;
export function extractCssClassNames(css: string): Set<string>;
export function findUnmatchedTokens(
  tokens: Iterable<string>,
  selectors: ReadonlySet<string>,
  allowlist?: ReadonlySet<string>
): string[];
export function classifyRequest(
  request: { url: string; method: string },
  origin: string
): ClassifiedRequest;
export const TOLERATED_NOT_FOUND_PATHS: ReadonlySet<string>;
export function classifyServedResponse(entry: ServedRequest): {
  violations: string[];
  tolerated: boolean;
};
export function buildScriptChainsTscBeforeVite(buildScript: string | undefined): boolean;
export function resolveStaticFilePath(rootDir: string, requestTarget: string): string | null;
export function createStaticServer(
  rootDir: string,
  log: ServedRequest[]
): import('node:http').Server;
