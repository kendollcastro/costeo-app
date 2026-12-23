import { clientStorageKey } from '../services/clientStorage';

/** Redondeo monetario a 2 decimales (colones). */
export const round2 = (value: number): number => {
    if (!Number.isFinite(value)) return 0;
    const sign = value < 0 ? -1 : 1;
    return (sign * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100;
};

let cachedCurrency: 'crc' | 'usd' | null = null;

const readCurrency = (): 'crc' | 'usd' => {
    if (cachedCurrency) return cachedCurrency;

    let currency: 'crc' | 'usd' = 'crc';
    try {
        const stored = localStorage.getItem(clientStorageKey('horizon_hill_settings'));
        if (stored) {
            const settings = JSON.parse(stored);
            if (settings.currency === 'usd' || settings.currency === 'crc') {
                currency = settings.currency;
            }
        }
    } catch {
        // Fallback to default
    }

    cachedCurrency = currency;
    return currency;
};

export const invalidateCurrencyCache = (): void => {
    cachedCurrency = null;
};

let crcFormatter: Intl.NumberFormat | null = null;
let usdFormatter: Intl.NumberFormat | null = null;

export const formatCurrency = (amount: number): string => {
    const currency = readCurrency();

    if (currency === 'crc') {
        crcFormatter ??= new Intl.NumberFormat('es-CR', {
            style: 'currency',
            currency: 'CRC',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
        return crcFormatter.format(amount);
    }

    usdFormatter ??= new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    return usdFormatter.format(amount);
};
