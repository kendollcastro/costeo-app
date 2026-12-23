import React from 'react';
import type { ServicePaymentMethod, ServicePeriodStatus } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatDateLabel, formatMoney, areaLabel } from '../../utils/personal';
import { paymentMethodLabel, periodStatusLabel } from '../../utils/service';
import {
    formatServicePeriodRange,
    paymentDayForPeriod,
} from '../../domain/servicio/period';

export interface BoletaItem {
    employee_id: string;
    employeeName: string;
    area?: string | null;
    amount: number;
    method?: ServicePaymentMethod | null;
    paidAt?: string | null;
    signed: boolean;
}

interface Props {
    clientName: string;
    currency: 'crc' | 'usd';
    periodStart: string;
    periodStatus: ServicePeriodStatus;
    paidAt?: string | null;
    boletas: BoletaItem[];
}

const formatPaidDate = (isoDateTime: string, locale: string): string => {
    const date = new Date(isoDateTime);
    if (Number.isNaN(date.getTime())) return isoDateTime;
    return new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    }).format(date);
};

const ServiceBoletasPrintView: React.FC<Props> = ({
    clientName,
    currency,
    periodStart,
    periodStatus,
    paidAt,
    boletas,
}) => {
    const { t, language } = useLanguage();
    const locale = language === 'en' ? 'en-US' : 'es-CR';
    const periodRange = formatServicePeriodRange(periodStart, locale);
    const scheduledPaymentDay = paymentDayForPeriod(periodStart);
    const paymentDate = paidAt
        ? formatPaidDate(paidAt, locale)
        : formatDateLabel(scheduledPaymentDay, language);

    return (
        <div
            className="print-only"
            style={{
                fontFamily: 'Arial, sans-serif',
                color: '#000',
                padding: 20,
                maxWidth: '190mm',
                margin: '0 auto',
            }}
        >
            {boletas.map((boleta, index) => {
                const cellStyle: React.CSSProperties = {
                    border: '1px solid #000',
                    padding: '7px 10px',
                    fontSize: 12,
                };
                const isLast = index === boletas.length - 1;
                return (
                    <div
                        key={boleta.employee_id}
                        data-testid="service-boleta"
                        style={{
                            pageBreakAfter: isLast ? 'auto' : 'always',
                            breakAfter: isLast ? 'auto' : 'page',
                            paddingBottom: isLast ? 0 : 24,
                        }}
                    >
                        <div style={{ textAlign: 'center', marginBottom: 16 }}>
                            <div style={{ fontSize: 20, fontWeight: 700 }}>{clientName}</div>
                            <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>
                                {t('service.boleta.title')}
                            </div>
                            <div style={{ fontSize: 12, marginTop: 4 }}>{periodRange}</div>
                        </div>

                        <table
                            style={{
                                width: '100%',
                                borderCollapse: 'collapse',
                                marginBottom: 20,
                            }}
                        >
                            <tbody>
                                <tr>
                                    <td style={{ ...cellStyle, width: '36%', fontWeight: 600 }}>
                                        {t('service.boleta.employee')}
                                    </td>
                                    <td style={cellStyle}>{boleta.employeeName}</td>
                                </tr>
                                <tr>
                                    <td style={{ ...cellStyle, fontWeight: 600 }}>
                                        {t('service.boleta.area')}
                                    </td>
                                    <td style={cellStyle}>{areaLabel(boleta.area, t)}</td>
                                </tr>
                                <tr>
                                    <td style={{ ...cellStyle, fontWeight: 600 }}>
                                        {t('service.boleta.period')}
                                    </td>
                                    <td style={cellStyle}>{periodRange}</td>
                                </tr>
                                <tr>
                                    <td style={{ ...cellStyle, fontWeight: 600 }}>
                                        {t('service.boleta.paymentDate')}
                                    </td>
                                    <td style={cellStyle}>{paymentDate}</td>
                                </tr>
                                <tr>
                                    <td style={{ ...cellStyle, fontWeight: 600 }}>
                                        {t('service.boleta.amount')}
                                    </td>
                                    <td style={{ ...cellStyle, fontSize: 15, fontWeight: 700 }}>
                                        {formatMoney(boleta.amount, currency, language)}
                                    </td>
                                </tr>
                                <tr>
                                    <td style={{ ...cellStyle, fontWeight: 600 }}>
                                        {t('service.boleta.method')}
                                    </td>
                                    <td style={cellStyle}>
                                        {paymentMethodLabel(boleta.method, t)}
                                    </td>
                                </tr>
                                <tr>
                                    <td style={{ ...cellStyle, fontWeight: 600 }}>
                                        {t('service.boleta.status')}
                                    </td>
                                    <td style={cellStyle}>
                                        {periodStatusLabel(periodStatus, t)} ·{' '}
                                        {boleta.signed
                                            ? t('service.boleta.signed')
                                            : t('service.boleta.unsigned')}
                                    </td>
                                </tr>
                            </tbody>
                        </table>

                        <div style={{ display: 'flex', gap: 36, marginTop: 64 }}>
                            <div style={{ flex: 1, textAlign: 'center' }}>
                                <div
                                    style={{
                                        borderTop: '1px solid #000',
                                        paddingTop: 6,
                                        fontSize: 11,
                                    }}
                                >
                                    {t('service.boleta.signatureEmployee')}
                                </div>
                                <div style={{ fontSize: 12, fontWeight: 600, marginTop: 2 }}>
                                    {boleta.employeeName}
                                </div>
                            </div>
                            <div style={{ flex: 1, textAlign: 'center' }}>
                                <div
                                    style={{
                                        borderTop: '1px solid #000',
                                        paddingTop: 6,
                                        fontSize: 11,
                                    }}
                                >
                                    {t('service.boleta.signatureEmployer')}
                                </div>
                                <div style={{ fontSize: 12, fontWeight: 600, marginTop: 2 }}>
                                    {clientName}
                                </div>
                            </div>
                        </div>

                        <div style={{ fontSize: 10, color: '#333', marginTop: 20 }}>
                            {t('service.boleta.footer')}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

export default ServiceBoletasPrintView;
