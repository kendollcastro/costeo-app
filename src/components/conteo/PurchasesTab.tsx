import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Empty, Grid, Input, Modal, Popconfirm, Select, Space, Spin, Tag, Typography, message } from 'antd';
import { CheckOutlined, CloseOutlined, CopyOutlined, MinusOutlined, PlusOutlined, WhatsAppOutlined } from '@ant-design/icons';
import { InputNumber } from '../common/NumberField';
import { useClient } from '../../contexts/ClientContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { whatsappLink } from '../../domain/cxp/paymentMessage';
import { formatSupplierOrder, groupPurchaseItems, isOrdered, stockLevel } from '../../domain/conteo/purchases';
import { formatQtyNumber } from '../../domain/conteo/qty';
import { formatDateLabel } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { parseLocaleNumber } from '../../utils/localeNumber';
import { getStockCounts, stockCountError } from '../../services/stockCounts';
import {
    addCountToPurchaseList,
    getOrderVendors,
    getPurchaseDetail,
    getPurchaseLists,
    markPurchaseOrder,
    removePurchaseItem,
    reviewPurchaseList,
    savePurchaseItem,
} from '../../services/purchases';
import type { CountArea, OrderVendor, PurchaseItem, PurchaseList, PurchaseOrder, StockCount } from '../../types';

const { Text } = Typography;
const RECENT_DAYS = 7;
const AREAS: readonly CountArea[] = ['Cocina', 'Bar'];
const TONES = {
    none: { color: '#B42318', background: '#FDECEA' },
    low: { color: '#A34700', background: '#FFF3E0' },
    other: { color: '#1F2937', background: '#F1F3F6' },
};

export interface PurchasesTabProps {
    canApprove: boolean;
    /** Área del líder; null = las dos. */
    area: CountArea | null;
}

const PurchasesTab: React.FC<PurchasesTabProps> = ({ canApprove, area }) => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const screens = Grid.useBreakpoint();
    const narrow = screens.md === false;
    const mobileNav = screens.lg === false;

    const [lists, setLists] = useState<PurchaseList[]>([]);
    const [counts, setCounts] = useState<StockCount[]>([]);
    const [vendors, setVendors] = useState<OrderVendor[]>([]);
    const [listId, setListId] = useState('');
    const [items, setItems] = useState<PurchaseItem[]>([]);
    const [orders, setOrders] = useState<PurchaseOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [busy, setBusy] = useState(false);
    const [undecidedOpen, setUndecidedOpen] = useState(true);
    const [view, setView] = useState<CountArea | 'todo'>(area ?? 'Cocina');
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState<{ name: string; qty: number | null; unit: string; vendorId: string | null }>({ name: '', qty: null, unit: '', vendorId: null });
    const [preview, setPreview] = useState<{ order: PurchaseOrder; text: string } | null>(null);
    const [receiving, setReceiving] = useState<{ order: PurchaseOrder; note: string } | null>(null);
    const requestRef = useRef(0);
    // Los guardados van en fila: aprobar espera al último.
    const savingRef = useRef<Promise<unknown>>(Promise.resolve());
    const failedRef = useRef(false);

    const load = useCallback(async (keep = '') => {
        if (!clientId) return;
        const request = ++requestRef.current;
        try {
            const [nextLists, nextCounts, nextVendors] = await Promise.all([
                getPurchaseLists(clientId), getStockCounts(clientId), getOrderVendors(clientId),
            ]);
            const current = nextLists.find(list => list.id === keep) ?? nextLists[0];
            const detail = current ? await getPurchaseDetail(current.id) : { items: [], orders: [] };
            if (request !== requestRef.current) return;
            setLists(nextLists);
            setCounts(nextCounts);
            setVendors(nextVendors);
            setListId(current?.id ?? '');
            setItems(detail.items);
            setOrders(detail.orders);
            setLoadError(false);
        } catch (cause) {
            if (request !== requestRef.current) return;
            console.error(cause);
            setLoadError(true);
        } finally {
            if (request === requestRef.current) setLoading(false);
        }
    }, [clientId]);

    useEffect(() => { void load(); }, [load]);

    const list = lists.find(item => item.id === listId) ?? null;
    const isDraft = list?.status === 'borrador';
    const qtyText = (value: number) => formatQtyNumber(value, language);

    // Conteos enviados esta semana que todavía no están en ninguna lista.
    const pendingCounts = useMemo(() => {
        const used = new Set(lists.flatMap(item => item.count_ids));
        const since = Date.now() - RECENT_DAYS * 86400000;
        const seen = new Set<string>();
        return counts.filter(count => {
            if (!['enviado', 'revisado'].includes(count.status) || (area && count.area !== area) || seen.has(count.area)) return false;
            seen.add(count.area);
            return !used.has(count.id) && new Date(count.submitted_at ?? 0).getTime() > since;
        });
    }, [counts, lists, area]);

    const act = async (action: () => Promise<unknown>, keep = listId): Promise<boolean> => {
        if (busy) return false;
        setBusy(true);
        try {
            const result = await action();
            await load(typeof result === 'string' ? result : keep);
            return true;
        } catch (cause) {
            console.error(cause);
            message.error(t(stockCountError(cause).key));
            await load(keep);
            return false;
        } finally {
            setBusy(false);
        }
    };

    const saveItem = (item: PurchaseItem, change: Partial<PurchaseItem>) => {
        const next = { ...item, ...change };
        if (next.qty === item.qty && next.vendor_id === item.vendor_id) return;
        setItems(prev => prev.map(row => (row.id === item.id ? next : row)));
        savingRef.current = savingRef.current.then(() => savePurchaseItem({
            listId: item.list_id, id: item.id, name: item.name, vendorId: next.vendor_id, qty: next.qty, unit: next.unit,
            remember: change.vendor_id !== undefined,
        })).catch(async cause => {
            console.error(cause);
            failedRef.current = true;
            message.error(t(stockCountError(cause).key));
            await load(item.list_id);
        });
    };

    const approve = async () => {
        await savingRef.current;
        if (failedRef.current) {
            // Algo no se guardó: se recargó la lista y hay que mirarla otra vez.
            failedRef.current = false;
            message.warning(t('stock.buy.checkAgain'));
            return;
        }
        if (await act(() => reviewPurchaseList(listId, 'aprobar'))) message.success(t('stock.buy.approved'));
    };

    const ordered = items.filter(isOrdered);
    const undecided = items.filter(item => !isOrdered(item));
    // Una sola lista para autorizar, pero cada área se mira aparte. Lo agregado a mano se ve en las dos.
    const inArea = (rows: PurchaseItem[], target: CountArea) => rows.filter(item => item.section !== '' && item.area === target);
    const bothAreas = AREAS.every(item => inArea(items, item).length > 0);
    const shown = (rows: PurchaseItem[]) => (bothAreas && view !== 'todo' ? rows.filter(item => item.section === '' || item.area === view) : rows);
    const areaTotals = AREAS.map(item => `${item}: ${inArea(ordered, item).length}`).join(' · ');
    const shownUndecided = shown(undecided);
    const noneCount = shown(items).filter(item => stockLevel(item) === 'none').length;
    const lowCount = shown(items).filter(item => stockLevel(item) === 'low').length;
    const reopened = counts.filter(count => list?.count_ids.includes(count.id) && count.status === 'abierto');
    const vendorOptions = vendors.map(vendor => ({ value: vendor.id, label: vendor.name }));

    const messageFor = (order: PurchaseOrder): string => formatSupplierOrder(
        items.filter(item => item.order_id === order.id),
        {
            greeting: formatTranslation(t('stock.buy.msg.greeting'), { restaurant: activeClient?.name ?? '' }),
            intro: t('stock.buy.msg.intro'),
            closing: t('stock.buy.msg.closing'),
        },
        qtyText
    );

    const copy = async (text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            message.success(t('payables.pay.copied'));
        } catch {
            message.error(t('stock.errors.generic'));
        }
    };

    if (loading) return <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}><Spin size="large" /></div>;
    if (loadError) {
        return <Alert type="error" showIcon message={t('stock.buy.loadFail')} action={<Button onClick={() => void load(listId)}>{t('payment.retry')}</Button>} />;
    }

    const row = (item: PurchaseItem) => {
        const level = stockLevel(item);
        const tone = TONES[level];
        const step = (delta: number) => saveItem(item, { qty: Number(((item.qty ?? 0) + delta).toFixed(4)) });
        return (
            <div
                key={item.id}
                style={{
                    display: 'grid', alignItems: 'center', gap: narrow ? '10px 8px' : 16, padding: '12px 8px 12px 14px', marginBottom: 8,
                    background: '#fff', border: '1px solid #E3E7ED', borderLeft: `5px solid ${tone.color}`, borderRadius: 12,
                    gridTemplateColumns: narrow ? '104px minmax(0, 1fr) 44px' : 'minmax(0, 1fr) 124px 232px 44px',
                }}
            >
                <div style={{ minWidth: 0, ...(narrow ? { gridColumn: '1 / 3' } : {}) }}>
                    <div style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.25, color: tone.color }}>{item.name}</div>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        {item.have_qty === null ? t('stock.buy.manual') : item.min_qty === null
                            ? t('stock.list.noMin')
                            : `${formatTranslation(t('stock.buy.min'), { qty: qtyText(item.min_qty) })} ${item.have_unit}`}
                        {item.incoming_qty > 0 && ` · ${formatTranslation(t('stock.buy.incoming'), { qty: qtyText(item.incoming_qty), unit: item.unit })}`}
                    </Text>
                    <Select
                        value={item.vendor_id ?? undefined}
                        onChange={value => saveItem(item, { vendor_id: value ?? null })}
                        allowClear
                        placeholder={t('stock.list.noVendor')}
                        aria-label={formatTranslation(t('stock.buy.vendorOf'), { name: item.name })}
                        options={vendorOptions}
                        style={{ minHeight: 44, width: '100%', maxWidth: 260, display: 'flex', marginTop: 6 }}
                    />
                </div>
                {narrow && removeButton(item)}
                {item.have_qty === null ? <span /> : (
                    <div style={{ minHeight: 72, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: tone.background, color: tone.color, padding: 6, textAlign: 'center' }}>
                        {item.have_qty === 0 ? <span style={{ fontSize: 20, fontWeight: 800 }}>{t('stock.buy.none')}</span> : (
                            <>
                                <span style={{ fontSize: 13, fontWeight: 600 }}>{t('stock.buy.haveLabel')}</span>
                                <span style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.1 }}>{qtyText(item.have_qty)}</span>
                                <span style={{ fontSize: 13 }}>{item.have_unit}</span>
                            </>
                        )}
                    </div>
                )}
                <div style={narrow ? { gridColumn: '2 / -1' } : undefined}>
                    <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginBottom: 4 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: '#1D4ED8' }}>{t('stock.buy.orderLabel')}</span>
                        <span style={{ fontSize: 13, color: '#5B6472' }}>{item.unit}</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '48px minmax(0, 1fr) 48px', gap: 6 }}>
                        <Button aria-label={`- ${item.name}`} disabled={(item.qty ?? 0) <= 1} icon={<MinusOutlined />} style={{ width: 48, height: 48 }} onClick={() => step(-1)} />
                        <InputNumber
                            // Al volver de la base el campo toma el valor guardado.
                            key={`${item.id}-${item.qty}`}
                            className="purchase-qty"
                            min={0}
                            max={100000}
                            controls={false}
                            thousands={false}
                            defaultValue={item.qty ?? undefined}
                            placeholder="?"
                            inputMode="decimal"
                            aria-label={formatTranslation(t('stock.buy.qtyOf'), { name: item.name })}
                            onBlur={event => {
                                const raw = event.target.value.trim();
                                const parsed = parseLocaleNumber(raw, false);
                                // Si no es un número, el campo queda vacío y así se guarda: lo que se ve es lo que se pide.
                                const value = Number(parsed);
                                if (value >= 0) saveItem(item, { qty: value === 0 ? null : value });
                            }}
                            onPressEnter={event => (event.target as HTMLInputElement).blur()}
                            style={{ height: 48, width: '100%', background: isOrdered(item) ? '#EFF4FF' : '#fff', borderColor: '#2563EB' }}
                        />
                        <Button aria-label={`+ ${item.name}`} icon={<PlusOutlined />} style={{ width: 48, height: 48 }} onClick={() => step(1)} />
                    </div>
                </div>
                {!narrow && removeButton(item)}
            </div>
        );
    };

    function removeButton(item: PurchaseItem) {
        return (
            <Button
                type="text"
                icon={<CloseOutlined />}
                aria-label={formatTranslation(t('stock.buy.removeOf'), { name: item.name })}
                style={{ minWidth: 44, minHeight: 44 }}
                onClick={() => void act(async () => { await savingRef.current; await removePurchaseItem(item.id); })}
            />
        );
    }

    return (
        <div style={{ maxWidth: 1000 }}>
            <style>{'.purchase-qty input{height:46px!important;text-align:center!important;font-size:24px!important;font-weight:800;color:#1D4ED8!important}'}</style>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
                {pendingCounts.length > 0 && (
                    <Alert
                        type="info"
                        showIcon
                        message={t('stock.buy.pending')}
                        action={(
                            <Space wrap>
                                {pendingCounts.map(count => (
                                    <Button key={count.id} type={list ? 'default' : 'primary'} disabled={busy} style={{ minHeight: 44 }} onClick={() => void act(() => addCountToPurchaseList(count.id))}>
                                        {formatTranslation(t('stock.buy.addCount'), { area: count.area, date: formatDateLabel(count.count_day, language) })}
                                    </Button>
                                ))}
                            </Space>
                        )}
                    />
                )}

                {!list ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.buy.empty')} />
                ) : (
                    <>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                            <Select
                                value={listId}
                                onChange={value => { setLoading(true); void load(value); }}
                                aria-label={t('stock.buy.lists')}
                                style={{ minWidth: 260, minHeight: 44 }}
                                options={lists.map(item => ({
                                    value: item.id,
                                    label: formatTranslation(t('stock.buy.listOf'), { date: formatDateLabel(item.created_at, language) }),
                                }))}
                            />
                            <Tag color={isDraft ? 'orange' : 'green'} style={{ fontSize: 13, padding: '4px 10px' }}>
                                {isDraft ? t('stock.buy.status.draft') : formatTranslation(t('stock.buy.status.approved'), { name: list.approved_by_name || '—' })}
                            </Tag>
                            <Text type="secondary" style={{ fontSize: 14 }}>
                                {list.count_ids.map(id => counts.find(count => count.id === id)).filter(count => count !== undefined)
                                    .map(count => `${count.area} ${formatDateLabel(count.count_day, language)}`).join(' + ')}
                            </Text>
                        </div>

                        {isDraft ? (
                            <>
                                {reopened.length > 0 && (
                                    <Alert type="warning" showIcon message={formatTranslation(t('stock.buy.reopenedCount'), { area: reopened.map(count => count.area).join(', ') })} />
                                )}
                                {bothAreas && (
                                    <div role="group" aria-label={t('stock.counts.area')} style={{ display: 'flex', gap: 8 }}>
                                        {([...AREAS, 'todo'] as const).map(option => (
                                            <Button
                                                key={option}
                                                type={view === option ? 'primary' : 'default'}
                                                aria-pressed={view === option}
                                                style={{ minHeight: 48, flex: 1, maxWidth: 200, fontSize: 16, fontWeight: 600 }}
                                                onClick={() => setView(option)}
                                            >
                                                {option === 'todo' ? t('stock.buy.viewAll') : option} ({(option === 'todo' ? items : inArea(items, option)).length})
                                            </Button>
                                        ))}
                                    </div>
                                )}
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                    {([['none', noneCount, 'stock.buy.sumNone'], ['low', lowCount, 'stock.buy.sumLow']] as const).map(([level, total, label]) => (
                                        <div key={level} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 10, background: TONES[level].background, color: TONES[level].color }}>
                                            <span style={{ fontSize: 24, fontWeight: 800, lineHeight: 1 }}>{total}</span>
                                            <span style={{ fontSize: 15, fontWeight: 600 }}>{t(label)}</span>
                                        </div>
                                    ))}
                                </div>
                                {shown(ordered).length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.buy.nothing')} />}
                                {groupPurchaseItems(shown(ordered), t('stock.buy.manualGroup')).map(group => (
                                    <section key={group.key}>
                                        <h3 style={{ fontSize: 16, margin: '4px 0 8px' }}>{group.key}</h3>
                                        {group.items.map(row)}
                                    </section>
                                ))}
                                {shownUndecided.length > 0 && (
                                    <section>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                                            <h3 style={{ fontSize: 16, margin: 0 }}>{formatTranslation(t('stock.buy.undecided'), { count: shownUndecided.length })}</h3>
                                            <Button type="link" aria-expanded={undecidedOpen} style={{ minHeight: 44 }} onClick={() => setUndecidedOpen(open => !open)}>
                                                {t(undecidedOpen ? 'stock.buy.hide' : 'stock.buy.show')}
                                            </Button>
                                        </div>
                                        {undecidedOpen && shownUndecided.map(row)}
                                    </section>
                                )}
                                <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.buy.limits')}</Text>
                            </>
                        ) : (
                            <>
                                {[...orders].sort((a, b) => Number(a.vendor_id === null) - Number(b.vendor_id === null)).map(order => {
                                    const lines = items.filter(item => item.order_id === order.id);
                                    return (
                                        <Card
                                            key={order.id}
                                            size="small"
                                            style={{ borderRadius: 12 }}
                                            styles={{ body: { padding: 16 } }}
                                            title={order.vendor_name || t('stock.buy.noVendorOrder')}
                                            extra={order.received_at
                                                ? <Tag color="green">{t('stock.buy.received')}</Tag>
                                                : order.sent_at ? <Tag color="blue">{t('stock.buy.onTheWay')}</Tag> : <Tag>{t('stock.buy.notSent')}</Tag>}
                                        >
                                            {lines.map(item => (
                                                <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, padding: '8px 0', borderBottom: '1px solid #EEF1F5' }}>
                                                    <Text strong style={{ fontSize: 16 }}>{item.name}</Text>
                                                    <span style={{ whiteSpace: 'nowrap', color: '#1D4ED8' }}><b style={{ fontSize: 22 }}>{qtyText(item.qty ?? 0)}</b> <span style={{ fontSize: 14 }}>{item.unit}</span></span>
                                                </div>
                                            ))}
                                            {(order.sent_at || order.received_at) && (
                                                <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 8 }}>
                                                    {order.sent_at && formatTranslation(t('stock.buy.sentBy'), { name: order.sent_by_name || '—', date: formatDateLabel(order.sent_at, language) })}
                                                    {order.received_at && ` · ${formatTranslation(t('stock.buy.receivedBy'), { name: order.received_by_name || '—', date: formatDateLabel(order.received_at, language) })}`}
                                                    {order.received_note && ` · ${order.received_note}`}
                                                </Text>
                                            )}
                                            <Space wrap style={{ marginTop: 12 }}>
                                                {!order.received_at && (
                                                    <Button
                                                        type={order.sent_at ? 'default' : 'primary'}
                                                        icon={order.vendor_id ? <WhatsAppOutlined /> : <CopyOutlined />}
                                                        style={{ minHeight: 44 }}
                                                        onClick={() => setPreview({ order, text: messageFor(order) })}
                                                    >
                                                        {t(order.vendor_id ? 'stock.buy.message' : 'stock.buy.seeList')}
                                                    </Button>
                                                )}
                                                {!order.sent_at && (
                                                    <Button icon={<CheckOutlined />} disabled={busy} style={{ minHeight: 44 }} onClick={() => void act(() => markPurchaseOrder(order.id, 'mandado'))}>
                                                        {t(order.vendor_id ? 'stock.buy.markSent' : 'stock.buy.markBought')}
                                                    </Button>
                                                )}
                                                {order.sent_at && !order.received_at && (
                                                    <>
                                                        <Button type="primary" icon={<CheckOutlined />} disabled={busy} style={{ minHeight: 44 }} onClick={() => void act(() => markPurchaseOrder(order.id, 'llego'))}>
                                                            {t('stock.buy.arrived')}
                                                        </Button>
                                                        <Button disabled={busy} style={{ minHeight: 44 }} onClick={() => setReceiving({ order, note: '' })}>{t('stock.buy.arrivedDifferent')}</Button>
                                                        <Button type="text" disabled={busy} style={{ minHeight: 44 }} onClick={() => void act(() => markPurchaseOrder(order.id, 'no_mandado'))}>{t('stock.buy.undoSent')}</Button>
                                                    </>
                                                )}
                                                {order.received_at && (
                                                    <Button type="text" disabled={busy} style={{ minHeight: 44 }} onClick={() => void act(() => markPurchaseOrder(order.id, 'no_llego'))}>{t('stock.buy.undoReceived')}</Button>
                                                )}
                                            </Space>
                                        </Card>
                                    );
                                })}
                                {canApprove && orders.every(order => !order.sent_at) && (
                                    <Button disabled={busy} style={{ minHeight: 44 }} onClick={() => void act(() => reviewPurchaseList(listId, 'reabrir'))}>{t('stock.buy.reopen')}</Button>
                                )}
                            </>
                        )}
                    </>
                )}
            </Space>

            {/* Fuera del Space: adentro, sticky no funciona. */}
            {isDraft && (
                <div
                    style={{
                        position: 'sticky', bottom: mobileNav ? 64 : 0, zIndex: 5, marginTop: 16, padding: '12px 16px', background: '#fff',
                        border: '1px solid #E3E7ED', borderRadius: '12px 12px 0 0', display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center',
                    }}
                >
                    <Space wrap>
                        <Text strong style={{ fontSize: 16 }}>
                            {formatTranslation(t(ordered.length === 1 ? 'stock.buy.oneProduct' : 'stock.buy.products'), { count: ordered.length })}
                            {bothAreas && <span style={{ display: 'block', fontSize: 13, fontWeight: 400, color: '#5B6472' }}>{areaTotals}</span>}
                        </Text>
                        <Button icon={<PlusOutlined />} style={{ minHeight: 44 }} onClick={() => setAdding(true)}>{t('stock.buy.add')}</Button>
                    </Space>
                    {canApprove ? (
                        <Space wrap>
                            <Popconfirm title={t('stock.buy.voidConfirm')} okText={t('stock.buy.void')} cancelText={t('sales.history.close')} onConfirm={() => void act(() => reviewPurchaseList(listId, 'anular'), '')}>
                                <Button type="text" danger disabled={busy} style={{ minHeight: 44 }}>{t('stock.buy.void')}</Button>
                            </Popconfirm>
                            <Popconfirm
                                title={formatTranslation(t('stock.buy.approveConfirm'), { count: ordered.length })}
                                description={bothAreas ? areaTotals : undefined}
                                okText={t('stock.buy.approve')}
                                cancelText={t('sales.history.close')}
                                onConfirm={() => void approve()}
                            >
                                <Button type="primary" icon={<CheckOutlined />} loading={busy} disabled={ordered.length === 0} style={{ minHeight: 48 }}>{t('stock.buy.approve')}</Button>
                            </Popconfirm>
                        </Space>
                    ) : <Text type="secondary" style={{ fontSize: 14 }}>{t('stock.buy.whoApproves')}</Text>}
                </div>
            )}

            <Modal
                open={adding}
                title={t('stock.buy.add')}
                maskClosable={false}
                okText={t('stock.buy.addConfirm')}
                cancelText={t('sales.history.close')}
                okButtonProps={{ disabled: !draft.name.trim() || !draft.unit.trim() || !draft.qty, loading: busy }}
                onCancel={() => setAdding(false)}
                onOk={() => void act(() => savePurchaseItem({ listId, id: null, name: draft.name.trim(), vendorId: draft.vendorId, qty: draft.qty, unit: draft.unit.trim() })).then(done => {
                    if (!done) return;
                    setAdding(false);
                    setDraft({ name: '', qty: null, unit: '', vendorId: null });
                })}
            >
                <Space direction="vertical" size={10} style={{ width: '100%' }}>
                    <Input value={draft.name} onChange={event => setDraft(prev => ({ ...prev, name: event.target.value }))} placeholder={t('stock.products.name')} maxLength={160} style={{ minHeight: 48 }} />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <InputNumber value={draft.qty} onChange={value => setDraft(prev => ({ ...prev, qty: value === null ? null : Number(value) }))} thousands={false} min={0} max={100000} controls={false} placeholder={t('stock.extra.qty')} style={{ minHeight: 48, width: '100%' }} />
                        <Input value={draft.unit} onChange={event => setDraft(prev => ({ ...prev, unit: event.target.value }))} placeholder={t('stock.buy.unitPlaceholder')} maxLength={40} style={{ minHeight: 48 }} />
                    </div>
                    <Select value={draft.vendorId ?? undefined} onChange={value => setDraft(prev => ({ ...prev, vendorId: value ?? null }))} allowClear placeholder={t('stock.list.noVendor')} options={vendorOptions} style={{ width: '100%', minHeight: 48 }} />
                </Space>
            </Modal>

            <Modal
                open={preview !== null}
                title={preview?.order.vendor_name || t('stock.buy.noVendorOrder')}
                maskClosable={false}
                onCancel={() => setPreview(null)}
                footer={preview && (
                    <Space wrap>
                        <Button icon={<CopyOutlined />} style={{ minHeight: 44 }} onClick={() => void copy(preview.text)}>{t('stock.buy.copy')}</Button>
                        {preview.order.vendor_id && (
                            <Button
                                type="primary"
                                icon={<WhatsAppOutlined />}
                                style={{ minHeight: 44 }}
                                onClick={() => {
                                    const phone = vendors.find(vendor => vendor.id === preview.order.vendor_id)?.phone ?? '';
                                    window.open(whatsappLink(preview.text, phone), '_blank', 'noopener,noreferrer');
                                }}
                            >
                                {t('stock.buy.openWhatsapp')}
                            </Button>
                        )}
                    </Space>
                )}
            >
                <Input.TextArea value={preview?.text ?? ''} autoSize={{ minRows: 8, maxRows: 18 }} aria-label={t('stock.buy.message')} onChange={event => setPreview(prev => (prev ? { ...prev, text: event.target.value } : prev))} />
                {preview?.order.vendor_id && <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 8 }}>{t('stock.buy.sendHelp')}</Text>}
            </Modal>

            <Modal
                open={receiving !== null}
                title={t('stock.buy.arrivedDifferent')}
                maskClosable={false}
                okText={t('stock.buy.saveArrival')}
                cancelText={t('sales.history.close')}
                okButtonProps={{ disabled: !receiving?.note.trim(), loading: busy }}
                onCancel={() => setReceiving(null)}
                onOk={() => receiving && void act(() => markPurchaseOrder(receiving.order.id, 'llego', receiving.note.trim())).then(done => done && setReceiving(null))}
            >
                <Input.TextArea value={receiving?.note ?? ''} rows={3} maxLength={300} placeholder={t('stock.buy.differentPlaceholder')} onChange={event => setReceiving(prev => (prev ? { ...prev, note: event.target.value } : prev))} />
            </Modal>
        </div>
    );
};

export default PurchasesTab;
