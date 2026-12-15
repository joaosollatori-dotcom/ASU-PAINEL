export function sanitize(value: unknown): string;
export function text(font: 'F1' | 'F2', size: number, x: number, y: number, value: string, color?: string): string;
export function pdfDocument(pages: string[], width: number, height: number): Uint8Array;
export function reportPdf(data: {
  title: string;
  subtitle: string;
  rows: [string, string][][];
  orientation: 'portrait' | 'landscape';
  fontSize: number;
  margin: number;
  style: 'mono' | 'accent';
}): Uint8Array;
