export const MODAL_LAYERS: readonly string[];
export function modalPlan(open: Record<string, boolean>, topLayer: string | null): { top: string | null; covered: string[]; pageInert: boolean };
export function tabTarget<T>(items: T[], active: T | null, shift: boolean): T | null;
export function firstFocus<T>(preferred: (T | null | undefined)[]): T | null;
export function shouldRestore(s: { connected: boolean; inert: boolean; visible: boolean; textField: boolean; touch: boolean }): boolean;
