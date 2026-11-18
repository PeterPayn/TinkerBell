// Snooze choices (requirements §7). Pure helpers, local time. C7 reuses them for "Push back".

export type SnoozeChoice = "later_today" | "tomorrow" | "next_monday" | "never";

export const SNOOZE_CHOICES: { id: SnoozeChoice; label: string }[] = [
  { id: "later_today", label: "Later today" },
  { id: "tomorrow", label: "Tomorrow morning" },
  { id: "next_monday", label: "Next Monday" },
  { id: "never", label: "Don't remind me" },
];

const MORNING_HOUR = 9;

function morning(base: Date, addDays: number): number {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + addDays, MORNING_HOUR);
  return Math.floor(d.getTime() / 1000);
}

/** Unix seconds for a timed choice; null for "never". */
export function snoozeUntil(choice: SnoozeChoice, nowSecs: number): number | null {
  const now = new Date(nowSecs * 1000);
  switch (choice) {
    case "later_today":
      return nowSecs + 3 * 3600;
    case "tomorrow":
      return morning(now, 1);
    case "next_monday":
      return morning(now, ((8 - now.getDay()) % 7) || 7);
    case "never":
      return null;
  }
}

/** "YYYY-MM-DD" in local time, for a date input. */
export function toInputDate(secs: number | null): string {
  if (secs === null) return "";
  const d = new Date(secs * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Local morning of a "YYYY-MM-DD" date; null when empty. */
export function fromInputDate(value: string): number | null {
  if (!value) return null;
  const [y, m, d] = value.split("-").map(Number);
  return Math.floor(new Date(y, m - 1, d, MORNING_HOUR).getTime() / 1000);
}
