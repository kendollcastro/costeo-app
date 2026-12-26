import { describe, it, expect } from 'vitest';
import {
    canUsePaymentForm,
    failPaymentInfo,
    idlePaymentInfo,
    isPaymentInfoError,
    isPaymentInfoLoading,
    paymentInfoFor,
    receivePaymentInfo,
    shouldApplyPaymentInfo,
    startPaymentInfo,
    type PaymentInfoState,
} from './paymentInfo';

interface Info { bank: string }

describe('payment info state', () => {
    it('clears the previous vendor and shows loading when switching vendors (slow load)', () => {
        // Cargó el proveedor A.
        let state: PaymentInfoState<Info> = receivePaymentInfo<Info>('A', { bank: 'Banco A' });
        expect(paymentInfoFor(state, 'A')).toEqual({ bank: 'Banco A' });

        // Se cambia al proveedor B: se borra A de inmediato y queda cargando.
        state = startPaymentInfo<Info>('B');
        expect(isPaymentInfoLoading(state, 'B')).toBe(true);
        expect(paymentInfoFor(state, 'B')).toBeNull();
        expect(paymentInfoFor(state, 'A')).toBeNull();

        // La respuesta de A llega tarde y se guarda con SU vendor_id, pero no
        // se muestra para B (ni permite usar el formulario).
        const late = receivePaymentInfo<Info>('A', { bank: 'Banco A' });
        expect(paymentInfoFor(late, 'B')).toBeNull();
        expect(canUsePaymentForm(late, 'B')).toBe(false);
    });

    it('marks an error and never shows data when the load fails', () => {
        const state = failPaymentInfo<Info>('A');
        expect(isPaymentInfoError(state, 'A')).toBe(true);
        expect(paymentInfoFor(state, 'A')).toBeNull();
        expect(canUsePaymentForm(state, 'A')).toBe(false);
    });

    it('ignores a late response from a previous vendor (no state or method change)', () => {
        // El usuario está en el proveedor B.
        const current = 'B';
        // Llega tarde la carga del proveedor A: se ignora por completo.
        expect(shouldApplyPaymentInfo('A', current)).toBe(false);
        expect(shouldApplyPaymentInfo('B', current)).toBe(true);
    });

    it('does not allow saving the payment form while loading or after failing', () => {
        const loading = startPaymentInfo<Info>('A');
        expect(canUsePaymentForm(loading, 'A')).toBe(false);
        expect(canUsePaymentForm(failPaymentInfo<Info>('A'), 'A')).toBe(false);
        expect(canUsePaymentForm(receivePaymentInfo<Info>('A', null), 'A')).toBe(true);
        expect(canUsePaymentForm(receivePaymentInfo<Info>('A', { bank: 'x' }), 'A')).toBe(true);
        // El proveedor elegido no coincide con el cargado.
        expect(canUsePaymentForm(receivePaymentInfo<Info>('A', { bank: 'x' }), 'B')).toBe(false);
        expect(canUsePaymentForm(idlePaymentInfo<Info>(), 'A')).toBe(false);
    });
});
