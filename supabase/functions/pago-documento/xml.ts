/** Lo que se imprime de una factura electrónica cuando el proveedor no mandó el PDF. */
export interface XmlInvoice {
  kind: string;
  key: string;
  number: string;
  date: string;
  seller: string;
  sellerId: string;
  buyer: string;
  buyerId: string;
  condition: string;
  currency: string;
  lines: { detail: string; quantity: string; unit: string; price: number; total: number }[];
  discounts: number;
  tax: number;
  otherCharges: number;
  total: number;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const clean = (value: string): string => value
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
  })
  .replace(/\s+/g, ' ').trim();

/** Contenido de cada etiqueta con ese nombre, con o sin prefijo. */
const blocks = (xml: string, name: string): string[] =>
  [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g'))].map(match => match[1]);
const block = (xml: string, name: string): string => blocks(xml, name)[0] ?? '';
const text = (xml: string, name: string): string => clean(block(xml, name));
const amount = (xml: string, name: string): number => Number(text(xml, name)) || 0;

const KINDS: Record<string, string> = {
  FacturaElectronica: 'Factura electrónica',
  TiqueteElectronico: 'Tiquete electrónico',
  NotaCreditoElectronica: 'Nota de crédito electrónica',
  NotaDebitoElectronica: 'Nota de débito electrónica',
};
const CONDITIONS: Record<string, string> = { '01': 'Contado', '02': 'Crédito' };

/** null si no es un documento de Hacienda (por ejemplo, la respuesta de aceptación). */
export const parseInvoice = (xml: string): XmlInvoice | null => {
  const root = Object.keys(KINDS).find(name => new RegExp(`<(?:\\w+:)?${name}[\\s>]`).test(xml));
  const key = text(xml, 'Clave').replace(/\D/g, '');
  if (!root || key.length !== 50) return null;
  const seller = block(xml, 'Emisor');
  const buyer = block(xml, 'Receptor');
  const summary = block(xml, 'ResumenFactura');
  const condition = text(xml, 'CondicionVenta');
  return {
    kind: KINDS[root], key,
    number: text(xml, 'NumeroConsecutivo'),
    date: text(xml, 'FechaEmision').slice(0, 10),
    seller: text(seller, 'Nombre'), sellerId: text(seller, 'Numero'),
    buyer: text(buyer, 'Nombre'), buyerId: text(buyer, 'Numero'),
    condition: CONDITIONS[condition] ?? condition,
    currency: text(summary, 'CodigoMoneda') || 'CRC',
    lines: blocks(xml, 'LineaDetalle').map(line => ({
      detail: text(line, 'Detalle'),
      quantity: String(amount(line, 'Cantidad')),
      unit: text(line, 'UnidadMedida'),
      price: amount(line, 'PrecioUnitario'),
      total: amount(line, 'MontoTotalLinea') || amount(line, 'SubTotal'),
    })),
    discounts: amount(summary, 'TotalDescuentos'),
    tax: amount(summary, 'TotalImpuesto'),
    otherCharges: amount(summary, 'TotalOtrosCargos'),
    total: amount(summary, 'TotalComprobante'),
  };
};
