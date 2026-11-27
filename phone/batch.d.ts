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
