export const FRAME_DATA_CHARS: number;
export type PhoneLine = { id: string; text: string; created: number };
export function encodeBatch(lines: PhoneLine[], dataChars?: number): Promise<{ batch: string; frames: string[] }>;
export function parseFrame(text: string): { batch: string; n: number; count: number; data: string } | null;
export type CollectResult =
  | { status: "ignored" | "progress" | "error"; got: number; count: number }
  | { status: "done"; got: number; count: number; batch: string; lines: PhoneLine[] };
export class FrameCollector {
  reset(): void;
  readonly got: number;
  add(text: string): Promise<CollectResult>;
}
