import React from 'react';
import type { AguinaldoLine, AguinaldoRunStatus, Employee } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { areaLabel, employeeDisplayName, formatDateLabel, formatMoney } from '../../utils/personal';
import { paymentMethodLabel } from '../../utils/service';
import { aguinaldoStatusLabel } from '../../utils/planilla';

interface Props {
    clientName: string;
    currency: 'crc' | 'usd';
    year: number;
    startDate: string;
    endDate: string;
    status: AguinaldoRunStatus;
    lines: AguinaldoLine[];
    employeesById: Record<string, Employee>;
    includeSummary?: boolean;
}

const cell: React.CSSProperties = { border: '1px solid #000', padding: '4px 6px', fontSize: 10 };
const numCell: React.CSSProperties = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' };

const AguinaldoPrintView: React.FC<Props> = ({
    clientName,
    currency,
    year,
    startDate,
    endDate,
    status,
    lines,
    employeesById,
    includeSummary = true,
}) => {
    const { t, language } = useLanguage();
    const money = (value: number) => formatMoney(value, currency, language);
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    const totalGross = lines.reduce((sum, line) => sum + line.gross_total, 0);

    const chunks: AguinaldoLine[][] = [];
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
            {includeSummary && (
                <div
                    data-testid="aguinaldo-print-summary"
                    style={{ pageBreakAfter: 'always', breakAfter: 'page' }}
                >
                    <div style={{ textAlign: 'center', marginBottom: 14 }}>
                        <div style={{ fontSize: 20, fontWeight: 700 }}>{clientName}</div>
                        <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>
                            {t('aguinaldo.print.title')} {year}
                        </div>
                        <div style={{ fontSize: 12, marginTop: 4 }}>
                            {t('aguinaldo.window')}: {formatDateLabel(startDate, language)} –{' '}
                            {formatDateLabel(endDate, language)} · {aguinaldoStatusLabel(status, t)}
                        </div>
                    </div>

                    <div
                        style={{
                            border: '1px solid #000',
                            padding: '8px 10px',
                            fontSize: 10,
                            marginBottom: 12,
                        }}
                    >
                        <div style={{ fontWeight: 700, marginBottom: 4 }}>
                            {t('aguinaldo.print.explanationTitle')}
                        </div>
                        <div>{t('aguinaldo.print.explanation')}</div>
                    </div>

                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <thead>
                            <tr>
                                <th style={cell}>{t('aguinaldo.col.employee')}</th>
                                <th style={cell}>{t('aguinaldo.col.gross')}</th>
                                <th style={cell}>{t('aguinaldo.col.amount')}</th>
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
                                        <td style={numCell}>{money(line.gross_total)}</td>
                                        <td style={{ ...numCell, fontWeight: 700 }}>{money(line.amount)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                        <tfoot>
                            <tr>
                                <td style={{ ...cell, fontWeight: 700 }}>
                                    {t('payroll.print.total')} · {lines.length} {t('aguinaldo.employeeCount')}
                                </td>
                                <td style={{ ...numCell, fontWeight: 700 }}>{money(totalGross)}</td>
                                <td style={{ ...numCell, fontWeight: 700 }}>{money(total)}</td>
                            </tr>
                        </tfoot>
                    </table>

                    <div style={{ marginTop: 18, fontSize: 12, fontWeight: 700 }}>
                        {t('aguinaldo.print.byFortnight')}
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
                        <thead>
                            <tr>
                                <th style={cell}>{t('aguinaldo.col.employee')}</th>
                                <th style={cell}>{t('aguinaldo.breakdown.period')}</th>
                                <th style={cell}>{t('aguinaldo.breakdown.gross')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {lines.flatMap(line => {
                                const employee = employeesById[line.employee_id];
                                const name = line.employee_name
                                    || (employee ? employeeDisplayName(employee) : line.employee_id);
                                const detail = line.detail.length > 0
                                    ? line.detail
                                    : [{ gross: line.gross_total, period_start: undefined, period_end: undefined }];
                                return detail.map((item, index) => (
                                    <tr key={`${line.id}-${index}`}>
                                        <td style={cell}>{index === 0 ? name : ''}</td>
                                        <td style={cell}>
                                            {item.period_label
                                                || (item.period_start && item.period_end
                                                    ? `${formatDateLabel(item.period_start, language)} – ${formatDateLabel(item.period_end, language)}`
                                                    : '—')}
                                        </td>
                                        <td style={numCell}>{money(item.gross)}</td>
                                    </tr>
                                ));
                            })}
                        </tbody>
                    </table>

                    <div style={{ display: 'flex', gap: 40, marginTop: 80 }}>
                        <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 6, fontSize: 11 }}>
                            {t('payroll.boleta.signatureEmployer')}
                        </div>
                        <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 6, fontSize: 11 }}>
                            {t('payroll.boleta.signatureEmployee')}
                        </div>
                    </div>
                </div>
            )}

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
                        return (
                            <div
                                key={line.id}
                                data-testid="aguinaldo-print-boleta"
                                style={{
                                    border: '1px solid #000',
                                    padding: '14px 16px',
                                    marginBottom: 12,
                                    minHeight: 330,
                                    pageBreakInside: 'avoid',
                                    breakInside: 'avoid',
                                    fontSize: 11,
                                }}
                            >
                                <div style={{ textAlign: 'center', marginBottom: 10 }}>
                                    <div style={{ fontSize: 17, fontWeight: 700 }}>{clientName}</div>
                                    <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>
                                        {t('aguinaldo.boleta.title')} {year}
                                    </div>
                                    <div style={{ fontSize: 10, marginTop: 2 }}>
                                        {t('aguinaldo.window')}: {formatDateLabel(startDate, language)} –{' '}
                                        {formatDateLabel(endDate, language)}
                                    </div>
                                </div>
                                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                    <tbody>
                                        <tr>
                                            <td style={{ ...cell, width: '32%', fontWeight: 600 }}>
                                                {t('payroll.boleta.employee')}
                                            </td>
                                            <td style={cell}>{name}</td>
                                        </tr>
                                        <tr>
                                            <td style={{ ...cell, fontWeight: 600 }}>{t('payroll.boleta.area')}</td>
                                            <td style={cell}>{areaLabel(employee?.area, t)}</td>
                                        </tr>
                                        <tr>
                                            <td style={{ ...cell, fontWeight: 600 }}>{t('aguinaldo.col.gross')}</td>
                                            <td style={cell}>{money(line.gross_total)}</td>
                                        </tr>
                                        <tr>
                                            <td style={{ ...cell, fontWeight: 600 }}>{t('aguinaldo.col.amount')}</td>
                                            <td style={{ ...cell, fontSize: 16, fontWeight: 700 }}>
                                                {money(line.amount)}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style={{ ...cell, fontWeight: 600 }}>{t('payroll.boleta.method')}</td>
                                            <td style={cell}>{paymentMethodLabel(line.payment_method, t)}</td>
                                        </tr>
                                    </tbody>
                                </table>

                                <div style={{ fontSize: 10, marginTop: 8, fontWeight: 600 }}>
                                    {t('aguinaldo.print.byFortnight')}
                                </div>
                                <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 4 }}>
                                    <tbody>
                                        {line.detail.length > 0 ? line.detail.map((item, index) => (
                                            <tr key={index}>
                                                <td style={cell}>
                                                    {item.period_label
                                                        || (item.period_start && item.period_end
                                                            ? `${formatDateLabel(item.period_start, language)} – ${formatDateLabel(item.period_end, language)}`
                                                            : '—')}
                                                </td>
                                                <td style={numCell}>{money(item.gross)}</td>
                                            </tr>
                                        )) : (
                                            <tr>
                                                <td style={cell}>—</td>
                                                <td style={numCell}>{money(line.gross_total)}</td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>

                                <div style={{ display: 'flex', gap: 30, marginTop: 40 }}>
                                    <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 4, fontSize: 10 }}>
                                        {t('payroll.boleta.signatureEmployee')}
                                        <div style={{ fontWeight: 600 }}>{name}</div>
                                    </div>
                                    <div style={{ flex: 1, textAlign: 'center', borderTop: '1px solid #000', paddingTop: 4, fontSize: 10 }}>
                                        {t('payroll.boleta.signatureEmployer')}
                                        <div style={{ fontWeight: 600 }}>{clientName}</div>
                                    </div>
                                </div>
                                <div style={{ fontSize: 8, color: '#333', marginTop: 6 }}>
                                    {t('aguinaldo.boleta.footer')} ·{' '}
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

export default AguinaldoPrintView;
