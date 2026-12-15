import { pdfDocument, sanitize, text } from '../../public/pdf-document.js';

const PAGE_WIDTH = 842;
const PAGE_HEIGHT = 595;
const MARGIN = 36;
const ROW_HEIGHT = 18;
const HEADER_HEIGHT = 20;

const fitText = (value: unknown, maxWidth: number, size: number): string => {
  const safe = sanitize(value);
  const max = Math.max(1, Math.floor(maxWidth / (size * 0.55)));
  return safe.length <= max ? safe : `${safe.slice(0, Math.max(1, max - 3))}...`;
};

export interface PdfColumn {
  label: string;
  width: number;
}

export interface PdfTableOptions {
  title: string;
  subtitle?: string;
  columns: PdfColumn[];
  rows: string[][];
}

export function tablePdf({ title, subtitle = '', columns, rows }: PdfTableOptions): Uint8Array {
  const tableWidth = columns.reduce((total, column) => total + column.width, 0);
  const pages: string[] = [];
  let content: string[] = [];
  let y = PAGE_HEIGHT - MARGIN;

  const tableHeader = (): void => {
    content.push('0.94 0.94 0.96 rg\n');
    content.push(`${MARGIN} ${(y - HEADER_HEIGHT).toFixed(2)} ${tableWidth} ${HEADER_HEIGHT} re f\n`);
    let x = MARGIN;
    for (const column of columns) {
      content.push(text('F2', 8, x + 4, y - 13, column.label, '0.2 0.2 0.2'));
      x += column.width;
    }
    y -= HEADER_HEIGHT;
  };

  const startPage = (): void => {
    if (content.length) pages.push(content.join(''));
    content = [];
    y = PAGE_HEIGHT - MARGIN;
    content.push(text('F2', 16, MARGIN, y, title, '0.08 0.08 0.08'));
    y -= 18;
    if (subtitle) {
      content.push(text('F1', 9, MARGIN, y, subtitle, '0.35 0.35 0.35'));
      y -= 20;
    }
    tableHeader();
  };

  startPage();
  rows.forEach((row, index) => {
    if (y - ROW_HEIGHT < MARGIN + 24) startPage();
    if (index % 2 === 1) {
      content.push('0.98 0.98 0.99 rg\n');
      content.push(`${MARGIN} ${(y - ROW_HEIGHT).toFixed(2)} ${tableWidth} ${ROW_HEIGHT} re f\n`);
    }
    let x = MARGIN;
    columns.forEach((column, columnIndex) => {
      content.push(text('F1', 8, x + 4, y - 12, fitText(row[columnIndex] ?? '', column.width - 8, 8)));
      x += column.width;
    });
    content.push('0.88 0.88 0.9 RG\n');
    content.push(`${MARGIN} ${(y - ROW_HEIGHT).toFixed(2)} m ${MARGIN + tableWidth} ${(y - ROW_HEIGHT).toFixed(2)} l S\n`);
    y -= ROW_HEIGHT;
  });
  if (!rows.length) content.push(text('F1', 9, MARGIN, y - 16, 'Nenhum registro encontrado.', '0.45 0.45 0.45'));
  pages.push(content.join(''));

  const generatedOn = new Date().toLocaleDateString('pt-BR');
  const total = pages.length;
  pages.forEach((page, index) => {
    pages[index] = page
      + text('F1', 8, MARGIN, 18, `Página ${index + 1} de ${total}`, '0.45 0.45 0.45')
      + text('F1', 8, PAGE_WIDTH - MARGIN - 78, 18, `Gerado em ${generatedOn}`, '0.45 0.45 0.45');
  });

  return pdfDocument(pages, PAGE_WIDTH, PAGE_HEIGHT);
}
