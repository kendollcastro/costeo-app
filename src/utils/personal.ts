import type { Employee, EmployeePayType } from '../types';
import type { TranslationKey } from '../i18n/translations';
import { AREA_LABEL_KEYS, PAY_TYPE_LABEL_KEYS } from '../domain/personal/constants';
import { parseISODate } from '../domain/personal/week';

type Translate = (key: TranslationKey) => string;

export const areaLabel = (area: string | null | undefined, t: Translate): string => {
    if (!area) return '—';
    const key = AREA_LABEL_KEYS[area];
    return key ? t(key as TranslationKey) : area;
};

export const payTypeLabel = (payType: EmployeePayType, t: Translate): string =>
    t(PAY_TYPE_LABEL_KEYS[payType] as TranslationKey);

export const employeeDisplayName = (employee: Employee): string =>
    employee.display_name?.trim() || employee.full_name;

export const formatMoney = (
    value: number,
    currency: 'usd' | 'crc' = 'crc',
    language: 'en' | 'es' = 'es'
): string =>
    new Intl.NumberFormat(language === 'en' ? 'en-US' : 'es-CR', {
        style: 'currency',
        currency: currency === 'usd' ? 'USD' : 'CRC',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(value || 0);

export const formatDateLabel = (
    isoDate: string | null | undefined,
    language: 'en' | 'es' = 'es'
): string => {
    if (!isoDate) return '—';
    const locale = language === 'en' ? 'en-US' : 'es-CR';
    return new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    }).format(parseISODate(isoDate));
};

export const formatDateTimeLabel = (
    isoDateTime: string | null | undefined,
    language: 'en' | 'es' = 'es'
): string => {
    if (!isoDateTime) return '—';
    const date = new Date(isoDateTime);
    if (Number.isNaN(date.getTime())) return isoDateTime;
    const locale = language === 'en' ? 'en-US' : 'es-CR';
    return new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(date);
};
