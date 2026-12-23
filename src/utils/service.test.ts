import { describe, it, expect } from 'vitest';
import { translations, type TranslationKey } from '../i18n/translations';
import { SERVICE_PAYMENT_METHODS, paymentMethodLabel, periodStatusLabel, serviceAreaLabel } from './service';

const t = (key: TranslationKey): string => translations.es[key] || key;

describe('service labels', () => {
    it('lists the four supported payment methods', () => {
        expect(SERVICE_PAYMENT_METHODS).toEqual(['cash', 'transfer', 'sinpe', 'check']);
    });

    it('maps payment methods and pending state', () => {
        expect(paymentMethodLabel('cash', t)).toBe('Efectivo');
        expect(paymentMethodLabel('transfer', t)).toBe('Transferencia');
        expect(paymentMethodLabel('sinpe', t)).toBe('SINPE Móvil');
        expect(paymentMethodLabel('check', t)).toBe('Cheque');
        expect(paymentMethodLabel(null, t)).toBe('Pendiente');
        expect(paymentMethodLabel(undefined, t)).toBe('Pendiente');
    });

    it('maps period statuses', () => {
        expect(periodStatusLabel('draft', t)).toBe('Borrador');
        expect(periodStatusLabel('approved', t)).toBe('Aprobado');
        expect(periodStatusLabel('paid', t)).toBe('Pagado');
    });

    it('maps split areas', () => {
        expect(serviceAreaLabel('salon', t)).toBe('Salón');
        expect(serviceAreaLabel('cocina', t)).toBe('Cocina');
        expect(serviceAreaLabel('apoyo', t)).toBe('Apoyo');
        expect(serviceAreaLabel('otro', t)).toBe('Otro');
    });
});
