// Snooze times and the plain-words due label for Pocket Spark. A plain-JS port of
// ui/src/lib/snooze.ts (the laptop); tools/phone-snooze.test.mjs keeps the two equal.
// Local time, unix seconds.

export const SNOOZE_CHOICES = [
  ["later_today", "Later today"],
  ["tomorrow", "Tomorrow morning"],
  ["in_3_days", "In 3 working days"],
  ["next_monday", "Next Monday"],
];

const MORNING_HOUR = 9;
const isWorkday = (d) => d.getDay() !== 0 && d.getDay() !== 6;

function morning(base, addDays) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + addDays, MORNING_HOUR);
  return Math.floor(d.getTime() / 1000);
}

function workingDaysAhead(base, n) {
  let days = 0;
  let left = n;
  while (left > 0) {
    days += 1;
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
    if (isWorkday(d)) left -= 1;
  }
  return days;
}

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
