import React, { useState } from 'react';
import { Alert, Button, Input, Modal, message } from 'antd';
import { WhatsAppOutlined } from '@ant-design/icons';
import PaymentNoticeModal from '../payables/PaymentNoticeModal';
import { TONE, cardStyle } from './tones';
import { useClient } from '../../contexts/ClientContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { PayableGroup } from '../../domain/comisiones/grouping';
import { formatCreditMessage } from '../../domain/comisiones/statement';
import { commissionErrorKey, consumeCommissionCredit, voidCommissionCredit, type CommissionCredits, type CreditOrder } from '../../services/commissions';
import type { CommissionPaymentData, CommissionProvider } from '../../types';
import { formatDateLabel } from '../../utils/personal';
import { round2 } from '../../utils/currency';
import { formatTranslation } from '../../utils/planilla';

interface CreditSectionProps {
    credits: CommissionCredits;
    providers: readonly CommissionProvider[];
    groups: readonly PayableGroup[];
    payments: ReadonlyMap<string, CommissionPaymentData> | null;
    money: (value: number) => string;
    day: (iso: string) => string;
    /** Las cuentas que forman el saldo, con su botón de corregir. */
    renderBills: (group: PayableGroup) => React.ReactNode;
    onChanged: () => Promise<void>;
}

/** Quienes juntan su comisión para comer: saldo, canjes y los que falta asignar. */
const CreditSection: React.FC<CreditSectionProps> = ({ credits, providers, groups, payments, money, day, renderBills, onChanged }) => {
    const { t } = useLanguage();
    const { activeClient } = useClient();
    const [openId, setOpenId] = useState('');
    const [busy, setBusy] = useState('');
    const [notice, setNotice] = useState<{ id: string; text: string } | null>(null);
    const [removing, setRemoving] = useState<{ id: string; amount: number } | null>(null);
    const [reason, setReason] = useState('');
    const nameOf = (id: string) => providers.find(item => item.id === id)?.name ?? '';

    const run = async (key: string, action: () => Promise<void>, done: string): Promise<boolean> => {
        if (busy) return false;
        setBusy(key);
        try {
            await action();
            message.success(done);
            await onChanged();
            return true;
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
            return false;
        } finally {
            setBusy('');
        }
    };
    const assign = (order: CreditOrder, providerId: string) => run(order.order_id, () => consumeCommissionCredit(providerId, order.order_id), formatTranslation(t('commissions.credit.assigned'), { name: nameOf(providerId) }));
    const remove = async () => {
        if (!removing || !reason.trim()) return;
        if (await run(removing.id, () => voidCommissionCredit(removing.id, reason.trim()), t('commissions.credit.removed'))) { setRemoving(null); setReason(''); }
    };

    if (credits.providers.length === 0 && credits.unassigned.length === 0) return null;
    return (
        <section aria-label={t('commissions.credit.title')} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, marginTop: 10 }}>
            <div>
                <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>{t('commissions.credit.title')}</h2>
                <div style={{ fontSize: 15, color: TONE.muted.color }}>{t('commissions.credit.help')}</div>
            </div>
            {credits.unassigned.map(order => (
                <div key={order.order_id} style={{ background: TONE.warn.background, borderRadius: 12, padding: 14, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>
                    <div style={{ color: TONE.warn.color }}>
                        <div style={{ fontSize: 17, fontWeight: 800 }}>{formatTranslation(t('commissions.credit.whose'), { amount: money(order.amount) })}</div>
                        <div style={{ fontSize: 15 }}>{[formatTranslation(t('commissions.order'), { number: order.order_id }), day(order.day), order.table_name, order.waiter, formatTranslation(t('commissions.credit.billTotal'), { amount: money(order.total) })].filter(Boolean).join(' · ')}</div>
                    </div>
                    {credits.providers.length === 0
                        ? <div style={{ fontSize: 15 }}>{t('commissions.credit.nobody')}</div>
                        : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{credits.providers.map(item => <Button key={item.id} type={credits.providers.length === 1 ? 'primary' : 'default'} loading={busy === order.order_id} disabled={busy !== ''} style={{ minHeight: 48 }} onClick={() => void assign(order, item.id)}>{formatTranslation(t('commissions.credit.isFrom'), { name: nameOf(item.id) })}</Button>)}</div>}
                </div>
            ))}
            {credits.providers.map(item => {
                const group = groups.find(row => row.providerId === item.id);
                const open = openId === item.id;
                const owes = item.balance < 0;
                const pending = round2((group?.items ?? []).reduce((sum, bill) => sum + bill.amount, 0));
                return (
                    <article key={item.id} style={cardStyle(owes ? TONE.late.color : TONE.paid.color)}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: 18, fontWeight: 700 }}>{nameOf(item.id)}</div>
                                <div style={{ fontSize: 14, color: TONE.muted.color }}>{formatTranslation(t('commissions.credit.used'), { amount: money(item.used) })}</div>
                            </div>
                            <div style={{ textAlign: 'right' }}>
                                <div style={{ fontSize: 26, fontWeight: 800, color: owes ? TONE.late.color : TONE.paid.color, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(Math.abs(item.balance))}</div>
                                <div style={{ fontSize: 14, fontWeight: 600, color: owes ? TONE.late.color : TONE.paid.color }}>{t(owes ? 'commissions.credit.over' : 'commissions.credit.balance')}</div>
                            </div>
                        </div>
                        {group && group.changedCount > 0 && <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, ...TONE.warn, fontSize: 14, fontWeight: 600 }}>{t('commissions.credit.billChanged')}</div>}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                            <Button icon={<WhatsAppOutlined />} style={{ minHeight: 48 }} onClick={() => setNotice({ id: item.id, text: formatCreditMessage({ restaurant: activeClient?.name ?? '', provider: nameOf(item.id), balance: item.balance, uses: item.uses, formatMoney: money, formatDate: value => formatDateLabel(value, 'es') }) })}>{t('commissions.credit.tell')}</Button>
                            <Button aria-expanded={open} style={{ minHeight: 48 }} onClick={() => setOpenId(open ? '' : item.id)}>{t(open ? 'commissions.credit.hide' : 'commissions.credit.see')}</Button>
                        </div>
                        {open && (
                            <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
                                <div>
                                    <strong style={{ fontSize: 15 }}>{t('commissions.credit.uses')}</strong>
                                    {item.uses.length === 0 && <div style={{ fontSize: 15, color: TONE.muted.color }}>{t('commissions.credit.noUses')}</div>}
                                    {item.uses.map(use => (
                                        <div key={use.id} style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid #EEF1F5' }}>
                                            <span style={{ minWidth: 0, fontSize: 15 }}>
                                                <span style={{ fontWeight: 600 }}>{[day(use.day), use.table_name].filter(Boolean).join(' · ')}</span>
                                                {use.changed && <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: TONE.warn.color }}>{t('commissions.credit.useChanged')}</span>}
                                            </span>
                                            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                                <span style={{ fontSize: 16, fontWeight: 700, whiteSpace: 'nowrap' }}>−{money(use.amount)}</span>
                                                <Button disabled={busy !== ''} style={{ minHeight: 44 }} onClick={() => setRemoving({ id: use.id, amount: use.amount })}>{t('commissions.credit.remove')}</Button>
                                            </span>
                                        </div>
                                    ))}
                                </div>
                                {group && <div><strong style={{ fontSize: 15 }}>{t('commissions.credit.earned')}</strong>{renderBills(group)}{pending > item.balance && <div style={{ paddingTop: 8, borderTop: '1px solid #EEF1F5', fontSize: 15, fontWeight: 600 }}>{formatTranslation(t('commissions.credit.partial'), { amount: money(pending - item.balance) })}</div>}</div>}
                            </div>
                        )}
                    </article>
                );
            })}
            {notice && <PaymentNoticeModal open title={nameOf(notice.id)} messageText={notice.text} phone={payments?.get(notice.id)?.phone || payments?.get(notice.id)?.sinpe || ''} onChange={text => setNotice(prev => (prev ? { ...prev, text } : prev))} onClose={() => setNotice(null)} />}
            {removing && (
                <Modal open maskClosable={false} title={formatTranslation(t('commissions.credit.removeTitle'), { amount: money(removing.amount) })} onCancel={() => setRemoving(null)} footer={<Button danger type="primary" block loading={busy !== ''} disabled={!reason.trim()} style={{ minHeight: 48 }} onClick={() => void remove()}>{t('commissions.credit.remove')}</Button>}>
                    <div style={{ display: 'grid', gap: 12 }}>
                        <Alert type="info" showIcon message={t('commissions.credit.removeHelp')} />
                        <Input value={reason} maxLength={300} placeholder={t('commissions.credit.reason')} aria-label={t('commissions.credit.reason')} onChange={event => setReason(event.target.value)} style={{ minHeight: 48 }} />
                    </div>
                </Modal>
            )}
        </section>
    );
};

export default CreditSection;
