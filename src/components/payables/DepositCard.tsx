import React from 'react';
import { Button } from 'antd';
import { DownOutlined, FilePdfOutlined, PaperClipOutlined, UpOutlined, WhatsAppOutlined } from '@ant-design/icons';
import { TONE } from '../comisiones/tones';
import { METHOD_TONE } from './historyTones';
import LongNumber from './LongNumber';
import MoreMenu from './MoreMenu';
import { useLanguage } from '../../contexts/LanguageContext';
import type { CoveredBill, Deposit } from '../../domain/cxp/history';
import type { Currency } from '../../types';
import type { TranslationKey } from '../../i18n/translations';
import { formatDateLabel } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { round2 } from '../../utils/currency';

const pill = (tone: { color: string; background: string }): React.CSSProperties => ({
    ...tone, display: 'inline-block', borderRadius: 999, padding: '2px 10px', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap',
});

interface DepositCardProps {
    deposit: Deposit;
    vendorName: string;
    open: boolean;
    narrow: boolean;
    /** Hay campo para los botones al lado y no debajo. */
    wide: boolean;
    canManage: boolean;
    /** null: no se pudieron revisar. */
    receipts: number | null;
    notifying: boolean;
    notifyDisabled: boolean;
    money: (value: number, currency: Currency) => string;
    onToggle: () => void;
    onReceipts: () => void;
    onNotify: () => void;
    onFile: () => void;
    onVoid: () => void;
}

const CoveredRow: React.FC<{ item: CoveredBill; currency: Currency; money: DepositCardProps['money'] }> = ({ item, currency, money }) => {
    const { t, language } = useLanguage();
    const { bill } = item;
    const state = !bill ? null
        : bill.state === 'anulada' ? { tone: TONE.muted, text: t('payables.state.anulada') }
            : bill.balance <= 0 ? { tone: TONE.paid, text: t('payables.state.pagada') }
                : { tone: bill.state === 'vencida' ? TONE.late : TONE.warn, text: formatTranslation(t('payables.history.left'), { amount: money(bill.balance, bill.currency) }) };
    const percent = bill && bill.total > 0 ? Math.min(100, Math.max(0, ((bill.total - bill.balance) / bill.total) * 100)) : 0;
    return (
        <li style={{ padding: '10px 0', borderTop: '1px solid #E3E7ED' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'center' }}>
                <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>{bill ? <LongNumber value={bill.invoice_number} /> : t('payables.history.billMissing')}</div>
                    {bill && (
                        <div style={{ fontSize: 13, color: '#5B6472' }}>
                            {formatDateLabel(bill.issue_date, language)} · {formatTranslation(t('payables.history.billTotal'), { amount: money(bill.total, bill.currency) })}
                        </div>
                    )}
                </div>
                <div style={{ fontSize: 15, fontVariantNumeric: 'tabular-nums' }}>
                    {t('payables.history.applied')} <strong>{money(item.amount, bill?.currency ?? currency)}</strong>
                </div>
                {state && <span style={pill(state.tone)}>{state.text}</span>}
            </div>
            {bill && bill.state !== 'anulada' && (
                <div aria-hidden style={{ height: 6, borderRadius: 3, background: '#E3E7ED', overflow: 'hidden', marginTop: 8 }}>
                    <div style={{ height: '100%', width: `${percent}%`, background: bill.balance <= 0 ? TONE.paid.color : TONE.money.color }} />
                </div>
            )}
        </li>
    );
};

/** Un depósito. Al tocarlo se ven las facturas que cubrió y lo que falta hoy de cada una. */
const DepositCard: React.FC<DepositCardProps> = ({
    deposit, vendorName, open, narrow, wide, canManage, receipts, notifying, notifyDisabled, money, onToggle, onReceipts, onNotify, onFile, onVoid,
}) => {
    const { t } = useLanguage();
    const tone = deposit.voided ? TONE.muted : METHOD_TONE[deposit.method];
    const unapplied = round2(deposit.amount - deposit.bills.reduce((total, item) => total + item.amount, 0));
    const notes = deposit.parts.length === 1 ? deposit.parts[0].notes : '';
    const recordedBy = [...new Set(deposit.parts.map(part => part.created_by_name).filter(Boolean))].join(', ');
    const reasons = [...new Set(deposit.parts.map(part => part.void_reason).filter(Boolean))].join(' · ');
    const canSeeReceipts = (receipts ?? 0) > 0 || receipts === null || (canManage && !deposit.voided);

    const actions = (canSeeReceipts || !deposit.voided) && (
        <div style={{ display: 'flex', flexWrap: wide ? 'nowrap' : 'wrap', gap: 8, alignItems: 'center', padding: wide ? '0 12px 0 0' : narrow ? '0 12px 10px' : '0 16px 12px' }}>
            {canSeeReceipts && (
                <Button icon={<PaperClipOutlined />} style={{ minHeight: 44 }} onClick={onReceipts}>
                    {receipts === null
                        ? t('payables.receipt.title')
                        : receipts > 0
                            ? formatTranslation(t(narrow ? 'payables.receipt.view' : 'payables.history.receiptView'), { count: receipts })
                            : t(narrow ? 'payables.receipt.attachShort' : 'payables.receipt.attach')}
                </Button>
            )}
            {!deposit.voided && (
                <Button icon={<FilePdfOutlined />} style={{ minHeight: 44 }} onClick={onFile}>{t(narrow ? 'payables.file.short' : 'payables.file.title')}</Button>
            )}
            {canManage && !deposit.voided && (
                <>
                    <Button icon={<WhatsAppOutlined />} style={{ minHeight: 44 }} loading={notifying} disabled={notifyDisabled} onClick={onNotify}>
                        {t('payables.notify.action')}
                    </Button>
                    <span style={{ marginLeft: 'auto' }}><MoreMenu voidLabel={t('payables.voidPayment')} onVoid={onVoid} /></span>
                </>
            )}
        </div>
    );

    return (
        <article
            data-deposit={deposit.key}
            style={{ background: '#fff', border: '1px solid #E3E7ED', borderLeft: `6px solid ${tone.color}`, borderRadius: 12, opacity: deposit.voided ? 0.8 : 1 }}
        >
            <div style={{ display: wide ? 'flex' : 'block', alignItems: 'center' }}>
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={onToggle}
                    style={{ font: 'inherit', color: '#1F2937', textAlign: 'left', width: '100%', minHeight: 64, cursor: 'pointer', background: 'none', border: 'none', padding: wide ? '12px 16px' : narrow ? '12px 12px 8px' : '14px 16px 8px' }}
                >
                    <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '2px 12px' }}>
                        <span style={{ fontSize: 17, fontWeight: 700 }}>{vendorName}</span>
                        <span style={{ fontSize: 21, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', textDecoration: deposit.voided ? 'line-through' : 'none' }}>
                            {money(deposit.amount, deposit.currency)}
                        </span>
                    </span>
                    <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 14 }}>
                        <span style={pill(tone)}>{t(`payables.method.${deposit.method}` as TranslationKey)}</span>
                        <span>{deposit.reference ? formatTranslation(t('payables.history.ref'), { reference: deposit.reference }) : t('payables.history.noRef')}</span>
                        {deposit.voided && <span style={pill(TONE.late)}>{t('payables.state.anulada')}</span>}
                        {!deposit.voided && receipts === 0 && <span style={pill(TONE.warn)}>{t('payables.history.noReceiptTag')}</span>}
                        <span style={{ marginLeft: 'auto', color: TONE.money.color, fontWeight: 600, whiteSpace: 'nowrap' }}>
                            {formatTranslation(t(deposit.bills.length === 1 ? 'payables.history.billOne' : 'payables.history.billCount'), { count: deposit.bills.length })}
                            {' '}{open ? <UpOutlined /> : <DownOutlined />}
                        </span>
                    </span>
                </button>
                {wide && actions}
            </div>

            {open && (
                <div style={{ padding: narrow ? '4px 12px' : '4px 16px' }}>
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                        {deposit.bills.map(item => <CoveredRow key={item.billId} item={item} currency={deposit.currency} money={money} />)}
                    </ul>
                    {unapplied > 0.009 && (
                        <div style={{ ...TONE.warn, borderRadius: 8, padding: '8px 12px', fontSize: 14, fontWeight: 600, margin: '4px 0' }}>
                            {formatTranslation(t('payables.history.unapplied'), { amount: money(unapplied, deposit.currency) })}
                        </div>
                    )}
                    {(notes || recordedBy || reasons || deposit.parts.length > 1) && (
                        <div style={{ borderTop: '1px solid #E3E7ED', padding: '8px 0', fontSize: 14, color: '#5B6472' }}>
                            {reasons && <div>{t('payables.voidReason')}: {reasons}</div>}
                            {deposit.parts.length > 1 && <div>{formatTranslation(t('payables.history.parts'), { count: deposit.parts.length })}</div>}
                            {notes && <div>{notes}</div>}
                            {recordedBy && <div>{formatTranslation(t('payables.history.recordedBy'), { name: recordedBy })}</div>}
                        </div>
                    )}
                </div>
            )}
            {!wide && actions}
        </article>
    );
};

export default DepositCard;
