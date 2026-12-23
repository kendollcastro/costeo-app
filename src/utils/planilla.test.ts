import { describe, expect, it } from 'vitest';
import { translations, type TranslationKey } from '../i18n/translations';
import {
    approvalErrorMessage,
    describeApprovalError,
    personalAccountCanBeDeleted,
    settlementManualSeveranceMissing,
    settlementRequiresManualSeverance,
} from './planilla';

const tEs = (key: TranslationKey): string => translations.es[key];
const tEn = (key: TranslationKey): string => translations.en[key];

describe('errores de aprobación de la 009', () => {
    it('reconoce el error de neto que no coincide', () => {
        const error = new Error(
            'El neto de Ficticio Uno no coincide con bruto menos rebajos. Recalculá la planilla.'
        );
        expect(describeApprovalError(error)).toEqual({
            code: 'net_mismatch',
            employeeName: 'Ficticio Uno',
        });
        expect(approvalErrorMessage(error, tEs, 'payroll.approveFail')).toBe(
            'El neto de Ficticio Uno no coincide con el bruto menos los rebajos. Recalculá la planilla.'
        );
    });

    it('reconoce cuentas personales y vales ya rebajados', () => {
        const accounts = new Error(
            'Las cuentas personales de Ficticio Dos cambiaron o ya se rebajaron. Recalculá la planilla.'
        );
        expect(approvalErrorMessage(accounts, tEs, 'payroll.approveFail')).toBe(
            'Las cuentas personales de Ficticio Dos cambiaron o ya se rebajaron. Recalculá la planilla.'
        );

        const advances = new Error(
            'Los vales de Ficticio Tres cambiaron o ya se rebajaron. Recalculá la planilla.'
        );
        expect(approvalErrorMessage(advances, tEn, 'payroll.approveFail')).toBe(
            'The advances for Ficticio Tres changed or were already deducted. Recalculate the payroll.'
        );
    });

    it('usa el mensaje genérico sin mostrar texto técnico para otros errores', () => {
        const technical = new Error('relation "public.payroll_lines" does not exist');
        expect(describeApprovalError(technical)).toBeNull();
        expect(approvalErrorMessage(technical, tEs, 'payroll.approveFail')).toBe(
            'No se pudo aprobar la planilla'
        );
        expect(approvalErrorMessage(technical, tEs, 'settlements.approveFail')).toBe(
            'No se pudo aprobar la liquidación'
        );
        expect(approvalErrorMessage(null, tEn, 'payroll.approveFail')).toBe(
            'Could not approve payroll'
        );
    });
});

describe('cesantía manual en liquidaciones guardadas', () => {
    it('detecta si la liquidación requiere cesantía manual', () => {
        expect(settlementRequiresManualSeverance(null)).toBe(false);
        expect(settlementRequiresManualSeverance({ breakdown: {} })).toBe(false);
        expect(settlementRequiresManualSeverance({
            breakdown: { requiere_cesantia_manual: true },
        })).toBe(true);
        expect(settlementRequiresManualSeverance({
            breakdown: { requiere_cesantia_manual: false, cesantia_manual_ingresada: false },
        })).toBe(false);
    });

    it('bloquea la aprobación si falta el monto manual ingresado', () => {
        expect(settlementManualSeveranceMissing({
            breakdown: { requiere_cesantia_manual: true, cesantia_manual_ingresada: true },
        })).toBe(false);
        expect(settlementManualSeveranceMissing({
            breakdown: { requiere_cesantia_manual: true, cesantia_manual_ingresada: false },
        })).toBe(true);
        expect(settlementManualSeveranceMissing({
            breakdown: { requiere_cesantia_manual: true },
        })).toBe(true);
        expect(settlementManualSeveranceMissing({
            breakdown: { requiere_cesantia_manual: false },
        })).toBe(false);
    });
});

describe('cuentas personales importadas de Invu', () => {
    it('no se pueden eliminar desde la app', () => {
        expect(personalAccountCanBeDeleted({ source: 'invu' })).toBe(false);
        expect(personalAccountCanBeDeleted({ source: 'manual' })).toBe(true);
        expect(personalAccountCanBeDeleted(null)).toBe(true);
    });
});
