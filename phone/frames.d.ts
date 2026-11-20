export const FRAME_DATA_CHARS: number;
export type PhoneLine = { id: string; text: string; created: number; done?: number | null };
export type OutName = { name: string; color: string | null };
export type OutEntry = { id: number; text: string; due: number | null; waiting: boolean; important: boolean; snooze: number | null };
export type PhoneChange = { id: number; field: "status" | "important" | "snooze" | "text"; value: string };
export type Outbox = { tags: OutName[]; persons: OutName[]; entries: OutEntry[] };
export function encodeBatch(lines: PhoneLine[], dataChars?: number, done?: number[], changes?: PhoneChange[]): Promise<{ batch: string; frames: string[] }>;
export function encodeOutbox(outbox: Outbox, dataChars?: number): Promise<{ batch: string; frames: string[] }>;
export function parseFrame(text: string): { batch: string; n: number; count: number; data: string } | null;
export type CollectResult =
  | { status: "ignored" | "progress" | "error"; got: number; count: number }
  | { status: "done"; got: number; count: number; batch: string; lines: PhoneLine[]; done: number[]; changes: PhoneChange[]; outbox?: Outbox };
export class FrameCollector {
  constructor(heads?: string[]);
  reset(): void;
  readonly got: number;
  add(text: string): Promise<CollectResult>;
}
