// Repeat rules in words. The rule itself lives in the core (recurrence.rs).

import type { Rule } from "./api";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const WEEKDAY_SPECS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export function repeatLabel(rule: Rule): string {
  switch (rule.kind) {
    case "daily":
      return "every day";
    case "weekdays":
      return "every weekday";
    case "weekly":
      return `every ${DAYS[rule.weekday ?? 1]}`;
    case "monthly":
      return `monthly on day ${rule.month_day ?? 1}`;
  }
}

/** The `<select>` value for a rule: the same words as `#every:`. */
export function repeatSpec(rule: Rule | undefined): string {
  if (!rule) return "";
  if (rule.kind === "daily") return "day";
  if (rule.kind === "weekdays") return "weekdays";
  if (rule.kind === "monthly") return "month";
  return WEEKDAY_SPECS[((rule.weekday ?? 1) + 6) % 7];
}
