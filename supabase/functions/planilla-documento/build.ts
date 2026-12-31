// Arma el PDF de la planilla: resumen, y por persona su boleta con el pago y los comprobantes.
// La librería entra por parámetro para que este archivo no dependa de Deno.
export interface FileContent { name: string; mime: string; bytes: Uint8Array }
export interface Concept { label: string; amount: number }
export interface Payslip {
  name: string;
  days: string;
  income: Concept[];
  deductions: Concept[];
  gross: number;
  net: number;
  method: string;
  /** Lo que fue por banco y lo que fue en efectivo; suman el neto. */
  bank: number;
  cash: number;
  paidDate: string;
  signed: boolean;
  note: string;
  /** Los que existen; los que no bajaron vienen en null. */
  receipts: (FileContent | null)[];
}
export interface PayrollBook { restaurant: string; period: string; payDate: string; approved: string; generated: string; currency: string; summary: boolean; people: Payslip[] }

/* eslint-disable @typescript-eslint/no-explicit-any -- pdf-lib entra como parámetro, sin tipos. */
type Lib = any;

const WIDTH = 612;
const HEIGHT = 792;
const MARGIN = 48;
const EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

/** Las letras estándar del PDF no traen ₡ ni emojis: se cambian para no romper el documento. */
export const printable = (value: string): string =>
  [...value.replace(/₡/g, 'CRC ').replace(/[\u202f\u2007\t\n\r]/g, ' ')]
    .filter(char => { const code = char.codePointAt(0)!; return (code >= 32 && code < 127) || (code >= 160 && code < 256) || EXTRA.includes(char); })
    .join('');
export const money = (value: number, currency: string): string => {
  const [whole, cents] = Math.abs(value).toFixed(2).split('.');
  return `${value < 0 ? '-' : ''}${currency} ${whole.replace(/\B(?=(\d{3})+$)/g, '.')},${cents}`;
};
export const day = (iso: string): string => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : 'Sin fecha');

/** Documento vacío con sus letras, colores y la hoja que se escribe de arriba abajo. */
const start = async (lib: Lib) => {
  const { PDFDocument, StandardFonts, rgb } = lib;
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.16, 0.22);
  const soft = rgb(0.36, 0.39, 0.45);
  const blue = rgb(0.11, 0.31, 0.85);
  const red = rgb(0.71, 0.14, 0.09);
  const line = rgb(0.89, 0.91, 0.93);

  const fit = (value: string, font: Lib, size: number, width: number): string => {
    let out = printable(value);
    if (font.widthOfTextAtSize(out, size) <= width) return out;
    while (out.length > 1 && font.widthOfTextAtSize(`${out}…`, size) > width) out = out.slice(0, -1);
    return `${out}…`;
  };

  const writer = (firstIndex: number) => {
    let index = firstIndex;
    let page = pdf.insertPage(index, [WIDTH, HEIGHT]);
    let y = HEIGHT - MARGIN;
    const room = (height: number) => {
      if (y - height < MARGIN) { index += 1; page = pdf.insertPage(index, [WIDTH, HEIGHT]); y = HEIGHT - MARGIN; }
    };
    return {
      write(value: string, options: { size?: number; font?: Lib; color?: Lib } = {}) {
        const size = options.size ?? 11;
        room(size + 6);
        y -= size;
        page.drawText(fit(value, options.font ?? regular, size, WIDTH - 2 * MARGIN), { x: MARGIN, y, size, font: options.font ?? regular, color: options.color ?? ink });
        y -= 6;
      },
      row(cells: { text: string; x: number; width: number; right?: boolean; color?: Lib }[], options: { size?: number; font?: Lib } = {}) {
        const size = options.size ?? 10;
        const font = options.font ?? regular;
        room(size + 10);
        y -= size + 2;
        for (const cell of cells) {
          const value = fit(cell.text, font, size, cell.width);
          page.drawText(value, { x: cell.right ? cell.x + cell.width - font.widthOfTextAtSize(value, size) : cell.x, y, size, font, color: cell.color ?? ink });
        }
        y -= 5;
        page.drawLine({ start: { x: MARGIN, y }, end: { x: WIDTH - MARGIN, y }, thickness: 0.6, color: line });
        y -= 3;
      },
      gap(height: number) { y -= height; },
    };
  };
  const finish = async (title: string): Promise<Uint8Array> => {
    const pages = pdf.getPages();
    pages.forEach((page: Lib, index: number) => {
      const label = `${index + 1} / ${pages.length}`;
      page.drawText(label, { x: page.getSize().width - 24 - regular.widthOfTextAtSize(label, 8), y: 12, size: 8, font: regular, color: soft });
    });
    pdf.setTitle(printable(title));
    return pdf.save();
  };
  return { pdf, regular, bold, ink, soft, blue, red, fit, writer, finish };
};

/** Cómo se le pagó, en una línea. */
export const paymentLine = (person: Payslip, currency: string): string => {
  if (!person.method) return 'Pago pendiente';
  if (person.cash > 0 && person.bank > 0) return `${person.method} ${money(person.bank, currency)} + Efectivo ${money(person.cash, currency)}`;
  return `${person.method} ${money(person.net, currency)}`;
};

export const buildPayrollBook = async (lib: Lib, input: PayrollBook): Promise<Uint8Array> => {
  const { PDFDocument } = lib;
  const { pdf, bold, ink, soft, blue, red, fit, writer, finish } = await start(lib);

  const addFile = async (file: FileContent, caption: string): Promise<boolean> => {
    const start = pdf.getPageCount();
    try {
      const jpg = file.bytes[0] === 0xff && file.bytes[1] === 0xd8;
      if (jpg || (file.bytes[0] === 0x89 && file.bytes[1] === 0x50)) {
        const image = jpg ? await pdf.embedJpg(file.bytes) : await pdf.embedPng(file.bytes);
        const page = pdf.addPage([WIDTH, HEIGHT]);
        page.drawText(fit(caption, bold, 11, WIDTH - 2 * MARGIN), { x: MARGIN, y: HEIGHT - MARGIN, size: 11, font: bold, color: soft });
        const scale = Math.min((WIDTH - 2 * MARGIN) / image.width, (HEIGHT - 2 * MARGIN - 24) / image.height);
        page.drawImage(image, { x: (WIDTH - image.width * scale) / 2, y: HEIGHT - MARGIN - 18 - image.height * scale, width: image.width * scale, height: image.height * scale });
        return true;
      }
      const source = await PDFDocument.load(file.bytes, { ignoreEncryption: true, updateMetadata: false });
      if (source.isEncrypted) return false;
      for (const page of await pdf.copyPages(source, source.getPageIndices())) pdf.addPage(page);
      return pdf.getPageCount() > start;
    } catch (cause) {
      console.error('Archivo no incluido', cause instanceof Error ? cause.message : '');
      while (pdf.getPageCount() > start) pdf.removePage(pdf.getPageCount() - 1);
      return false;
    }
  };

  const cash = (value: number) => money(value, input.currency);
  const included: number[] = [];
  for (const person of input.people) {
    const coverAt = pdf.getPageCount();
    let count = 0;
    for (const [index, receipt] of person.receipts.entries()) {
      if (receipt && await addFile(receipt, `Comprobante ${index + 1} de ${person.receipts.length} · ${person.name}`)) count += 1;
    }
    included.push(count);
    // La boleta se escribe al final, cuando ya se sabe qué se pudo incluir.
    const out = writer(coverAt);
    out.write(input.restaurant, { size: 12, font: bold, color: soft });
    out.write('Boleta de pago', { size: 13, font: bold, color: blue });
    out.write(person.name, { size: 20, font: bold });
    out.write(`${input.period} · ${person.days}`, { color: soft });
    out.gap(10);
    const pair = (label: string, amount: string, color?: Lib) => [
      { text: label, x: MARGIN, width: 380, color }, { text: amount, x: 432, width: WIDTH - MARGIN - 432, right: true, color },
    ];
    out.row(pair('Ingresos', '', blue), { font: bold });
    for (const item of person.income) out.row(pair(item.label, cash(item.amount)));
    out.row(pair('Total ingresos', cash(person.gross)), { font: bold });
    out.gap(8);
    out.row(pair('Rebajos', '', blue), { font: bold });
    for (const item of person.deductions) out.row(pair(item.label, cash(item.amount)));
    out.row(pair('Total rebajos', cash(person.deductions.reduce((sum, item) => sum + item.amount, 0))), { font: bold });
    out.gap(10);
    out.write(`Neto: ${cash(person.net)}`, { size: 20, font: bold });
    out.gap(6);
    out.write(`Forma de pago: ${paymentLine(person, input.currency)}`, { font: bold, color: person.method ? ink : red });
    if (person.paidDate) out.write(`Fecha de pago: ${day(person.paidDate)}`);
    if (person.note) for (const part of person.note.match(/.{1,95}(\s|$)/g) ?? [person.note]) out.write(part.trim(), { size: 9, color: soft });
    const complete = count > 0 && count === person.receipts.length;
    if (person.receipts.length > 0 || person.bank > 0) out.write(
      complete ? `Comprobantes incluidos: ${count}` : person.receipts.length === 0 ? 'Sin comprobante adjunto' : `Comprobantes incluidos: ${count} de ${person.receipts.length}`,
      { font: bold, color: complete ? ink : red },
    );
    out.gap(44);
    out.write('Recibí conforme: ______________________________    Fecha: ____ / ____ / ______');
    if (person.signed) out.write('Marcada como firmada en la app.', { size: 9, color: soft });
    out.gap(6);
    out.write(`${input.approved} · Generado el ${input.generated}`, { size: 9, color: soft });
  }

  if (input.summary) {
    const out = writer(0);
    out.write(input.restaurant, { size: 18, font: bold });
    out.write(`Planilla ${input.period}`, { size: 14, font: bold, color: blue });
    out.write(`${input.people.length} personas · Fecha de pago: ${day(input.payDate)} · ${input.approved}`, { color: soft });
    out.gap(8);
    const columns = (a: string, b: string, c: string, d: string, e: string, color?: Lib) => [
      { text: a, x: MARGIN, width: 150 }, { text: b, x: 202, width: 100, right: true }, { text: c, x: 306, width: 100, right: true },
      { text: d, x: 410, width: 100, right: true }, { text: e, x: 516, width: WIDTH - MARGIN - 516, right: true, color },
    ];
    out.row(columns('Persona', 'Por banco', 'En efectivo', 'Neto', 'Compr.'), { font: bold, size: 9 });
    input.people.forEach((person, index) => out.row(columns(
      person.name, cash(person.bank), cash(person.cash), cash(person.net), !person.method ? 'Pendiente' : included[index] > 0 ? 'Sí' : person.bank > 0 ? 'Falta' : 'No lleva',
      person.method && (included[index] > 0 || person.bank === 0) ? undefined : red,
    ), { size: 9 }));
    const total = (key: 'bank' | 'cash' | 'net') => cash(input.people.reduce((sum, person) => sum + person[key], 0));
    out.row(columns('Total', total('bank'), total('cash'), total('net'), ''), { font: bold, size: 9 });
    out.gap(8);
    out.write(`Generado el ${input.generated}`, { size: 9, color: soft });
  }

  return finish(`Planilla ${input.period}`);
};
