import { isRecord, type JsonRecord } from './parse.ts';

/** Fila que recibe replace_invu_catalog(). Sin APIs de Deno, para poder probarla. */
export interface CatalogRow {
  kind: 'ingredient' | 'menu_item';
  invu_id: number;
  code: string;
  name: string;
  unit: 'g' | 'ml' | 'u';
  unit_cost: number;
}

/** Unidades de Invu: 2 g, 3 kg, 8 unidad, 12 L, 13 ml. El factor lleva a la unidad base. */
const UNITS: Record<number, { unit: CatalogRow['unit']; factor: number }> = {
  2: { unit: 'g', factor: 1 },
  3: { unit: 'g', factor: 1000 },
  8: { unit: 'u', factor: 1 },
  12: { unit: 'ml', factor: 1000 },
  13: { unit: 'ml', factor: 1 },
};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const cost = (value: unknown): number => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
};

const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;

export const mapIngredients = (rows: JsonRecord[]): { rows: CatalogRow[]; skipped: string[] } => {
  const result: CatalogRow[] = [];
  const skipped: string[] = [];
  for (const row of rows) {
    const id = Number(row.id);
    const name = text(row.name);
    if (!Number.isInteger(id) || id <= 0 || !name || Number(row.status) !== 1) continue;
    const unit = UNITS[Number(row.unit_id)];
    if (!unit) {
      skipped.push(name);
      continue;
    }
    result.push({
      kind: 'ingredient',
      invu_id: id,
      code: text(row.code),
      name,
      unit: unit.unit,
      unit_cost: round6(cost(row.cost) / unit.factor),
    });
  }
  return { rows: result, skipped };
};

/** Los productos sin costo (avisos de cocina, descorche) no son merma. */
export const mapMenuItems = (rows: JsonRecord[]): CatalogRow[] => {
  const result: CatalogRow[] = [];
  for (const row of rows) {
    const id = Number(row.id);
    const name = text(row.name);
    const unitCost = cost(row.cost);
    if (!Number.isInteger(id) || id <= 0 || !name || Number(row.status) !== 1 || unitCost === 0) continue;
    result.push({ kind: 'menu_item', invu_id: id, code: text(row.code), name, unit: 'u', unit_cost: round6(unitCost) });
  }
  return result;
};

export interface CatalogPage {
  data: JsonRecord[];
  lastPage: number;
}

export const parseCatalogPage = (body: unknown): CatalogPage => {
  if (!isRecord(body) || !Array.isArray(body.data) || !isRecord(body.meta)) {
    throw new Error('La respuesta de Invu tiene un formato inesperado');
  }
  const lastPage = Number(body.meta.last_page);
  if (!Number.isInteger(lastPage) || lastPage < 0 || lastPage > 50) {
    throw new Error('La paginación de Invu tiene un formato inesperado');
  }
  return { data: body.data.filter(isRecord), lastPage };
};
