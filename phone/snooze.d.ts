export type SnoozeChoice = "later_today" | "tomorrow" | "in_3_days" | "next_monday" | "never";
export const SNOOZE_CHOICES: [Exclude<SnoozeChoice, "never">, string][];
export const SOON_DAYS: number;
export function workingDaysAhead(base: Date, n: number): number;
export function snoozeUntil(choice: SnoozeChoice, nowSecs: number): number | null;
export function dueLabel(when: number | null, nowSecs: number): { text: string; late: boolean };
export function toInputDate(secs: number | null): string;
export function fromInputDate(value: string): number | null;
export function dayKey(nowSecs: number): string;
export function endOfDay(nowSecs: number, addDays?: number): number;
export function hourOf(nowSecs: number): number;
export function closestChoice(until: number | null, never: boolean, nowSecs: number): SnoozeChoice | null;
export interface DueParts { due: number | null; snooze: number | null; never?: boolean; modified?: number }
export function shownWhen(e: DueParts, nowSecs: number): number | null;
export function inToday(e: DueParts, nowSecs: number, todayEnd: number): boolean;
