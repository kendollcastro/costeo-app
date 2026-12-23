import type { ServicePaymentMethod, ServicePeriodStatus } from '../types';
import type { TranslationKey } from '../i18n/translations';
import type { RepartoArea } from '../domain/servicio/reparto';

export const SERVICE_PAYMENT_METHODS: readonly ServicePaymentMethod[] = [
    'cash',
    'transfer',
    'sinpe',
    'check',
];

const PAYMENT_METHOD_KEYS: Record<ServicePaymentMethod, TranslationKey> = {
    cash: 'service.method.cash',
    transfer: 'service.method.transfer',
    sinpe: 'service.method.sinpe',
    check: 'service.method.check',
};

const PERIOD_STATUS_KEYS: Record<ServicePeriodStatus, TranslationKey> = {
    draft: 'service.status.draft',
    approved: 'service.status.approved',
    paid: 'service.status.paid',
};

const AREA_KEYS: Record<RepartoArea, TranslationKey> = {
    salon: 'service.reparto.area.salon',
    cocina: 'service.reparto.area.cocina',
    apoyo: 'service.reparto.area.apoyo',
    otro: 'service.reparto.area.otro',
};

type Translate = (key: TranslationKey) => string;

export const serviceAreaLabel = (area: RepartoArea, t: Translate): string =>
    t(AREA_KEYS[area]);

export const paymentMethodLabel = (
    method: ServicePaymentMethod | null | undefined,
    t: Translate
): string => (method ? t(PAYMENT_METHOD_KEYS[method]) : t('service.method.pending'));

export const periodStatusLabel = (status: ServicePeriodStatus, t: Translate): string =>
    t(PERIOD_STATUS_KEYS[status]);
