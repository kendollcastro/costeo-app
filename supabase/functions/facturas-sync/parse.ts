export interface InboxDoc {
  key: string;
  type: 'factura' | 'tiquete' | 'nota_credito';
  date: string;
  tax_id: string;
  vendor: string;
  on_credit: boolean;
  days: number;
  currency: 'CRC' | 'USD';
  total: number;
}

const TYPES: Record<string, InboxDoc['type']> = {
  facturaelectronica: 'factura',
  tiqueteelectronico: 'tiquete',
  notacreditoelectronica: 'nota_credito',
};

const text = (value: unknown): string => (value == null ? '' : String(value)).trim();

/** "27/12/2026" o "2026-12-27…" → "2026-12-27"; vacío si no es una fecha real. */
export const isoDate = (value: unknown): string => {
  const raw = text(value);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  const iso = local ? `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}` : raw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : '';
};

/** Una fila de la hoja "Resumen". null = no sirve (sin clave, sin total, moneda rara o a nombre de otra empresa). */
export const toInboxDoc = (row: Record<string, unknown>, ownTaxId: string): InboxDoc | null => {
  const key = text(row['Clave']).replace(/\D/g, '');
  const type = TYPES[text(row['Tipo']).toLowerCase()];
  const date = isoDate(row['Fecha']);
  const total = Math.round(Number(row['Total']) * 100) / 100;
  const currency = text(row['Moneda']).toUpperCase() || 'CRC';
  const vendor = text(row['Proveedor']);
  const receiver = text(row['Receptor']).replace(/\D/g, '');
  if (key.length !== 50 || !type || !date || !vendor || !(total > 0) || (currency !== 'CRC' && currency !== 'USD')) return null;
  if (receiver && ownTaxId && receiver !== ownTaxId) return null;
  const days = Math.trunc(Number(text(row['Plazo (días)']).replace(/\D/g, '')) || 0);
  return {
    key, type, date, vendor, total, currency,
    tax_id: text(row['Cédula proveedor']).replace(/\D/g, ''),
    on_credit: /^cr[eé]dito$/i.test(text(row['Condición'])),
    days: Math.min(days, 365),
  };
};
