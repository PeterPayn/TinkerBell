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
export const unreadable: (kind: "due" | "every", name: string) => string;
export function wordProblem(line: string, today: string): string;
export function readBatch(text: string, today: string): { found: boolean; items: BatchItem[]; problems: BatchProblem[] };
export function keyHash(key: string): string;
