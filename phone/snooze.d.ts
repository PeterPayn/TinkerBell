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
export interface DueParts { due: number | null; snooze: number | null; never?: boolean; timing?: number }
export function shownWhen(e: DueParts, nowSecs: number): number | null;
export function inToday(e: DueParts, nowSecs: number, todayEnd: number): boolean;
export const BRIEF_DUE: 0;
export const BRIEF_SOON: 1;
export const BRIEF_UNTOUCHED: 2;
export const BRIEF_ADDED: 3;
export function briefRank(group: number): number;
export const UNTOUCHED_DAYS: number;
export interface BriefParts extends DueParts { status: "open" | "waiting"; modified?: number; inbox?: boolean; created?: number }
export function addedToday(e: BriefParts, todayEnd: number): boolean;
export function briefGroup(e: BriefParts, nowSecs: number, todayEnd: number, soonEnd: number, seen?: boolean, keep?: boolean): 0 | 1 | 2 | 3 | null;
