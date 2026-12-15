// Codificação PDF compartilhada pelo relatório de matrículas e pela prévia móvel.
export const sanitize = (value) =>
  String(value ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

const escapePdf = (value) =>
  sanitize(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

export const text = (font, size, x, y, value, color = '0.12 0.12 0.12') =>
  `${color} rg\nBT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdf(value)}) Tj ET\n`;

export function pdfDocument(pages, width, height) {
  const objects = ['', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const pageIds = [];
  for (const page of pages) {
    const contentId = objects.length + 1;
    objects.push(`<< /Length ${page.length} >>\nstream\n${page}endstream`);
    const pageId = objects.length + 1;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const bytes = [];
  const put = (value) => {
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      bytes.push(code <= 255 ? code : 63);
    }
  };

  put('%PDF-1.4\n');
  put('%\xE2\xE3\xCF\xD3\n');
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(bytes.length);
    put(`${index + 1} 0 obj\n${object}\nendobj\n`);
  });
  const xref = bytes.length;
  put(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  offsets.forEach(offset => put(`${String(offset).padStart(10, '0')} 00000 n \n`));
  put(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Uint8Array.from(bytes);
}

// A prévia móvel organiza cada registro em pares de rótulo e valor.
// Quebrar os valores em linhas evita cortar nomes em tabelas com muitas colunas.
export function reportPdf({ title, subtitle, rows, orientation, fontSize, margin, style }) {
  const [width, height] = orientation === "landscape" ? [842, 595] : [595, 842];
  const inset = Math.round(Number(margin) * 72 / 25.4);
  const size = Number(fontSize) * .75;
  const step = Math.ceil(size * 1.5);
  const color = style === "mono" ? "0.2 0.2 0.2" : "0.08 0.28 0.64";
  const pages = [];
  let y;
  const wrap = (value, font) => {
    const lines = [];
    // A posição final de cada linha inclui espaço para letras largas.
    const limit = Math.floor((width - 2 * inset) / font);
    let line = sanitize(value.replace(/\s+/g, " ")).trim();
    while (line.length > limit) {
      const space = line.lastIndexOf(" ", limit);
      const cut = space > 0 ? space : limit;
      lines.push(line.slice(0, cut));
      line = line.slice(cut).trimStart();
    }
    lines.push(line);
    return lines;
  };
  const addPage = () => {
    y = height - inset - 14;
    let header = "";
    for (const line of wrap(title, 14).slice(0, 3)) {
      header += text("F2", 14, inset, y, line, color);
      y -= 18;
    }
    for (const line of wrap(subtitle, 9).slice(0, 2)) {
      header += text("F1", 9, inset, y, line);
      y -= 14;
    }
    y -= 6;
    pages.push(header + text("F1", 8, inset, 14, `Página ${pages.length + 1}`));
  };
  addPage();
  rows.forEach((fields, index) => {
    const lines = fields.flatMap(([label,value]) => wrap(`${label}: ${value}`, size));
    if (y - Math.min(lines.length + 1, 8) * step < inset) addPage();
    pages[pages.length-1] += text("F2", size, inset, y, `Registro ${index + 1} de ${rows.length}`, color);
    y -= step;
    for (const line of lines) {
      if (y < inset) addPage();
      pages[pages.length-1] += text("F1", size, inset, y, line);
      y -= step;
    }
    y -= 10;
  });
  return pdfDocument(pages, width, height);
}
