// Arma el PDF: por cada pago, una portada, sus facturas y sus comprobantes.
// La librería entra por parámetro para que este archivo no dependa de Deno.
import type { XmlInvoice } from './xml.ts';

export interface FileContent { name: string; mime: string; bytes: Uint8Array }
export interface DossierBill {
  number: string;
  date: string;
  currency: string;
  total: number;
  applied: number;
  balance: number;
  doc: FileContent | null;
  xml: XmlInvoice | null;
}
export interface DossierPayment {
  vendor: string;
  date: string;
  method: string;
  reference: string;
  amount: number;
  currency: string;
  recordedBy: string;
  voided: boolean;
  bills: DossierBill[];
  receipts: FileContent[];
}
export interface Dossier { restaurant: string; generated: string; payments: DossierPayment[] }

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
export const day = (iso: string): string => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');

const isJpg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50;

export const buildDossier = async (lib: Lib, input: Dossier): Promise<{ bytes: Uint8Array; missing: number }> => {
  const { PDFDocument, StandardFonts, rgb } = lib;
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.16, 0.22);
  const soft = rgb(0.36, 0.39, 0.45);
  const blue = rgb(0.11, 0.31, 0.85);
  const red = rgb(0.71, 0.14, 0.09);
  const line = rgb(0.89, 0.91, 0.93);
  let missing = 0;

  const fit = (value: string, font: Lib, size: number, width: number): string => {
    let out = printable(value);
    if (font.widthOfTextAtSize(out, size) <= width) return out;
    while (out.length > 1 && font.widthOfTextAtSize(`${out}…`, size) > width) out = out.slice(0, -1);
    return `${out}…`;
  };

  /** Hoja que se escribe de arriba abajo y pasa a otra cuando se llena. */
  const writer = (firstIndex: number) => {
    let index = firstIndex;
    let page = pdf.insertPage(index, [WIDTH, HEIGHT]);
    let y = HEIGHT - MARGIN;
    const room = (height: number) => {
      if (y - height < MARGIN) { index += 1; page = pdf.insertPage(index, [WIDTH, HEIGHT]); y = HEIGHT - MARGIN; }
    };
    return {
      get last() { return index; },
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
          const x = cell.right ? cell.x + cell.width - font.widthOfTextAtSize(value, size) : cell.x;
          page.drawText(value, { x, y, size, font, color: cell.color ?? ink });
        }
        y -= 5;
        page.drawLine({ start: { x: MARGIN, y }, end: { x: WIDTH - MARGIN, y }, thickness: 0.6, color: line });
        y -= 3;
      },
      gap(height: number) { y -= height; },
    };
  };

  const addFile = async (file: FileContent, caption: string): Promise<boolean> => {
    const start = pdf.getPageCount();
    try {
      if (isJpg(file.bytes) || isPng(file.bytes)) {
        const image = isJpg(file.bytes) ? await pdf.embedJpg(file.bytes) : await pdf.embedPng(file.bytes);
        const page = pdf.addPage([WIDTH, HEIGHT]);
        page.drawText(fit(caption, bold, 11, WIDTH - 2 * MARGIN), { x: MARGIN, y: HEIGHT - MARGIN, size: 11, font: bold, color: soft });
        const scale = Math.min((WIDTH - 2 * MARGIN) / image.width, (HEIGHT - 2 * MARGIN - 24) / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        page.drawImage(image, { x: (WIDTH - width) / 2, y: HEIGHT - MARGIN - 18 - height, width, height });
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

  const addXml = (invoice: XmlInvoice) => {
    const out = writer(pdf.getPageCount());
    const cash = (value: number) => money(value, invoice.currency);
    out.write(invoice.seller, { size: 16, font: bold });
    out.write(`Cédula ${invoice.sellerId}`, { color: soft });
    out.gap(6);
    out.write(`${invoice.kind} ${invoice.number}`, { size: 13, font: bold, color: blue });
    out.write(`Fecha ${day(invoice.date)} · ${invoice.condition} · Clave ${invoice.key}`, { size: 9, color: soft });
    out.write(`Cliente: ${invoice.buyer || '—'}${invoice.buyerId ? ` · ${invoice.buyerId}` : ''}`);
    out.gap(8);
    const columns = (detail: string, quantity: string, price: string, total: string) => [
      { text: detail, x: MARGIN, width: 250 }, { text: quantity, x: 306, width: 70, right: true },
      { text: price, x: 380, width: 86, right: true }, { text: total, x: 470, width: WIDTH - MARGIN - 470, right: true },
    ];
    out.row(columns('Detalle', 'Cantidad', 'Precio', 'Total'), { font: bold });
    for (const item of invoice.lines) out.row(columns(item.detail, `${item.quantity} ${item.unit}`, cash(item.price), cash(item.total)), { size: 9 });
    out.gap(6);
    if (invoice.discounts) out.row(columns('', '', 'Descuentos', cash(invoice.discounts)));
    out.row(columns('', '', 'IVA', cash(invoice.tax)));
    if (invoice.otherCharges) out.row(columns('', '', 'Otros cargos', cash(invoice.otherCharges)));
    out.row(columns('', '', 'Total', cash(invoice.total)), { font: bold, size: 11 });
    out.gap(8);
    out.write('Hoja generada con los datos del XML de Hacienda.', { size: 9, color: soft });
  };

  if (input.payments.length > 1) {
    const out = writer(0);
    out.write(input.restaurant, { size: 18, font: bold });
    out.write(`${input.payments.length} pagos a proveedores`, { size: 14, font: bold, color: blue });
    out.gap(8);
    const columns = (a: string, b: string, c: string, d: string) => [
      { text: a, x: MARGIN, width: 66 }, { text: b, x: 118, width: 200 }, { text: c, x: 322, width: 138 }, { text: d, x: 462, width: WIDTH - MARGIN - 462, right: true },
    ];
    out.row(columns('Fecha', 'Proveedor', 'Forma y referencia', 'Monto'), { font: bold });
    for (const item of input.payments) out.row(columns(day(item.date), item.vendor, [item.method, item.reference].filter(Boolean).join(' '), money(item.amount, item.currency)));
    out.gap(4);
    for (const currency of [...new Set(input.payments.map(item => item.currency))]) {
      const total = input.payments.filter(item => item.currency === currency && !item.voided).reduce((sum, item) => sum + item.amount, 0);
      out.row(columns('', '', 'Total', money(total, currency)), { font: bold, size: 11 });
    }
    out.gap(8);
    out.write(`Generado el ${input.generated}`, { size: 9, color: soft });
  }

  for (const payment of input.payments) {
    const coverAt = pdf.getPageCount();
    const status: string[] = [];
    for (const [index, bill] of payment.bills.entries()) {
      const caption = `Factura ${bill.number} · ${payment.vendor}`;
      if (bill.doc && await addFile(bill.doc, caption)) status[index] = 'Adjunta';
      else if (bill.xml) { addXml(bill.xml); status[index] = 'Del XML'; }
      else { status[index] = bill.doc ? 'Ilegible' : 'Falta'; missing += 1; }
    }
    let receipts = 0;
    for (const [index, receipt] of payment.receipts.entries()) {
      if (await addFile(receipt, `Comprobante ${index + 1} de ${payment.receipts.length} · ${payment.vendor}`)) receipts += 1;
    }
    if (receipts === 0) missing += 1;

    // La portada se escribe al final, cuando ya se sabe qué se pudo incluir.
    const out = writer(coverAt);
    out.write(input.restaurant, { size: 12, font: bold, color: soft });
    out.write(payment.voided ? 'PAGO ANULADO' : 'Pago a proveedor', { size: 13, font: bold, color: payment.voided ? red : blue });
    out.write(payment.vendor, { size: 20, font: bold });
    out.write(money(payment.amount, payment.currency), { size: 26, font: bold });
    out.gap(4);
    out.write(`Fecha de pago: ${day(payment.date)}`);
    out.write(`Forma: ${payment.method}${payment.reference ? ` · Referencia: ${payment.reference}` : ' · Sin referencia'}`);
    if (payment.recordedBy) out.write(`Registró: ${payment.recordedBy}`);
    out.gap(12);
    const columns = (a: string, b: string, c: string, d: string, e: string, f: string, color?: Lib) => [
      { text: a, x: MARGIN, width: 126 }, { text: b, x: 178, width: 58 }, { text: c, x: 238, width: 84, right: true },
      { text: d, x: 326, width: 84, right: true }, { text: e, x: 414, width: 78, right: true }, { text: f, x: 500, width: WIDTH - MARGIN - 500, color },
    ];
    out.row(columns('Factura', 'Fecha', 'Total', 'Se pagó', 'Falta hoy', 'Archivo'), { font: bold, size: 9 });
    payment.bills.forEach((bill, index) => out.row(columns(
      bill.number, day(bill.date), money(bill.total, bill.currency), money(bill.applied, bill.currency), money(Math.max(0, bill.balance), bill.currency), status[index],
      status[index] === 'Falta' || status[index] === 'Ilegible' ? red : undefined,
    ), { size: 9 }));
    out.gap(10);
    out.write(
      receipts === payment.receipts.length && receipts > 0 ? `Comprobantes de pago incluidos: ${receipts}`
        : payment.receipts.length === 0 ? 'Sin comprobante de pago adjunto' : `Comprobantes incluidos: ${receipts} de ${payment.receipts.length}`,
      { font: bold, color: receipts === payment.receipts.length && receipts > 0 ? ink : red }
    );
    out.write(`Generado el ${input.generated}`, { size: 9, color: soft });
  }

  const pages = pdf.getPages();
  pages.forEach((page: Lib, index: number) => {
    const label = `${index + 1} / ${pages.length}`;
    const { width } = page.getSize();
    page.drawText(label, { x: width - 24 - regular.widthOfTextAtSize(label, 8), y: 12, size: 8, font: regular, color: soft });
  });
  pdf.setTitle(printable(input.payments.length === 1 ? `Pago ${input.payments[0].vendor} ${day(input.payments[0].date)}` : `Pagos ${input.restaurant}`));
  return { bytes: await pdf.save(), missing };
};
