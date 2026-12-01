export function fallbackColor(name: string): string;
/** System words (#44, #45): "important", "private", "review", "due", "every" or null. */
export function systemWord(name: string): "important" | "private" | "review" | "due" | "every" | null;
export function taskName(text: string): string;
