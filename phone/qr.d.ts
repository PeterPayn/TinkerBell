// Types for the QR code generator in qr.js (the part TinkerBell uses).
interface QrCode {
  addData(data: string, mode?: string): void;
  make(): void;
  createSvgTag(opts?: { cellSize?: number; margin?: number; scalable?: boolean }): string;
}
export default function qrcode(typeNumber: number, errorCorrection: "L" | "M" | "Q" | "H"): QrCode;
