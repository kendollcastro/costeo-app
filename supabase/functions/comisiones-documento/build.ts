// Arma el PDF de comisiones: uno o varios pagos, cada uno con su detalle y sus comprobantes.
// La librería entra por parámetro para que este archivo no dependa de Deno.
export interface FileContent { name: string; mime: string; bytes: Uint8Array }
export interface CommissionItem { day: string; detail: string; base: number; pct: number; amount: number }
export interface CommissionPayment {
  provider: string;
  company: string;
  date: string;
  method: string;
  reference: string;
  recordedBy: string;
  items: CommissionItem[];
  /** Los que existen; los que no bajaron vienen en null. */
  receipts: (FileContent | null)[];
}
export interface CommissionBook { restaurant: string; title: string; generated: string; currency: string; payments: CommissionPayment[] }

/** Nombre del pago con comida; lo usa también index.ts. */
export const CREDIT_METHOD = 'Canje por comida';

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
const totalOf = (payment: CommissionPayment): number => payment.items.reduce((sum, item) => sum + item.amount, 0);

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
      /** Casilla para marcar a mano, con el nombre y el monto. */
      check(name: string, amount: string) {
        // Que el nombre no quede solo al pie de la hoja.
        room(64);
        y -= 16;
        page.drawRectangle({ x: MARGIN, y: y - 2, width: 14, height: 14, borderWidth: 1.2, borderColor: ink });
        const right = bold.widthOfTextAtSize(amount, 14);
        page.drawText(fit(name, bold, 14, WIDTH - 2 * MARGIN - 34 - right), { x: MARGIN + 24, y, size: 14, font: bold, color: ink });
        page.drawText(amount, { x: WIDTH - MARGIN - right, y, size: 14, font: bold, color: ink });
        y -= 5;
      },
      under(value: string, options: { size?: number; font?: Lib; color?: Lib } = {}) {
        const size = options.size ?? 11;
        room(size + 6);
        y -= size;
        page.drawText(fit(value, options.font ?? regular, size, WIDTH - 2 * MARGIN - 24), { x: MARGIN + 24, y, size, font: options.font ?? regular, color: options.color ?? ink });
        y -= 5;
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

export interface PendingPayment {
  provider: string;
  company: string;
  /** "SINPE 8000 0000 · a nombre de Ana"; vacío si faltan los datos. */
  payTo: string;
  missing: string;
  /** A nombre de quién está la cuenta, en su propio renglón. */
  note?: string;
  items: CommissionItem[];
}
export interface PendingList { restaurant: string; generated: string; currency: string; payments: PendingPayment[] }

/** Lista para quien va a pagar: a quién, cuánto y a qué número, con casilla para marcar. */
export const buildPendingList = async (lib: Lib, input: PendingList): Promise<Uint8Array> => {
  const { bold, soft, blue, red, writer, finish } = await start(lib);
  const cash = (value: number) => money(value, input.currency);
  const sum = (items: CommissionItem[]) => items.reduce((total, item) => total + item.amount, 0);
  const out = writer(0);
  out.write(input.restaurant, { size: 12, font: bold, color: soft });
  out.write('Comisiones por pagar', { size: 20, font: bold, color: blue });
  out.write(cash(input.payments.reduce((total, payment) => total + sum(payment.items), 0)), { size: 26, font: bold });
  out.write(`${input.payments.length} ${input.payments.length === 1 ? 'persona' : 'personas'} · Generada el ${input.generated}`, { color: soft });
  out.gap(12);
  for (const payment of input.payments) {
    out.check(payment.company ? `${payment.provider} · ${payment.company}` : payment.provider, cash(sum(payment.items)));
    if (payment.missing) out.under(payment.missing, { font: bold, color: red });
    else out.under(payment.payTo, { size: 12, font: bold });
    if (payment.note) out.under(payment.note);
    for (const item of payment.items) out.under(`${day(item.day)} · ${item.detail ? `${item.detail} · ` : ''}${item.pct}% de ${cash(item.base)} = ${cash(item.amount)}`, { size: 9, color: soft });
    out.gap(12);
  }
  return finish('Comisiones por pagar');
};

export const buildCommissionBook = async (lib: Lib, input: CommissionBook): Promise<Uint8Array> => {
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
  for (const payment of input.payments) {
    const coverAt = pdf.getPageCount();
    let count = 0;
    for (const [index, receipt] of payment.receipts.entries()) {
      if (receipt && await addFile(receipt, `Comprobante ${index + 1} de ${payment.receipts.length} · ${payment.provider}`)) count += 1;
    }
    included.push(count);
    const complete = count > 0 && count === payment.receipts.length;
    // El detalle se escribe al final, cuando ya se sabe qué se pudo incluir.
    const out = writer(coverAt);
    out.write(input.restaurant, { size: 12, font: bold, color: soft });
    out.write('Pago de comisión', { size: 13, font: bold, color: blue });
    out.write(payment.provider, { size: 20, font: bold });
    if (payment.company) out.write(payment.company, { color: soft });
    out.write(cash(totalOf(payment)), { size: 26, font: bold });
    out.gap(4);
    out.write(`Fecha de pago: ${day(payment.date)}`);
    out.write(`Forma: ${payment.method || 'Sin anotar'}${payment.reference ? ` · Referencia: ${payment.reference}` : ' · Sin referencia'}`);
    if (payment.recordedBy) out.write(`Registró: ${payment.recordedBy}`);
    out.gap(12);
    const columns = (a: string, b: string, c: string, d: string, e: string) => [
      { text: a, x: MARGIN, width: 66 }, { text: b, x: 118, width: 190 }, { text: c, x: 312, width: 96, right: true },
      { text: d, x: 412, width: 50, right: true }, { text: e, x: 466, width: WIDTH - MARGIN - 466, right: true },
    ];
    out.row(columns('Fecha', 'Cuenta', 'Base', '%', 'Comisión'), { font: bold });
    for (const item of payment.items) out.row(columns(day(item.day), item.detail, cash(item.base), `${item.pct}%`, cash(item.amount)));
    out.row(columns('', '', '', 'Total', cash(totalOf(payment))), { font: bold, size: 11 });
    out.gap(10);
    // El canje por comida no lleva comprobante: la constancia es la orden de Invu.
    if (payment.method !== CREDIT_METHOD) out.write(
      complete ? `Comprobantes incluidos: ${count}` : payment.receipts.length === 0 ? 'Sin comprobante adjunto' : `Comprobantes incluidos: ${count} de ${payment.receipts.length}`,
      { font: bold, color: complete ? ink : red },
    );
    out.write(`Generado el ${input.generated}`, { size: 9, color: soft });
  }

  if (input.payments.length > 1) {
    const out = writer(0);
    out.write(input.restaurant, { size: 18, font: bold });
    out.write(input.title, { size: 14, font: bold, color: blue });
    out.write(`${input.payments.length} pagos`, { color: soft });
    out.gap(8);
    const columns = (a: string, b: string, c: string, d: string, e: string, color?: Lib) => [
      { text: a, x: MARGIN, width: 62 }, { text: b, x: 114, width: 164 }, { text: c, x: 282, width: 122 },
      { text: d, x: 408, width: 72, color }, { text: e, x: 484, width: WIDTH - MARGIN - 484, right: true },
    ];
    out.row(columns('Pagado', 'Nombre', 'Forma y referencia', 'Comprobante', 'Monto'), { font: bold });
    input.payments.forEach((payment, index) => out.row(columns(
      day(payment.date), payment.provider, [payment.method, payment.reference].filter(Boolean).join(' '), payment.method === CREDIT_METHOD ? 'No lleva' : included[index] > 0 ? 'Sí' : 'Falta', cash(totalOf(payment)), included[index] > 0 || payment.method === CREDIT_METHOD ? undefined : red,
    )));
    out.row(columns('', '', '', 'Total', cash(input.payments.reduce((sum, payment) => sum + totalOf(payment), 0))), { font: bold, size: 11 });
    out.gap(8);
    out.write(`Generado el ${input.generated}`, { size: 9, color: soft });
  }

  return finish(input.title);
};
