import React from 'react';
import type { Employee, Settlement } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { areaLabel, employeeDisplayName, formatDateLabel, formatMoney } from '../../utils/personal';
import { paymentMethodLabel } from '../../utils/service';
import { formatTranslation, settlementReasonLabel } from '../../utils/planilla';

interface Props {
    mode: 'boleta' | 'letter';
    clientName: string;
    currency: 'crc' | 'usd';
    settlement: Settlement;
    employee?: Employee | null;
    location?: string | null;
}

const cell: React.CSSProperties = { border: '1px solid #000', padding: '6px 8px', fontSize: 11 };
const numCell: React.CSSProperties = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' };

const SettlementPrintView: React.FC<Props> = ({
    mode,
    clientName,
    currency,
    settlement,
    employee,
    location,
}) => {
    const { t, language } = useLanguage();
    const money = (value: number) => formatMoney(value, currency, language);
    const name = employee ? employeeDisplayName(employee) : settlement.employee_id;
    const breakdown = (settlement.breakdown ?? {}) as Record<string, unknown>;
    const num = (key: string, fallback: number): number => {
        const value = Number(breakdown[key]);
        return Number.isFinite(value) ? value : fallback;
    };
    const regularHoursPay = num('pago_horas_regulares', 0);
    const overtimePay = num('pago_horas_extra', 0);
    const holidayPay = num('pago_feriados', 0);
    const requiresManualSeverance = breakdown.requiere_cesantia_manual === true;

    if (mode === 'letter') {
        const isMutual = settlement.reason === 'mutuo_acuerdo';
        const bodyTemplate = t(isMutual ? 'settlements.letter.mutualBody' : 'settlements.letter.body');
        const body = formatTranslation(bodyTemplate, {
            name,
            client: clientName,
            date: formatDateLabel(settlement.termination_date, language),
            position: employee?.position || '—',
        });
        return (
            <div
                className="print-only"
                data-testid="settlement-letter-print"
                style={{
                    fontFamily: 'Arial, sans-serif',
                    color: '#000',
                    padding: 40,
                    maxWidth: '180mm',
                    margin: '0 auto',
                    fontSize: 13,
                    lineHeight: 1.6,
                }}
            >
                <div style={{ textAlign: 'right', fontSize: 12 }}>
                    {location ? `${location}, ` : ''}
                    {formatDateLabel(settlement.termination_date, language)}
                </div>
                <div style={{ textAlign: 'center', margin: '28px 0 24px', fontSize: 17, fontWeight: 700 }}>
                    {t('settlements.letter.title')}
                </div>
                <div style={{ marginBottom: 16 }}>
                    {name}
                    {employee?.position ? ` · ${employee.position}` : ''}
                </div>
                <p style={{ textAlign: 'justify' }}>{body}</p>
                <p style={{ marginTop: 20 }}>
                    {t('settlements.reason')}: {settlementReasonLabel(settlement.reason, t)}
                </p>
                <div style={{ display: 'flex', gap: 50, marginTop: 90 }}>
                    <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 6, fontSize: 11 }}>
                        {clientName}
                        <div style={{ fontSize: 10 }}>{t('payroll.boleta.signatureEmployer')}</div>
                    </div>
                    <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 6, fontSize: 11 }}>
                        {name}
                        <div style={{ fontSize: 10 }}>{t('payroll.boleta.signatureEmployee')}</div>
                    </div>
                </div>
                <div style={{ fontSize: 9, color: '#333', marginTop: 24 }}>
                    {t('settlements.letter.footer')}
                </div>
            </div>
        );
    }

    const rows: Array<{ label: string; value: number }> = [
        {
            label: t('settlements.breakdown.pendingSalary'),
            value: settlement.pending_salary,
        },
    ];
    if (regularHoursPay > 0) {
        rows.push({ label: t('settlements.breakdown.regularHours'), value: regularHoursPay });
    }
    if (overtimePay > 0) {
        rows.push({ label: t('settlements.breakdown.overtime'), value: overtimePay });
    }
    if (holidayPay > 0) {
        rows.push({ label: t('settlements.breakdown.holidays'), value: holidayPay });
    }
    rows.push({
        label: `${t('settlements.breakdown.vacation')} (${settlement.vacation_days} ${language === 'en' ? 'days' : 'días'})`,
        value: settlement.vacation_amount,
    });
    rows.push({ label: t('settlements.breakdown.aguinaldo'), value: settlement.aguinaldo_amount });
    if (settlement.notice_amount > 0) {
        rows.push({
            label: `${t('settlements.breakdown.notice')} (${settlement.notice_days} ${language === 'en' ? 'days' : 'días'})`,
            value: settlement.notice_amount,
        });
    }
    if (requiresManualSeverance) {
        rows.push({
            label: t('settlements.breakdown.manualSeverance'),
            value: settlement.severance_amount,
        });
    } else if (settlement.severance_amount > 0) {
        rows.push({
            label: `${t('settlements.breakdown.severance')} (${settlement.severance_days} ${language === 'en' ? 'days' : 'días'})`,
            value: settlement.severance_amount,
        });
    }
    if (settlement.other_income > 0) {
        rows.push({ label: t('settlements.breakdown.otherIncome'), value: settlement.other_income });
    }

    const periodWindow = settlement.hire_date
        ? `${formatDateLabel(settlement.hire_date, language)} – ${formatDateLabel(settlement.termination_date, language)}`
        : formatDateLabel(settlement.termination_date, language);

    return (
        <div
            className="print-only"
            data-testid="settlement-boleta-print"
            style={{
                fontFamily: 'Arial, sans-serif',
                color: '#000',
                padding: 24,
                maxWidth: '190mm',
                margin: '0 auto',
                fontSize: 11,
            }}
        >
            <div style={{ textAlign: 'center', marginBottom: 14 }}>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{clientName}</div>
                <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>
                    {t('settlements.boleta.title')}
                </div>
                <div style={{ fontSize: 11, marginTop: 4 }}>{periodWindow}</div>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 12 }}>
                <tbody>
                    <tr>
                        <td style={{ ...cell, width: '25%', fontWeight: 600 }}>
                            {t('payroll.boleta.employee')}
                        </td>
                        <td style={{ ...cell, width: '35%' }}>{name}</td>
                        <td style={{ ...cell, width: '15%', fontWeight: 600 }}>
                            {t('payroll.boleta.position')}
                        </td>
                        <td style={cell}>{employee?.position || '—'}</td>
                    </tr>
                    <tr>
                        <td style={{ ...cell, fontWeight: 600 }}>{t('payroll.boleta.area')}</td>
                        <td style={cell}>{areaLabel(employee?.area, t)}</td>
                        <td style={{ ...cell, fontWeight: 600 }}>{t('settlements.reason')}</td>
                        <td style={cell}>{settlementReasonLabel(settlement.reason, t)}</td>
                    </tr>
                    <tr>
                        <td style={{ ...cell, fontWeight: 600 }}>{t('settlements.hireDate')}</td>
                        <td style={cell}>{formatDateLabel(settlement.hire_date || null, language)}</td>
                        <td style={{ ...cell, fontWeight: 600 }}>{t('settlements.exitDate')}</td>
                        <td style={cell}>{formatDateLabel(settlement.termination_date, language)}</td>
                    </tr>
                    <tr>
                        <td style={{ ...cell, fontWeight: 600 }}>{t('settlements.salary')}</td>
                        <td style={cell}>{money(settlement.monthly_salary)}</td>
                        <td style={{ ...cell, fontWeight: 600 }}>{t('settlements.seniority')}</td>
                        <td style={cell}>
                            {settlement.seniority_days} {language === 'en' ? 'days' : 'días'}
                        </td>
                    </tr>
                </tbody>
            </table>

            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                    {rows.map(row => (
                        <tr key={row.label}>
                            <td style={cell}>{row.label}</td>
                            <td style={numCell}>{money(row.value)}</td>
                        </tr>
                    ))}
                    <tr>
                        <td style={{ ...cell, fontWeight: 700 }}>
                            {t('settlements.breakdown.gross')}
                        </td>
                        <td style={{ ...numCell, fontWeight: 700 }}>{money(settlement.gross)}</td>
                    </tr>
                    <tr>
                        <td style={cell}>{t('settlements.breakdown.meal')}</td>
                        <td style={numCell}>−{money(settlement.meal)}</td>
                    </tr>
                    <tr>
                        <td style={cell}>{t('settlements.breakdown.otherDeductions')}</td>
                        <td style={numCell}>−{money(settlement.other_deductions)}</td>
                    </tr>
                    <tr>
                        <td style={{ ...cell, fontWeight: 700 }}>{t('settlements.breakdown.net')}</td>
                        <td style={{ ...numCell, fontWeight: 700, fontSize: 14 }}>
                            {money(settlement.net)}
                        </td>
                    </tr>
                    <tr>
                        <td style={cell}>{t('payroll.boleta.method')}</td>
                        <td style={cell}>
                            {paymentMethodLabel(settlement.payment_method, t)}
                            {settlement.paid_at
                                ? ` · ${formatDateLabel(settlement.paid_at, language)}`
                                : ''}
                        </td>
                    </tr>
                </tbody>
            </table>

            {settlement.notes && (
                <div style={{ marginTop: 10, fontSize: 10 }}>
                    {t('settlements.notes')}: {settlement.notes}
                </div>
            )}

            <div style={{ display: 'flex', gap: 36, marginTop: 64 }}>
                <div style={{ flex: 1, textAlign: 'center' }}>
                    <div style={{ borderTop: '1px solid #000', paddingTop: 6, fontSize: 11 }}>
                        {t('payroll.boleta.signatureEmployee')}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, marginTop: 2 }}>{name}</div>
                </div>
                <div style={{ flex: 1, textAlign: 'center' }}>
                    <div style={{ borderTop: '1px solid #000', paddingTop: 6, fontSize: 11 }}>
                        {t('payroll.boleta.signatureEmployer')}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, marginTop: 2 }}>{clientName}</div>
                </div>
            </div>

            <div style={{ fontSize: 9, color: '#333', marginTop: 20 }}>
                {t('settlements.boleta.footer')} ·{' '}
                {settlement.signed ? t('payroll.boleta.signed') : t('payroll.boleta.unsigned')}
            </div>
        </div>
    );
};

export default SettlementPrintView;
