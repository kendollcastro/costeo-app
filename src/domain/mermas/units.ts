import type { WasteBaseUnit } from '../../types';
import type { TranslationKey } from '../../i18n/translations';
import { round2 } from '../../utils/currency';

/**
 * Unidades de registro de mermas. El catálogo de Invu guarda la unidad base
 * (g, ml o u); quien registra puede elegir g/kg, ml/L o unidad.
 */
export type WasteInputUnit = 'g' | 'kg' | 'ml' | 'L' | 'u';

export const WASTE_INPUT_UNITS: readonly WasteInputUnit[] = ['g', 'kg', 'ml', 'L', 'u'];

/** Unidades que se ofrecen según la unidad base del producto. */
export const inputUnitsForBase = (base: WasteBaseUnit): WasteInputUnit[] => {
    switch (base) {
        case 'g':
            return ['g', 'kg'];
        case 'ml':
            return ['ml', 'L'];
        case 'u':
            return ['u'];
    }
};

export const baseUnitOf = (unit: WasteInputUnit): WasteBaseUnit => {
    switch (unit) {
        case 'g':
        case 'kg':
            return 'g';
        case 'ml':
        case 'L':
            return 'ml';
        case 'u':
            return 'u';
    }
};

/**
 * Convierte la cantidad elegida a la unidad base del catálogo.
 * Rechaza 0, negativos y no numéricos.
 */
export const toBase = (quantity: unknown, unit: WasteInputUnit): number => {
    const value = typeof quantity === 'string' ? Number(quantity) : Number(quantity);
    if (!Number.isFinite(value) || value <= 0) {
        throw new Error('WASTE_QUANTITY_INVALID');
    }
    const factor = unit === 'kg' || unit === 'L' ? 1000 : 1;
    return value * factor;
};

/** Costo estimado de una merma: cantidad en base × costo por unidad base. */
export const estimateCost = (baseQuantity: number, unitCost: number): number => {
    if (!Number.isFinite(baseQuantity) || !Number.isFinite(unitCost)) return 0;
    return round2(baseQuantity * unitCost);
};

const formatNumber = (value: number, language: 'en' | 'es'): string =>
    new Intl.NumberFormat(language === 'en' ? 'en-US' : 'es-CR', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 3,
    }).format(value);

/**
 * Formato legible de una cantidad en unidad base:
 * 1500 g → "1,5 kg"; 500 g → "500 g"; 250 ml → "250 ml"; 2 u → "2".
 */
export const formatQuantity = (
    baseQuantity: number,
    baseUnit: WasteBaseUnit,
    language: 'en' | 'es' = 'es'
): string => {
    const value = Number.isFinite(baseQuantity) ? baseQuantity : 0;
    if (baseUnit === 'g' && Math.abs(value) >= 1000) {
        return `${formatNumber(value / 1000, language)} kg`;
    }
    if (baseUnit === 'ml' && Math.abs(value) >= 1000) {
        return `${formatNumber(value / 1000, language)} L`;
    }
    if (baseUnit === 'u') {
        return formatNumber(value, language);
    }
    return `${formatNumber(value, language)} ${baseUnit}`;
};

/**
 * Precio para mostrar por producto. El catálogo guarda el costo por unidad
 * base (g, ml o u): por gramo se muestra por kg (×1000), por mililitro por
 * litro (×1000) y por unidad tal cual. Solo afecta el texto: el costo que se
 * estima y se guarda sigue usando estimateCost con la unidad base.
 */
export const displayPrice = (
    unitCost: number,
    baseUnit: WasteBaseUnit
): { amount: number; unitLabelKey: TranslationKey } => {
    const cost = Number.isFinite(unitCost) ? unitCost : 0;
    switch (baseUnit) {
        case 'g':
            return { amount: round2(cost * 1000), unitLabelKey: 'waste.unitPrint.kg' };
        case 'ml':
            return { amount: round2(cost * 1000), unitLabelKey: 'waste.unitPrint.L' };
        case 'u':
            return { amount: round2(cost), unitLabelKey: 'waste.unitPrint.u' };
    }
};
