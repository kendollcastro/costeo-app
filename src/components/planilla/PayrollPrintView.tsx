import React from 'react';
import type { Employee, PayrollConfig, PayrollLine, PayrollPeriod } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import {
    areaLabel,
    employeeDisplayName,
    formatDateLabel,
    formatMoney,
    payTypeLabel,
} from '../../utils/personal';
import { paymentMethodLabel } from '../../utils/service';
import { payrollStatusLabel } from '../../utils/planilla';
import { formatQuincenaRange } from '../../domain/planilla/periodo';

interface Props {
    clientName: string;
    currency: 'crc' | 'usd';
    period: PayrollPeriod;
    lines: PayrollLine[];
    employeesById: Record<string, Employee>;
    config: Pick<PayrollConfig, 'ccss_employee_rate' | 'ccss_employer_rate' | 'meal_amount'>;
    employerCcssMonthly?: number;
    /** Imprime solo las boletas (para la vista de mis boletas). */
    boletasOnly?: boolean;
}

const cell: React.CSSProperties = {
    border: '1px solid #000',
    padding: '4px 6px',
    fontSize: 10,
};
const numCell: React.CSSProperties = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' };

const PayrollPrintView: React.FC<Props> = ({
    clientName,
    currency,
    period,
    lines,
    employeesById,
    config,
    employerCcssMonthly,
    boletasOnly = false,
}) => {
    const { t, language } = useLanguage();
    const locale = language === 'en' ? 'en-US' : 'es-CR';
    const periodLabel = formatQuincenaRange({ start: period.start_date, end: period.end_date }, locale);
    const money = (value: number) => formatMoney(value, currency, language);

    const totals = lines.reduce(
        (acc, line) => ({
            gross: acc.gross + line.gross,
            ccss: acc.ccss + line.ccss,
            meal: acc.meal + line.meal,
            accounts: acc.accounts + line.personal_accounts,
            advances: acc.advances + line.advances,
            otherDeductions: acc.otherDeductions + line.other_deductions,
            net: acc.net + line.net,
        }),
        { gross: 0, ccss: 0, meal: 0, accounts: 0, advances: 0, otherDeductions: 0, net: 0 }
    );

    const chunks: PayrollLine[][] = [];
    for (let i = 0; i < lines.length; i += 2) {
        chunks.push(lines.slice(i, i + 2));
    }

    return (
        <div
            className="print-only"
            style={{
                fontFamily: 'Arial, sans-serif',
                color: '#000',
                padding: 20,
                maxWidth: '200mm',
                margin: '0 auto',
            }}
        >
            {/* Page 1: summary */}
            {!boletasOnly && (
            <>
            <div
                data-testid="payroll-print-summary"
                style={{ pageBreakAfter: 'always', breakAfter: 'page' }}
            >
                <div style={{ textAlign: 'center', marginBottom: 14 }}>
                    <div style={{ fontSize: 20, fontWeight: 700 }}>{clientName}</div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>
                        {t('payroll.print.summaryTitle')}
                    </div>
                    <div style={{ fontSize: 12, marginTop: 4 }}>
                        {periodLabel} · {t('payroll.boleta.payDate')}:{' '}
                        {formatDateLabel(period.pay_date, language)} ·{' '}
                        {payrollStatusLabel(period.status, t)}
                    </div>
                </div>

                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                        <tr>
                            <th style={cell}>{t('payroll.col.employee')}</th>
                            <th style={cell}>{t('payroll.col.days')}</th>
                            <th style={cell}>{t('payroll.col.regularPay')}</th>
                            <th style={cell}>{t('payroll.col.holidayPay')}</th>
                            <th style={cell}>{t('payroll.col.overtimePay')}</th>
                            <th style={cell}>{t('payroll.col.otherIncome')}</th>
                            <th style={cell}>{t('payroll.col.gross')}</th>
                            <th style={cell}>{t('payroll.col.ccss')}</th>
                            <th style={cell}>{t('payroll.col.meal')}</th>
                            <th style={cell}>{t('payroll.col.accounts')}</th>
                            <th style={cell}>{t('payroll.col.advances')}</th>
                            <th style={cell}>{t('payroll.col.otherDeductions')}</th>
                            <th style={cell}>{t('payroll.col.net')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {lines.map(line => {
                            const employee = employeesById[line.employee_id];
                            const name = line.employee_name
                                || (employee ? employeeDisplayName(employee) : line.employee_id);
                            const otherIncome = Math.max(
                                0,
                                line.gross - line.regular_pay - line.holiday_pay - line.overtime_pay
                            );
                            const daysLabel = line.days_worked !== 15 || line.unpaid_days > 0
                                ? `${line.days_worked - line.unpaid_days}${line.unpaid_days > 0 ? ` (-${line.unpaid_days})` : ''}`
                                : '15';
                            return (
                                <tr key={line.id}>
                                    <td style={cell}>{name}</td>
                                    <td style={numCell}>{daysLabel}</td>
                                    <td style={numCell}>{money(line.regular_pay)}</td>
                                    <td style={numCell}>{money(line.holiday_pay)}</td>
                                    <td style={numCell}>{money(line.overtime_pay)}</td>
                                    <td style={numCell}>{money(otherIncome)}</td>
                                    <td style={numCell}>{money(line.gross)}</td>
                                    <td style={numCell}>{money(line.ccss)}</td>
                                    <td style={numCell}>{money(line.meal)}</td>
                                    <td style={numCell}>{money(line.personal_accounts)}</td>
                                    <td style={numCell}>{money(line.advances)}</td>
                                    <td style={numCell}>{money(line.other_deductions)}</td>
                                    <td style={{ ...numCell, fontWeight: 700 }}>{money(line.net)}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                    <tfoot>
                        <tr>
                            <td style={{ ...cell, fontWeight: 700 }} colSpan={6}>
                                {t('payroll.print.total')} · {lines.length} {t('payroll.total.employees')}
                            </td>
                            <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.gross)}</td>
                            <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.ccss)}</td>
                            <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.meal)}</td>
                            <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.accounts)}</td>
                            <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.advances)}</td>
                            <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.otherDeductions)}</td>
                            <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.net)}</td>
                        </tr>
                    </tfoot>
                </table>

                <div style={{ marginTop: 16, fontSize: 11 }}>
                    <div>
                        {t('payroll.total.employerCcss')}:{' '}
                        <strong>{money(employerCcssMonthly ?? 0)}</strong>{' '}
                        ({t('payroll.config.employerRate')}{' '}
                        {(config.ccss_employer_rate * 100).toFixed(2)}%)
                    </div>
                    <div style={{ marginTop: 4 }}>
                        {t('payroll.config.employeeRate')}: {(config.ccss_employee_rate * 100).toFixed(2)}%
                        {' · '}
                        {t('payroll.config.meal')}: {money(config.meal_amount)}
                    </div>
                </div>

                <div style={{ display: 'flex', gap: 40, marginTop: 90 }}>
                    <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 6, fontSize: 11 }}>
                        {t('payroll.boleta.signatureEmployer')}
                    </div>
                    <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 6, fontSize: 11 }}>
                        {t('payroll.boleta.signatureEmployee')}
                    </div>
                </div>
            </div>

            {/* Page 2: payment control */}
            <div
                data-testid="payroll-print-payment"
                style={{ pageBreakAfter: 'always', breakAfter: 'page' }}
            >
                <div style={{ textAlign: 'center', marginBottom: 14 }}>
                    <div style={{ fontSize: 20, fontWeight: 700 }}>{clientName}</div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>
                        {t('payroll.print.paymentTitle')}
                    </div>
                    <div style={{ fontSize: 12, marginTop: 4 }}>
                        {periodLabel} · {t('payroll.print.paymentSubtitle')}
                    </div>
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                        <tr>
                            <th style={cell}>{t('payroll.col.employee')}</th>
                            <th style={cell}>{t('payroll.col.type')}</th>
                            <th style={cell}>{t('payroll.col.net')}</th>
                            <th style={cell}>{t('payroll.col.pay')}</th>
                            <th style={cell}>{t('payroll.paidAt')}</th>
                            <th style={cell}>{t('payroll.col.signature')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {lines.map(line => {
                            const employee = employeesById[line.employee_id];
                            const name = line.employee_name
                                || (employee ? employeeDisplayName(employee) : line.employee_id);
                            return (
                                <tr key={line.id}>
                                    <td style={cell}>{name}</td>
                                    <td style={cell}>
                                        {employee ? payTypeLabel(employee.pay_type, t) : '—'}
                                    </td>
                                    <td style={{ ...numCell, fontWeight: 700 }}>{money(line.net)}</td>
                                    <td style={cell}>{paymentMethodLabel(line.payment_method, t)}</td>
                                    <td style={cell}>
                                        {line.paid_at ? formatDateLabel(line.paid_at, language) : '—'}
                                    </td>
                                    <td style={{ ...cell, height: 30, width: '28%' }}>
                                        {line.signed ? t('payroll.boleta.signed') : ''}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                    <tfoot>
                        <tr>
                            <td style={{ ...cell, fontWeight: 700 }} colSpan={2}>
                                {t('payroll.print.total')}
                            </td>
                            <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.net)}</td>
                            <td style={cell} colSpan={3} />
                        </tr>
                    </tfoot>
                </table>
            </div>
            </>
            )}

            {/* Boleta pages: 2 per letter page */}
            {chunks.map((chunk, chunkIndex) => (
                <div
                    key={chunkIndex}
                    style={{
                        pageBreakAfter: chunkIndex === chunks.length - 1 ? 'auto' : 'always',
                        breakAfter: chunkIndex === chunks.length - 1 ? 'auto' : 'page',
                    }}
                >
                    {chunk.map(line => {
                        const employee = employeesById[line.employee_id];
                        const name = line.employee_name
                            || (employee ? employeeDisplayName(employee) : line.employee_id);
                        const otherIncome = Math.max(
                            0,
                            line.gross - line.regular_pay - line.holiday_pay - line.overtime_pay
                        );
                        return (
                            <div
                                key={line.id}
                                data-testid="payroll-print-boleta"
                                style={{
                                    border: '1px solid #000',
                                    padding: '10px 12px',
                                    marginBottom: 10,
                                    pageBreakInside: 'avoid',
                                    breakInside: 'avoid',
                                    fontSize: 10,
                                }}
                            >
                                <div style={{ textAlign: 'center', marginBottom: 6 }}>
                                    <div style={{ fontSize: 15, fontWeight: 700 }}>{clientName}</div>
                                    <div style={{ fontSize: 12, fontWeight: 600 }}>
                                        {t('payroll.boleta.title')}
                                    </div>
                                    <div style={{ fontSize: 10 }}>
                                        {periodLabel} · {t('payroll.boleta.payDate')}:{' '}
                                        {formatDateLabel(period.pay_date, language)} ·{' '}
                                        {t('payroll.boleta.status')}: {payrollStatusLabel(period.status, t)}
                                    </div>
                                </div>
                                <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 4 }}>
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
                                            <td style={{ ...cell, fontWeight: 600 }}>
                                                {t('payroll.boleta.area')}
                                            </td>
                                            <td style={cell}>{areaLabel(employee?.area, t)}</td>
                                            <td style={{ ...cell, fontWeight: 600 }}>
                                                {t('payroll.boleta.days')}
                                            </td>
                                            <td style={cell}>
                                                {line.days_worked - line.unpaid_days}
                                                {employee?.pay_type === 'hourly'
                                                    ? ` · ${t('payroll.boleta.hours')}: ${line.regular_hours}${line.overtime_hours > 0 ? ` + ${line.overtime_hours}` : ''}`
                                                    : ''}
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                                <div style={{ display: 'flex', gap: 8 }}>
                                    <table style={{ width: '58%', borderCollapse: 'collapse' }}>
                                        <tbody>
                                            <tr>
                                                <td style={cell}>{t('payroll.boleta.regularPay')}</td>
                                                <td style={numCell}>{money(line.regular_pay)}</td>
                                            </tr>
                                            {line.holiday_pay > 0 && (
                                                <tr>
                                                    <td style={cell}>{t('payroll.boleta.holidayPay')}</td>
                                                    <td style={numCell}>{money(line.holiday_pay)}</td>
                                                </tr>
                                            )}
                                            {line.overtime_pay > 0 && (
                                                <tr>
                                                    <td style={cell}>{t('payroll.boleta.overtimePay')}</td>
                                                    <td style={numCell}>{money(line.overtime_pay)}</td>
                                                </tr>
                                            )}
                                            {otherIncome > 0 && (
                                                <tr>
                                                    <td style={cell}>{t('payroll.boleta.otherIncome')}</td>
                                                    <td style={numCell}>{money(otherIncome)}</td>
                                                </tr>
                                            )}
                                            <tr>
                                                <td style={{ ...cell, fontWeight: 700 }}>
                                                    {t('payroll.boleta.gross')}
                                                </td>
                                                <td style={{ ...numCell, fontWeight: 700 }}>
                                                    {money(line.gross)}
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                    <table style={{ width: '42%', borderCollapse: 'collapse' }}>
                                        <tbody>
                                            <tr>
                                                <td style={cell}>{t('payroll.boleta.ccss')}</td>
                                                <td style={numCell}>{money(line.ccss)}</td>
                                            </tr>
                                            <tr>
                                                <td style={cell}>{t('payroll.boleta.meal')}</td>
                                                <td style={numCell}>{money(line.meal)}</td>
                                            </tr>
                                            <tr>
                                                <td style={cell}>{t('payroll.boleta.accounts')}</td>
                                                <td style={numCell}>{money(line.personal_accounts)}</td>
                                            </tr>
                                            <tr>
                                                <td style={cell}>{t('payroll.boleta.advances')}</td>
                                                <td style={numCell}>{money(line.advances)}</td>
                                            </tr>
                                            <tr>
                                                <td style={cell}>{t('payroll.boleta.otherDeductions')}</td>
                                                <td style={numCell}>{money(line.other_deductions)}</td>
                                            </tr>
                                            <tr>
                                                <td style={{ ...cell, fontWeight: 700 }}>
                                                    {t('payroll.boleta.totalDeductions')}
                                                </td>
                                                <td style={{ ...numCell, fontWeight: 700 }}>
                                                    {money(
                                                        line.ccss + line.meal + line.personal_accounts
                                                        + line.advances + line.other_deductions
                                                    )}
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                                <div
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        marginTop: 6,
                                        padding: '4px 8px',
                                        border: '1px solid #000',
                                        fontSize: 12,
                                        fontWeight: 700,
                                    }}
                                >
                                    <span>
                                        {t('payroll.boleta.net')} ·{' '}
                                        {t('payroll.boleta.method')}: {paymentMethodLabel(line.payment_method, t)}
                                    </span>
                                    <span>{money(line.net)}</span>
                                </div>
                                <div style={{ display: 'flex', gap: 30, marginTop: 28 }}>
                                    <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 4, fontSize: 9 }}>
                                        {t('payroll.boleta.signatureEmployee')}
                                        <div style={{ fontWeight: 600 }}>{name}</div>
                                    </div>
                                    <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 4, fontSize: 9 }}>
                                        {t('payroll.boleta.signatureEmployer')}
                                        <div style={{ fontWeight: 600 }}>{clientName}</div>
                                    </div>
                                </div>
                                <div style={{ fontSize: 8, color: '#333', marginTop: 4 }}>
                                    {t('payroll.boleta.footer')} ·{' '}
                                    {line.signed ? t('payroll.boleta.signed') : t('payroll.boleta.unsigned')}
                                </div>
                            </div>
                        );
                    })}
                </div>
            ))}
        </div>
    );
};

export default PayrollPrintView;
