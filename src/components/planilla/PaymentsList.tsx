import React, { useCallback } from 'react';
import { Button, Typography } from 'antd';
import { CheckCircleOutlined, PaperClipOutlined } from '@ant-design/icons';
import PdfFileButton from '../common/PdfFileButton';
import { TONE, cardStyle } from '../comisiones/tones';
import { useLanguage } from '../../contexts/LanguageContext';
import { buildPayrollFile } from '../../services/payroll';
import type { PayrollLine } from '../../types';
import { round2 } from '../../utils/currency';
import { formatDateLabel, formatMoney } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { paymentMethodLabel } from '../../utils/service';

const { Text, Title } = Typography;

interface Props {
    clientId: string;
    periodId: string;
    prefix: string;
    fileName: string;
    lines: PayrollLine[];
    currency: 'crc' | 'usd';
    canPay: boolean;
    /** Ve comprobantes y arma el PDF: solo quien maneja planilla. */
    canManage: boolean;
    receiptCounts: Record<string, number>;
    nameOf: (line: PayrollLine) => string;
    onPay: (line: PayrollLine) => void;
    onReceipts: (line: PayrollLine) => void;
}

/** Boleta y comprobantes de una sola persona. */
const LineFile: React.FC<{ clientId: string; periodId: string; lineId: string; prefix: string; name: string; label: string }> = ({ clientId, periodId, lineId, ...rest }) => {
    const build = useCallback(() => buildPayrollFile(clientId, periodId, [lineId]), [clientId, periodId, lineId]);
    return <PdfFileButton build={build} {...rest} />;
};

/** Planilla aprobada: a quién falta pagarle, y de lo pagado su comprobante y su PDF. */
const PaymentsList: React.FC<Props> = ({ clientId, periodId, prefix, fileName, lines, currency, canPay, canManage, receiptCounts, nameOf, onPay, onReceipts }) => {
    const { t, language } = useLanguage();
    const money = (value: number): string => formatMoney(value, currency, language);
    const pending = lines.filter(line => !line.paid_at);
    const left = round2(pending.reduce((sum, line) => sum + line.net, 0));
    const tone = pending.length > 0 ? TONE.warn : TONE.paid;
    const buildAll = useCallback(() => buildPayrollFile(clientId, periodId), [clientId, periodId]);
    // Con un pago o comprobante nuevo, el PDF que ya se armó queda viejo.
    const versionOf = (line: PayrollLine): string => `${line.paid_at ?? ''}${line.signed}${receiptCounts[line.id] ?? 0}`;

    return (
        <section style={cardStyle(tone.color)} data-testid="payroll-payments">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                    <Title level={4} style={{ margin: 0, color: tone.color }}>
                        {pending.length > 0 ? formatTranslation(t('payroll.payments.left'), { amount: money(left) }) : t('payroll.payments.done')}
                    </Title>
                    <Text type="secondary">{formatTranslation(t('payroll.payments.count'), { paid: lines.length - pending.length, total: lines.length })}</Text>
                </div>
                {canManage && <PdfFileButton key={lines.map(versionOf).join('|')} build={buildAll} prefix={prefix} name={fileName} label={t('payroll.file')} />}
            </div>
            {lines.map(line => {
                const count = receiptCounts[line.id] ?? 0;
                const byBank = Boolean(line.paid_at) && line.payment_method !== 'cash';
                return (
                    <div key={line.id} data-testid="payroll-payment" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', borderTop: '1px solid #E3E7ED', marginTop: 12, paddingTop: 12 }}>
                        <div style={{ flex: 1, minWidth: 190 }}>
                            <Text strong style={{ fontSize: 16 }}>{nameOf(line)}</Text>
                            <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{money(line.net)}</div>
                            {line.paid_at && (
                                <div style={{ color: TONE.paid.color }}>
                                    <CheckCircleOutlined /> {paymentMethodLabel(line.payment_method, t)}
                                    {line.cash_amount ? ` ${money(round2(line.net - line.cash_amount))} + ${paymentMethodLabel('cash', t)} ${money(line.cash_amount)}` : ''}
                                    {` · ${formatDateLabel(line.paid_at, language)}`}
                                </div>
                            )}
                            {canManage && byBank && count === 0 && <div style={{ color: TONE.warn.color }}>{t('payroll.payments.noReceipt')}</div>}
                        </div>
                        {!line.paid_at && canPay && (
                            <Button type="primary" size="large" style={{ minWidth: 110 }} onClick={() => onPay(line)} aria-label={`${t('payroll.pay')} ${nameOf(line)}`}>{t('payroll.pay')}</Button>
                        )}
                        {line.paid_at && canManage && (
                            <>
                                <Button icon={<PaperClipOutlined />} style={{ minHeight: 48 }} onClick={() => onReceipts(line)} aria-label={`${t('payroll.receipts')} ${nameOf(line)}`}>
                                    {t('payroll.receipts')}{count > 0 ? ` (${count})` : ''}
                                </Button>
                                <LineFile key={versionOf(line)} clientId={clientId} periodId={periodId} lineId={line.id} prefix={prefix} name={`Boleta ${nameOf(line)}`} label={t('payroll.fileOne')} />
                            </>
                        )}
                    </div>
                );
            })}
        </section>
    );
};

export default PaymentsList;
