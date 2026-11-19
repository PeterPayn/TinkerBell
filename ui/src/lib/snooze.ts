// Snooze choices (requirements §7). Pure helpers, local time. Used by the detail panel.

export type SnoozeChoice = "later_today" | "tomorrow" | "in_3_days" | "next_monday" | "never";

export const SNOOZE_CHOICES: { id: SnoozeChoice; label: string }[] = [
  { id: "later_today", label: "Later today" },
  { id: "tomorrow", label: "Tomorrow morning" },
  { id: "in_3_days", label: "In 3 working days" },
  { id: "next_monday", label: "Next Monday" },
  { id: "never", label: "Don't remind me" },
];

const MORNING_HOUR = 9;

const isWorkday = (d: Date) => d.getDay() !== 0 && d.getDay() !== 6;

/** Morning of the local day `addDays` after `base`'s day. */
function morning(base: Date, addDays: number): number {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + addDays, MORNING_HOUR);
  return Math.floor(d.getTime() / 1000);
}

/** Calendar days from `base`'s day to the `n`-th working day (Mon-Fri) after it. Holidays are not skipped; the detail panel only hints (core `holidays`). */
export function workingDaysAhead(base: Date, n: number): number {
  let days = 0;
  let left = n;
  while (left > 0) {
    days += 1;
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
    if (isWorkday(d)) left -= 1;
  }
  return days;
}

/** Unix seconds for a timed choice; null for "never". Every choice lands on a working day. */
export function snoozeUntil(choice: SnoozeChoice, nowSecs: number): number | null {
  const now = new Date(nowSecs * 1000);
  switch (choice) {
    case "later_today": {
      const later = new Date((nowSecs + 3 * 3600) * 1000);
      // Weekend (or a late evening that rolls into one): the next working morning.
      return isWorkday(later) ? nowSecs + 3 * 3600 : morning(now, workingDaysAhead(now, 1));
    }
    case "tomorrow":
      return morning(now, workingDaysAhead(now, 1));
    case "in_3_days":
      return morning(now, workingDaysAhead(now, 3));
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

/** Local date of a moment as "YYYY-MM-DD" (the brief prompt's once-a-day key). */
export function dayKey(nowSecs: number): string {
  return toInputDate(nowSecs);
}

/** Unix seconds of the end of the local day, `addDays` days after the one holding `nowSecs`. */
export function endOfDay(nowSecs: number, addDays = 0): number {
  const d = new Date(nowSecs * 1000);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate() + addDays + 1).getTime() / 1000) - 1;
}

/** Local hour (0-23) of a moment. */
export function hourOf(nowSecs: number): number {
  return new Date(nowSecs * 1000).getHours();
}

/** How many days ahead the morning brief looks for follow-ups. */
export const SOON_DAYS = 7;

/** The snooze choice that would land closest to the set time, as of now. A saved snooze keeps its date, so on a later day the highlight can move (3 working days becomes Tomorrow morning). */
export function closestChoice(until: number | null, never: boolean, nowSecs: number): SnoozeChoice | null {
  if (never) return "never";
  if (until === null) return null;
  let best: SnoozeChoice | null = null;
  let bestGap = Infinity;
  // On a tie (two choices land on the same moment) "Later today" loses, since it often is not today any more.
  for (const id of ["tomorrow", "in_3_days", "next_monday", "later_today"] as const) {
    const c = { id };
    const t = snoozeUntil(c.id, nowSecs);
    if (t === null) continue;
    const gap = Math.abs(t - until);
    if (gap < bestGap) {
      best = c.id;
      bestGap = gap;
    }
  }
  return best;
}

/** An easy-to-read due time for the list: "in 2 hours", "tomorrow", "in 5 days", "overdue". Empty without a time. `late` marks overdue. */
export function dueLabel(when: number | null, nowSecs: number): { text: string; late: boolean } {
  if (when === null) return { text: "", late: false };
  const diff = when - nowSecs;
  const start = (secs: number) => {
    const d = new Date(secs * 1000);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000;
  };
  const days = Math.round(start(when) - start(nowSecs));
  if (diff < 0) return { text: days < 0 ? `${-days}d overdue` : "overdue", late: true };
  if (days === 0) {
    if (diff < 3600) return { text: `in ${Math.max(1, Math.round(diff / 60))} min`, late: false };
    const h = Math.round(diff / 3600);
    return { text: h === 1 ? "in 1 hour" : `in ${h} hours`, late: false };
  }
  if (days === 1) return { text: "tomorrow", late: false };
  if (days < 14) return { text: `in ${days} days`, late: false };
  if (days < 60) return { text: `in ${Math.round(days / 7)} weeks`, late: false };
  return { text: `in ${Math.round(days / 30)} months`, late: false };
}
