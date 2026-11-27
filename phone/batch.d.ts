export const BATCH_HEAD: string;
export type BatchItem = { line: string; details: string[] };
export type BatchProblem = { raw: string; reason: string };
/** The prompt behind "Copy prompt". Carries no app data. */
export function batchPrompt(wish?: string): string;
/** The prompt behind "Copy fix prompt". */
export function fixPrompt(problems: BatchProblem[]): string;
export function bareText(line: string): string;
export function batchKey(item: BatchItem): string;
export function parseBatch(text: string): { found: boolean; items: BatchItem[]; problems: BatchProblem[] };
export type BatchChips = { tags?: string[]; persons?: string[]; due?: string; important?: boolean; isPrivate?: boolean; today?: string };
export type BatchLine = { key: string; text: string; description: string };
/** The phone lines a paste makes; `known` = duplicate keys already on the phone. */
export function batchLines(items: BatchItem[], chips?: BatchChips, known?: Set<string>, tagNames?: string[]): { lines: BatchLine[]; skipped: number };
export const unreadable: (name: string) => string;
export function badWords(line: string, today: string): string[];
export function withoutWords(line: string, names: string[]): string;
export function dropBadWords(item: BatchItem, names: string[], problems: BatchProblem[]): BatchItem;
export function readBatch(text: string, today: string): { found: boolean; items: BatchItem[]; problems: BatchProblem[] };

export function tagKey(name: string): string;
export function alignTags(line: string, names: string[]): string;
