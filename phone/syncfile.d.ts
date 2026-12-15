export const FILE_VERSION: number;
export type FileReport = { read: number; created: number; updated: number; deleted: number; conflicts: number; unreadable: number; rewritten: boolean; copies: number; hint: boolean };
export function deriveKey(code: string, extractable?: boolean): Promise<CryptoKey>;
export function sealSection(key: CryptoKey, device: string, counter: number, body: unknown, nonce?: Uint8Array): Promise<{ counter: number; nonce: string; data: string }>;
export function openSection(key: CryptoKey, device: string, section: { counter: number; nonce: string; data: string }): Promise<{ name: string; to: Record<string, unknown> } | null>;
export function parseFile(text: string): { tinkerbell_sync: number; sections: Record<string, { counter: number; nonce: string; data: string }> };
export function runFile(doc: unknown, text: string, code: string, now: number, extra?: string[]): Promise<{ text: string; report: FileReport }>;
export function fileSummary(report: FileReport): string;
