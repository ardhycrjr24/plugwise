export type InventoryKind = 'node' | 'dom' | 'playwright' | 'file';
export interface InventoryEntry {
  path: string;
  kind: InventoryKind;
  categories: string[];
}
export interface PropertyTag {
  number: number | null;
  index: number;
  line: number;
  text: string;
}
export interface MaskedSource {
  masked: string;
  noComments: string;
  comments: Array<{ start: number; end: number; text: string }>;
}
export interface TaggedTestInspection {
  problem: string | null;
  runs: number[];
}
export interface VitestFileInfo {
  projects: Set<string>;
  tests: number;
}
export interface CollectedTests {
  node: Map<string, VitestFileInfo>;
  dom: Map<string, VitestFileInfo>;
  playwright: Map<string, number>;
}
export type ReadFile = (relativePath: string) => string | null;

export const MIN_PROPERTY_RUNS: number;
export const PROPERTY_COUNT: number;
export interface PropertyTableDeviation {
  property: number;
  tableFile: string;
  actualFile: string;
  reason: string;
}
export const TRACEABILITY_TABLE_MAP: Readonly<Record<string, string>>;
export const PROPERTY_TABLE_DEVIATIONS: readonly PropertyTableDeviation[];
export function applyDeviations(
  tableMap?: Readonly<Record<string, string>>,
  deviations?: readonly PropertyTableDeviation[]
): Readonly<Record<string, string>>;
export const PROPERTY_FILE_MAP: Readonly<Record<string, string>>;
export const INVENTORY: readonly InventoryEntry[];

export function buildInventory(
  rows?: readonly (readonly [string, InventoryKind, readonly string[]])[],
  propertyFileMap?: Readonly<Record<string, string>>
): InventoryEntry[];
export function toRepoRelative(filePath: string, rootDir: string, baseDir?: string): string;
export function maskSource(text: string): MaskedSource;
export function stripComments(text: string): string;
export function findClosingParen(masked: string, openIndex: number): number;
export function findTestCalls(masked: string): Array<{ start: number; end: number }>;
export function hasTestCall(text: string): boolean;
export function extractPropertyTags(text: string): PropertyTag[];
export function findAssertRunExpressions(
  text: string,
  masked: string,
  from: number,
  to: number
): Array<{ index: number; expression: string | null }>;
export function resolveNumericConstant(
  name: string,
  text: string,
  filePath: string,
  readFile: ReadFile,
  depth?: number
): number | null;
export function resolveRunCount(
  expression: string | null,
  text: string,
  filePath: string,
  readFile: ReadFile
): number | null;
export function inspectTaggedTest(
  text: string,
  tagIndex: number,
  filePath: string,
  readFile: ReadFile
): TaggedTestInspection;
export function checkPropertyTags(
  files: ReadonlyArray<{ path: string; text: string }>,
  readFile: ReadFile,
  propertyFileMap?: Readonly<Record<string, string>>
): { problems: string[]; found: Map<number, Array<{ file: string; line: number }>> };
export function checkInventoryFiles(
  inventory: ReadonlyArray<{ path: string; kind: InventoryKind }>,
  readFile: ReadFile
): string[];
export function parseVitestList(output: string, rootDir: string): Map<string, VitestFileInfo>;
export function parsePlaywrightList(output: string, rootDir: string): Map<string, number>;
export function compareWithRunners(
  inventory: ReadonlyArray<{ path: string; kind: InventoryKind }>,
  collected: CollectedTests
): string[];
