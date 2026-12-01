// Snooze times, date helpers and the plain-words due label. One module for the laptop UI and
// TinkerBell Pocket (types: snooze.d.ts; tests: tools/snooze.test.mjs). Local time, unix seconds.
// Every timed choice lands on a working day (Mon-Fri). Holidays are not skipped here; the
// detail panel only hints (core `holidays`).

export const SNOOZE_CHOICES = [
  ["later_today", "Later today"],
  ["tomorrow", "Tomorrow morning"],
  ["in_3_days", "In 3 working days"],
  ["next_monday", "Next Monday"],
];

const MORNING_HOUR = 9;

/** How many days ahead the morning brief looks for follow-ups. */
/** Look-ahead of "Due in the next N days" in the brief and the Today panel (owner decision 2026-11-23). */
export const SOON_DAYS = 3;
const isWorkday = (d) => d.getDay() !== 0 && d.getDay() !== 6;

function morning(base, addDays) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + addDays, MORNING_HOUR);
  return Math.floor(d.getTime() / 1000);
}

/** Calendar days from `base`'s day to the `n`-th working day (Mon-Fri) after it. */
export function workingDaysAhead(base, n) {
  let days = 0;
  let left = n;
  while (left > 0) {
    days += 1;
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
    if (isWorkday(d)) left -= 1;
  }
  return days;
}

/** Unix seconds for a timed choice; null for "never". */
export function snoozeUntil(choice, nowSecs) {
  const now = new Date(nowSecs * 1000);
  switch (choice) {
    case "later_today": {
      const later = new Date((nowSecs + 3 * 3600) * 1000);
      return isWorkday(later) ? nowSecs + 3 * 3600 : morning(now, workingDaysAhead(now, 1));
    }
    case "tomorrow":
      return morning(now, workingDaysAhead(now, 1));
    case "in_3_days":
      return morning(now, workingDaysAhead(now, 3));
    case "next_monday":
      return morning(now, ((8 - now.getDay()) % 7) || 7);
    default:
      return null;
  }
}

/**
 * The time a row shows (ui-ux.md): the follow-up date, else the snooze time. A snooze that ran out
 * is settled once the follow-up or snooze changed after it ended (`timing`, the core's `timing_at`);
 * editing text, description or tags does not settle it. Settled: it shows nothing.
 * `e`: { due, snooze, never, timing } in Unix seconds.
 */
export function shownWhen(e, nowSecs) {
  if (e.due) return e.due;
  if (!e.snooze || e.never) return null;
  return e.snooze <= nowSecs && (e.timing ?? 0) >= e.snooze ? null : e.snooze;
}

/**
 * "Today" (owner decision 2026-11-23, same rule as the core's `in_today`): follow-up due by the end
 * of today, or snoozed until later today, or a snooze that ran out with no follow-up or snooze change since.
 * Snoozed to a later day: not today. `e` as for `shownWhen`; closed entries are the caller's to skip.
 */
export function inToday(e, nowSecs, todayEnd) {
  if (e.never) return false;
  if (e.snooze) {
    if (e.snooze > todayEnd) return false;
    if (e.snooze > nowSecs || (e.timing ?? 0) < e.snooze) return true;
  }
  return !!e.due && e.due <= todayEnd;
}

/** "in 2 hours", "tomorrow", "in 5 days", "overdue". Empty text without a time. `late` marks overdue. */
export function dueLabel(when, nowSecs) {
  if (!when) return { text: "", late: false };
  const diff = when - nowSecs;
  const start = (secs) => {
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

/** "YYYY-MM-DD" in local time, for a date input. */
export function toInputDate(secs) {
  if (secs === null || secs === undefined) return "";
  const d = new Date(secs * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Local morning of a "YYYY-MM-DD" date; null when empty. */
export function fromInputDate(value) {
  if (!value) return null;
  const [y, m, d] = value.split("-").map(Number);
  return Math.floor(new Date(y, m - 1, d, MORNING_HOUR).getTime() / 1000);
}

/** Local date of a moment as "YYYY-MM-DD" (the brief prompt's once-a-day key). */
export function dayKey(nowSecs) {
  return toInputDate(nowSecs);
}

/** Unix seconds of the end of the local day, `addDays` days after the one holding `nowSecs`. */
export function endOfDay(nowSecs, addDays = 0) {
  const d = new Date(nowSecs * 1000);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate() + addDays + 1).getTime() / 1000) - 1;
}

/** Local hour (0-23) of a moment. */
export function hourOf(nowSecs) {
  return new Date(nowSecs * 1000).getHours();
}

/** The snooze choice that would land closest to the set time, as of now. A saved snooze keeps its date, so on a later day the highlight can move (3 working days becomes Tomorrow morning). */
export function closestChoice(until, never, nowSecs) {
  if (never) return "never";
  if (until === null || until === undefined) return null;
  let best = null;
  let bestGap = Infinity;
  // On a tie (two choices land on the same moment) "Later today" loses, since it often is not today any more.
  for (const id of ["tomorrow", "in_3_days", "next_monday", "later_today"]) {
    const t = snoozeUntil(id, nowSecs);
    if (t === null) continue;
    const gap = Math.abs(t - until);
    if (gap < bestGap) {
      best = id;
      bestGap = gap;
    }
  }
  return best;
}

/** Brief groups, in the order the brief lists them (same numbers as the core's BRIEF_DUE, BRIEF_SOON, BRIEF_UNTOUCHED). */
export const BRIEF_DUE = 0;
export const BRIEF_SOON = 1;
export const BRIEF_UNTOUCHED = 2;
/** Added today, still unplanned (owner decision 2026-12-01, core `BRIEF_ADDED`). */
export const BRIEF_ADDED = 3;
/** Where a brief group sits in the list: due, added, soon, untouched (core `brief_rank`). */
export const briefRank = (group) => [0, 2, 3, 1][group] ?? 4;
/** An open entry nobody touched for this many days shows up in the brief (core `Rules::open_days`, default 14). */
export const UNTOUCHED_DAYS = 14;

/**
 * "Added today" (same rule as the core's `added_today`): a new entry still in the Inbox, open, with no follow-up
 * and no snooze, made within the last day. Planned, sent on with Next or closed, it is out; editing the text is not.
 * `e`: { inbox, created } (Unix seconds); the rest as for `briefGroup`.
 */
export function addedToday(e, todayEnd) {
  return !!e.inbox && e.status === "open" && !e.due && !e.snooze && !e.never && (e.created ?? 0) > todayEnd - 86400;
}

/**
 * The brief (N45, same rule as the core's `day_group` with `seen` given): Today minus what was reviewed today.
 * Group 0 = needs you today, 3 = added today and not planned yet, 1 = follow-up or running snooze within the look-ahead, 2 = open and untouched.
 * `null` = not in the brief. `e`: { due, snooze, timing, never, status: "open" | "waiting", modified } in Unix seconds;
 * closed entries are the caller's to skip. `seen`: sent on with "Next" today. `keep`: the entry in the focus view
 * stays while edited. `soonEnd`: end of the look-ahead (`endOfDay(now, SOON_DAYS)`).
 */
export function briefGroup(e, nowSecs, todayEnd, soonEnd, seen = false, keep = false) {
  const asleep = !!e.snooze && e.snooze > nowSecs;
  if (e.never || asleep || seen) return null;
  if (inToday(e, nowSecs, todayEnd)) return BRIEF_DUE;
  if (addedToday(e, todayEnd)) return BRIEF_ADDED;
  if (e.due && e.due > todayEnd && e.due <= soonEnd) return BRIEF_SOON;
  if (e.status === "open" && (e.modified ?? nowSecs) <= nowSecs - UNTOUCHED_DAYS * 86400) return BRIEF_UNTOUCHED;
  return keep ? BRIEF_UNTOUCHED : null;
}
