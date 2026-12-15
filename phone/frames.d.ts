export const FRAME_DATA_CHARS: number;
export type PhoneLine = { id: string; text: string; created: number; done?: number | null; state?: string; at?: number; note?: string };
export type PhoneTask = { id: number; base: number; at: number; state: string; important: boolean; snooze: number | null; note: string; text: string };
export type OutName = { name: string; color: string | null; hidden?: boolean };
export type OutEntry = { id: number; text: string; due: number | null; waiting: boolean; important: boolean; snooze: number | null; modified?: number; note?: string };
export type PhoneChange = { id: number; field: "status" | "important" | "snooze" | "text"; value: string };
export type SyncPeer = { id: string; name: string };
export type Outbox = { tags: OutName[]; persons: OutName[]; entries: OutEntry[]; lines?: { phone_id: string; text: string; state: string; modified: number; note: string }[]; stamp?: string | null; dbId?: string | null; pc?: string | null; me?: SyncPeer | null; peer?: SyncPeer | null };
export function encodeBatch(lines: PhoneLine[], dataChars?: number, done?: number[], changes?: PhoneChange[]): Promise<{ batch: string; frames: string[] }>;
export function encodeSync(lines: PhoneLine[], tasks: PhoneTask[], dataChars?: number, copy?: { stamp?: string | null; dbId?: string | null; held?: { id: number; mod: number }[]; wins?: { id: string; seen: number }[] } | null, known?: { exe?: string | null; app?: string } | null, me?: SyncPeer | null): Promise<{ batch: string; frames: string[] }>;
export function encodeOutbox(outbox: Outbox, dataChars?: number): Promise<{ batch: string; frames: string[] }>;
export const SYNC_FORMAT: number;
/** Both ways (v7): the sync engine's message. */
export function encodeMessage(message: unknown, dataChars?: number): Promise<{ batch: string; frames: string[] }>;
export function parseFrame(text: string): { batch: string; n: number; count: number; data: string } | null;
export type CollectResult =
  | { status: "ignored" | "progress"; got: number; count: number }
  | { status: "error"; got: number; count: number; reason?: "version" | "damaged" }
  | { status: "done"; got: number; count: number; batch: string; lines: PhoneLine[]; tasks?: PhoneTask[]; done: number[]; changes: PhoneChange[]; outbox?: Outbox; stamp?: string | null; dbId?: string | null; held?: [number, number][]; wins?: [string, number][]; exe?: string | null; app?: string; peer?: SyncPeer | null; sync?: any };
export class FrameCollector {
  constructor(heads?: string[]);
  reset(): void;
  readonly got: number;
  add(text: string): Promise<CollectResult>;
}

