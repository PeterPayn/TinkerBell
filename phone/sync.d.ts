export const MESSAGE_VERSION: number;
export const HINT_AT: number;
/** What a receive reports (the PC's `sync_receive` returns the same shape). */
export type SyncReport = { created: number; updated: number; deleted: number; conflicts: number; behind: number; hint: boolean };
export function hintText(report: SyncReport | null | undefined, here: string, there: string): string;
export function statusLine(name: string, lastSent: number | null, lastReceived: number | null, now: number): string;
export function ruleText(rule: { kind: string; weekday?: number; month_day?: number } | null): string;
export function fieldLabel(field: string): string;
export function valueText(field: string, value: string): string;
