import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { queryParam } from '../utils/query';
import {
    Alert,
    Button,
    Card,
    Col,
    Drawer,
    Empty,
    Form,
    Input,
    Modal,
    Row,
    Select,
    Space,
    Spin,
    Switch,
    Table,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import { InputNumber } from '../components/common/NumberField';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined, SaveOutlined } from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import { lastMovement, sortByMovement } from '../domain/conteo/recent';
import { formatDateLabel, formatDateTimeLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import { round2 } from '../utils/currency';
import { formatQtyNumber } from '../domain/conteo/qty';
import { formatOrderListText } from '../domain/conteo/order';
import { reviewButtonState } from '../domain/conteo/revision';
import { showMissingArea, totalRowKey } from '../domain/conteo/totals';
import {
    createCountProduct,
    getCountExtras,
    getCountLines,
    getCountNotes,
    getCountProductLog,
    getCountProducts,
    getStockCountTotals,
    getStockCounts,
    getStockOrderList,
    reviewStockCount,
    stockCountError,
    updateCountProduct,
    type CountProductInput,
    type CountProductLogEntry,
} from '../services/stockCounts';
import type {
    CountArea,
    CountProduct,
    CountProductPart,
    InvuUnit,
    StockCount,
    StockCountExtra,
    StockCountStatus,
    StockCountTotalRow,
    StockOrderRow,
} from '../types';
import type { TranslationKey } from '../i18n/translations';
import CountTab from '../components/conteo/CountTab';
import PurchasesTab from '../components/conteo/PurchasesTab';
import { addCountToPurchaseList } from '../services/purchases';

const { Title, Text } = Typography;

const AREAS: readonly CountArea[] = ['Cocina', 'Bar'];
const INVU_UNITS: readonly InvuUnit[] = ['Litros', 'Kilogramo', 'Unidad'];

const STATUS_TAG: Record<StockCountStatus, string> = {
    abierto: 'blue',
    enviado: 'orange',
    revisado: 'green',
    anulado: 'default',
};

const REVIEW_ACTION_LABEL: Record<'revisar' | 'reabrir' | 'anular', TranslationKey> = {
    revisar: 'stock.counts.review',
    reabrir: 'stock.counts.reopen',
    anular: 'stock.counts.void',
};

const inputProps = { size: 'large' as const, style: { minHeight: 44 } };

const money = (value: number, language: 'en' | 'es') => formatMoney(value, 'crc', language);

// ---------------- Página ----------------

const StockCount: React.FC = () => {
    const { t } = useLanguage();
    const { can, role } = useCan();
    const leaderArea: CountArea | null = role === 'kitchen_lead' ? 'Cocina' : role === 'floor_lead' ? 'Bar' : null;

    const canView = can('stock.view');
    const canCount = can('stock.count');
    const canReview = can('stock.review');

    const [tab, setTab] = useState(() => queryParam('ver', /^(counts|purchases)$/) ?? (canCount ? 'count' : 'counts'));
    const [editCountId, setEditCountId] = useState<string | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);
    const bump = () => setRefreshKey(k => k + 1);

    // El conteo ya quedó enviado: si la lista falla, se arma desde Compras.
    const buildPurchaseList = async (countId: string) => {
        try {
            await addCountToPurchaseList(countId);
        } catch (cause) {
            console.error(cause);
            message.warning(t('stock.buy.autoFail'));
        }
        setTab('purchases');
        bump();
    };

    const openForEdit = (count: StockCount) => {
        setEditCountId(count.id);
        setTab('count');
    };

    const tabItems = [
        ...(canCount ? [{
            key: 'count',
            label: t('stock.tab.count'),
            children: (
                <CountTab
                    key={`${refreshKey}-${editCountId ?? 'open'}`}
                    editCountId={editCountId}
                    onFinishEdit={() => { setEditCountId(null); bump(); }}
                    onChanged={bump}
                    onSubmitted={countId => void buildPurchaseList(countId)}
                />
            ),
        }] : []),
        ...(canCount ? [{
            key: 'purchases',
            label: t('stock.tab.purchases'),
            children: <PurchasesTab key={refreshKey} canApprove={canReview} area={leaderArea} />,
        }] : []),
        ...(canView ? [{
            key: 'counts',
            label: t('stock.tab.counts'),
            children: <CountsTab key={refreshKey} canReview={canReview} onCorrect={openForEdit} onChanged={bump} />,
        }] : []),
        ...(canReview ? [{ key: 'totals', label: t('stock.tab.totals'), children: <TotalsTab key={refreshKey} /> }] : []),
        ...(canReview ? [{ key: 'products', label: t('stock.tab.products'), children: <ProductsTab key={refreshKey} /> }] : []),
    ];

    return (
        <div>
            <Title level={2} style={{ margin: 0, fontSize: 22 }}>{t('stock.title')}</Title>
            <div>
                <Tabs activeKey={tab} onChange={setTab} items={tabItems} />
            </div>
        </div>
    );
};

// ---------------- Conteos ----------------

interface CountDetail {
    count: StockCount;
    lines: { product_id: string; name: string; count_unit: string; qty: number; invu_qty: number; parts: CountProductPart[] | null; note: string }[];
    extras: StockCountExtra[];
    uncounted: CountProduct[];
    orderRows: StockOrderRow[];
    orderError: boolean;
}

export const CountsTab: React.FC<{
    canReview: boolean;
    onCorrect: (count: StockCount) => void;
    onChanged: () => void;
}> = ({ canReview, onCorrect, onChanged }) => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const { session } = useAuth();

    const clientId = activeClient?.id ?? '';
    const userId = session?.user.id ?? '';

    const [counts, setCounts] = useState<StockCount[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [detail, setDetail] = useState<CountDetail | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [showVoided, setShowVoided] = useState(false);
    const [action, setAction] = useState<{ count: StockCount; kind: 'revisar' | 'reabrir' | 'anular' } | null>(null);
    const [reason, setReason] = useState('');
    const [acting, setActing] = useState(false);
    const detailRequestRef = useRef(0);

    const load = useCallback(async () => {
        if (!clientId) return;
        setLoading(true);
        setLoadError(false);
        try {
            setCounts(await getStockCounts(clientId));
        } catch (cause) {
            console.error(cause);
            setLoadError(true);
            message.error(t(stockCountError(cause).key));
        } finally {
            setLoading(false);
        }
    }, [clientId, t]);

    useEffect(() => { void load(); }, [load]);

    const openDetail = async (count: StockCount) => {
        const requestId = ++detailRequestRef.current;
        setDetailLoading(true);
        setDetail({ count, lines: [], extras: [], uncounted: [], orderRows: [], orderError: false });
        try {
            const [lineRows, extrasRows, products, noteRows, orderRows] = await Promise.all([
                getCountLines(count.id),
                getCountExtras(count.id),
                getCountProducts(clientId, count.area),
                getCountNotes(count.id),
                getStockOrderList(count.id).then(rows => ({ rows, error: false })).catch(() => ({ rows: [], error: true })),
            ]);
            if (requestId !== detailRequestRef.current) return;
            const countedIds = new Set(lineRows.map(line => line.product_id));
            const byId = new Map(products.map(product => [product.id, product]));
            const noteById = new Map(noteRows.map(row => [row.product_id, row.note]));
            setDetail({
                count,
                lines: lineRows.map(line => {
                    const product = byId.get(line.product_id);
                    return {
                        product_id: line.product_id,
                        name: product?.name ?? line.product_id,
                        count_unit: product?.count_unit ?? '',
                        qty: line.qty,
                        invu_qty: line.invu_qty,
                        parts: product?.parts ?? null,
                        note: noteById.get(line.product_id) ?? '',
                    };
                }),
                extras: extrasRows,
                uncounted: products.filter(product => product.active && !countedIds.has(product.id)),
                orderRows: orderRows.rows,
                orderError: orderRows.error,
            });
            setDetailLoading(false);
        } catch (cause) {
            if (requestId !== detailRequestRef.current) return;
            message.error(t(stockCountError(cause).key));
            setDetail(null);
            setDetailLoading(false);
        }
    };

    const runAction = async () => {
        if (!action) return;
        if (action.kind !== 'revisar' && !reason.trim()) return;
        setActing(true);
        try {
            await reviewStockCount(action.count.id, action.kind, reason.trim());
            message.success(
                action.kind === 'revisar' ? t('stock.counts.reviewed')
                    : action.kind === 'reabrir' ? t('stock.counts.reopened')
                        : t('stock.counts.voided')
            );
            setAction(null);
            setReason('');
            setDetail(null);
            await load();
            onChanged();
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        } finally {
            setActing(false);
        }
    };

    const copyOrder = async () => {
        if (!detail || detail.orderError || detail.orderRows.length === 0) return;
        try {
            await navigator.clipboard.writeText(formatOrderListText(detail.orderRows, {
                title: t('stock.counts.orderList'),
                orderVerb: t('stock.counts.orderVerb'),
            }));
            message.success(t('stock.counts.copied'));
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        }
    };

    const voided = counts.filter(count => count.status === 'anulado').length;
    const visibleCounts = sortByMovement(showVoided ? counts : counts.filter(count => count.status !== 'anulado'));

    const columns: ColumnsType<StockCount> = [
        {
            title: t('stock.counts.count'), key: 'count',
            render: (_, c) => (
                <div style={{ whiteSpace: 'nowrap' }}>
                    <Text strong style={{ display: 'block', fontSize: 16 }}>{c.area}</Text>
                    <Text type="secondary" style={{ fontSize: 13 }}>{formatDateLabel(c.count_day, language)}</Text>
                </div>
            ),
        },
        {
            title: t('stock.counts.status'), key: 'status',
            render: (_, c) => {
                const movement = lastMovement(c);
                return (
                    <div>
                        <Tag color={STATUS_TAG[c.status]} style={{ fontSize: 13 }}>{t(`stock.status.${c.status}` as TranslationKey)}</Tag>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 4 }}>
                            {formatTranslation(t(`stock.counts.last.${movement.kind}` as TranslationKey), { name: movement.name || '—', date: formatDateTimeLabel(movement.at, language) })}
                        </Text>
                    </div>
                );
            },
        },
        {
            title: t('stock.counts.missing'), key: 'missing', align: 'right',
            // Mientras está abierto todavía no se sabe cuántos quedan sin contar.
            render: (_, c) => <Text style={{ fontSize: 15 }}>{c.status === 'abierto' ? '—' : c.missing}</Text>,
        },
        { title: '', key: 'actions', align: 'right', render: (_, c) => <Button style={{ minHeight: 44 }} onClick={() => void openDetail(c)}>{t('stock.counts.detail')}</Button> },
    ];

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {loadError ? (
                <Alert
                    type="error"
                    showIcon
                    message={t('stock.counts.loadFail')}
                    action={(
                        <Button size="small" style={{ minHeight: 36 }} onClick={() => void load()}>
                            {t('payment.retry')}
                        </Button>
                    )}
                />
            ) : (
                <>
                {voided > 0 && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, cursor: 'pointer', fontSize: 14 }}>
                        <Switch checked={showVoided} onChange={setShowVoided} />
                        {formatTranslation(t('stock.counts.showVoided'), { count: voided })}
                    </label>
                )}
                <Table<StockCount>
                    rowKey="id"
                    size="small"
                    loading={loading}
                    columns={columns}
                    dataSource={visibleCounts}
                    pagination={{ pageSize: 12, size: 'small', hideOnSinglePage: true }}
                    locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.counts.empty')} /> }}
                />
                </>
            )}

            <Modal
                maskClosable={false}
                open={detail !== null}
                title={detail ? `${formatDateLabel(detail.count.count_day, language)} · ${detail.count.area}` : ''}
                footer={null}
                width={760}
                onCancel={() => { detailRequestRef.current += 1; setDetail(null); }}
                destroyOnHidden
            >
                {detail && detailLoading ? (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}><Spin size="large" /></div>
                ) : detail && (
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                        <Space wrap>
                            <Tag color={STATUS_TAG[detail.count.status]}>{t(`stock.status.${detail.count.status}` as TranslationKey)}</Tag>
                            <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.counts.submittedBy')}: {detail.count.submitted_by_name || '—'}</Text>
                            <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.counts.missing')}: {detail.count.missing}</Text>
                        </Space>

                        {detail.count.log && (
                            <Card size="small" title={t('stock.counts.log')}>
                                {detail.count.log.split('\n').map((line, index) => (
                                    <div key={index}><Text style={{ fontSize: 13 }}>{line}</Text></div>
                                ))}
                            </Card>
                        )}

                        {detail.lines.length === 0 ? (
                            <Text type="secondary">{t('stock.counts.emptyLines')}</Text>
                        ) : (
                            <Table
                                rowKey="product_id"
                                size="small"
                                pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true }}
                                dataSource={detail.lines}
                                columns={[
                                    {
                                        title: t('stock.counts.counted'), key: 'name',
                                        render: (_, row) => (
                                            <span>
                                                <Text style={{ fontSize: 13 }}>{row.name}</Text>
                                                {row.note && <div><Text type="secondary" style={{ fontSize: 13 }}>{row.note}</Text></div>}
                                            </span>
                                        ),
                                    },
                                    {
                                        title: t('stock.counts.invu'), key: 'invu', align: 'right',
                                        render: (_, row) => (
                                            <Text style={{ fontSize: 13 }}>
                                                {formatQtyNumber(row.qty, language)} {row.count_unit} →{' '}
                                                {row.parts
                                                    ? formatTranslation(t('stock.counts.mixture'), { count: row.parts.length })
                                                    : formatQtyNumber(row.invu_qty, language)}
                                            </Text>
                                        ),
                                    },
                                ]}
                            />
                        )}

                        {detail.extras.length > 0 && (
                            <div>
                                <Text strong style={{ fontSize: 13 }}>{t('stock.counts.extrasTitle')}</Text>
                                {detail.extras.map(extra => (
                                    <div key={extra.id}><Text style={{ fontSize: 13 }}>• {extra.name} · {formatQtyNumber(extra.qty, language)} {extra.unit}</Text></div>
                                ))}
                            </div>
                        )}

                        {detail.uncounted.length > 0 && (
                            <div>
                                <Text strong style={{ fontSize: 13 }}>{t('stock.counts.uncountedTitle')}</Text>
                                <div style={{ maxHeight: '40vh', overflowY: 'auto' }}>
                                    {detail.uncounted.map(product => (
                                        <div key={product.id}><Text type="secondary" style={{ fontSize: 13 }}>• {product.name}</Text></div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <Row justify="space-between" align="middle" gutter={[8, 8]}>
                            <Col>
                                <Text strong style={{ fontSize: 13 }}>{t('stock.counts.orderList')}</Text>
                            </Col>
                            <Col>
                                <Button
                                    size="small"
                                    style={{ minHeight: 36 }}
                                    disabled={detail.orderError || detail.orderRows.length === 0}
                                    onClick={() => void copyOrder()}
                                >
                                    {t('stock.counts.copy')}
                                </Button>
                            </Col>
                        </Row>
                        {detail.orderError ? (
                            <Alert type="error" showIcon message={t('stock.counts.orderFail')} />
                        ) : detail.orderRows.length === 0 ? (
                            <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.counts.orderEmpty')}</Text>
                        ) : (
                            <div style={{ maxHeight: '40vh', overflowY: 'auto' }}>
                                <Table<StockOrderRow>
                                    rowKey="product_id"
                                    size="small"
                                    pagination={false}
                                    dataSource={detail.orderRows}
                                    columns={[
                                        { title: t('stock.products.section'), key: 'section', render: (_, row) => <Text style={{ fontSize: 13 }}>{row.section}</Text> },
                                        { title: t('stock.totals.product'), key: 'name', render: (_, row) => <Text style={{ fontSize: 13 }}>{row.name}</Text> },
                                        { title: t('stock.counts.counted'), key: 'qty', align: 'right', render: (_, row) => <Text style={{ fontSize: 13 }}>{formatQtyNumber(row.qty, language)} {row.count_unit}</Text> },
                                        { title: t('stock.counts.orderVerb'), key: 'to_order', align: 'right', render: (_, row) => <Text strong style={{ fontSize: 13 }}>{formatQtyNumber(row.to_order, language)} {row.count_unit}</Text> },
                                    ]}
                                />
                            </div>
                        )}
                        {detail.uncounted.length > 0 && (
                            <Text type="warning" style={{ fontSize: 13 }}>{t('stock.counts.orderMissing')}</Text>
                        )}

                        {canReview && (() => {
                            const buttons = reviewButtonState(detail.count.status, detail.count.submitted_by === userId);
                            return (
                                <Space wrap>
                                    {buttons.canCorrect && (
                                        <Button
                                            type="primary"
                                            style={{ minHeight: 44 }}
                                            onClick={() => { onCorrect(detail.count); detailRequestRef.current += 1; setDetail(null); }}
                                        >
                                            {t('stock.counts.correct')}
                                        </Button>
                                    )}
                                    {buttons.canReview && (
                                        <Button style={{ minHeight: 44 }} onClick={() => { setAction({ count: detail.count, kind: 'revisar' }); setReason(''); }}>
                                            {t('stock.counts.review')}
                                        </Button>
                                    )}
                                    {buttons.canReopen && (
                                        <Button style={{ minHeight: 44 }} onClick={() => { setAction({ count: detail.count, kind: 'reabrir' }); setReason(''); }}>
                                            {t('stock.counts.reopen')}
                                        </Button>
                                    )}
                                    {buttons.canVoid && (
                                        <Button danger style={{ minHeight: 44 }} onClick={() => { setAction({ count: detail.count, kind: 'anular' }); setReason(''); }}>
                                            {t('stock.counts.void')}
                                        </Button>
                                    )}
                                    {detail.count.status === 'enviado' && detail.count.submitted_by === userId && (
                                        <Text type="warning" style={{ fontSize: 13 }}>{t('stock.counts.ownReview')}</Text>
                                    )}
                                </Space>
                            );
                        })()}
                    </Space>
                )}
            </Modal>

            <Modal
                maskClosable={false}
                open={action !== null}
                title={action ? t(REVIEW_ACTION_LABEL[action.kind as 'revisar' | 'reabrir' | 'anular']) : ''}
                onOk={() => void runAction()}
                onCancel={() => setAction(null)}
                okText={action ? t(REVIEW_ACTION_LABEL[action.kind as 'revisar' | 'reabrir' | 'anular']) : ''}
                okButtonProps={{ disabled: action?.kind !== 'revisar' && !reason.trim(), loading: acting }}
                cancelText={t('sales.history.close')}
            >
                <Text strong style={{ display: 'block', marginBottom: 6 }}>
                    {t('stock.counts.reason')}{action?.kind !== 'revisar' ? ' *' : ''}
                </Text>
                <Input.TextArea rows={3} value={reason} onChange={e => setReason(e.target.value)} maxLength={300} autoFocus />
            </Modal>
        </Space>
    );
};

// ---------------- Totales ----------------

export const TotalsTab: React.FC = () => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [counts, setCounts] = useState<StockCount[]>([]);
    const [countsError, setCountsError] = useState(false);
    const [selected, setSelected] = useState<string[]>([]);
    const [rows, setRows] = useState<StockCountTotalRow[]>([]);
    const [loading, setLoading] = useState(false);
    const [totalsError, setTotalsError] = useState(false);
    const requestRef = useRef(0);

    const loadCounts = useCallback(async () => {
        if (!clientId) return;
        setCountsError(false);
        try {
            const all = await getStockCounts(clientId);
            setCounts(all.filter(c => c.status === 'enviado' || c.status === 'revisado'));
        } catch (cause) {
            console.error(cause);
            setCounts([]);
            setCountsError(true);
        }
    }, [clientId]);

    useEffect(() => { void loadCounts(); }, [loadCounts]);

    const load = useCallback(async () => {
        const requestId = ++requestRef.current;
        if (selected.length === 0) { setRows([]); setTotalsError(false); return; }
        setLoading(true);
        setTotalsError(false);
        try {
            const result = await getStockCountTotals(selected);
            if (requestId !== requestRef.current) return;
            setRows(result);
        } catch (cause) {
            if (requestId !== requestRef.current) return;
            console.error(cause);
            message.error(t(stockCountError(cause).key));
            setRows([]);
            setTotalsError(true);
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [selected, t]);

    useEffect(() => { void load(); }, [load]);

    const noCostCount = useMemo(
        () => rows.filter(row => row.unit_cost === null || row.unit_cost === 0).length,
        [rows]
    );
    const total = useMemo(
        () => round2(rows.reduce((sum, row) => sum + (row.value ?? 0), 0)),
        [rows]
    );

    const columns: ColumnsType<StockCountTotalRow> = [
        { title: t('stock.totals.code'), key: 'code', render: (_, r) => <Text style={{ fontSize: 13 }}>{r.invu_code || '—'}</Text> },
        {
            title: t('stock.totals.product'), key: 'name', render: (_, r) => (
                <span>
                    <Text style={{ fontSize: 13 }}>{r.invu_name}</Text>
                    {r.is_subrecipe && <Tag style={{ marginLeft: 6 }}>{t('stock.totals.subrecipe')}</Tag>}
                    {r.invu_code === '' && <Tag color="default" style={{ marginLeft: 6 }}>{t('stock.totals.noInvu')}</Tag>}
                    {r.missing_presentations > 0 && (
                        <div><Text type="warning" style={{ fontSize: 13 }}>{formatTranslation(t('stock.totals.missingPresentations'), { count: r.missing_presentations })}</Text></div>
                    )}
                    {showMissingArea(r) && <div><Text type="warning" style={{ fontSize: 13 }}>{t('stock.totals.incomplete')}</Text></div>}
                </span>
            ),
        },
        { title: t('stock.totals.qty'), key: 'qty', align: 'right', render: (_, r) => <Text style={{ fontSize: 13 }}>{formatQtyNumber(r.invu_qty, language)} {r.invu_unit}</Text> },
        { title: t('stock.totals.areas'), key: 'areas', render: (_, r) => <Text style={{ fontSize: 13 }}>{r.areas}</Text> },
        {
            title: t('stock.totals.cost'), key: 'cost', align: 'right',
            render: (_, r) => (r.unit_cost === null || r.unit_cost === 0)
                ? <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.totals.noCost')}</Text>
                : <Text style={{ fontSize: 13 }}>{money(r.unit_cost, language)}</Text>,
        },
        {
            title: t('stock.totals.value'), key: 'value', align: 'right',
            // "Sin costo" solo si no hay costo; con costo y cantidad 0 el valor es ₡0.
            render: (_, r) => (r.unit_cost === null || r.unit_cost === 0)
                ? <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.totals.noCost')}</Text>
                : <Text strong style={{ fontSize: 13 }}>{money(r.value ?? 0, language)}</Text>,
        },
    ];

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Alert type="info" showIcon message={t('stock.totals.noWrite')} />
            {countsError && (
                <Alert
                    type="error"
                    showIcon
                    message={t('stock.counts.loadFail')}
                    action={(
                        <Button size="small" style={{ minHeight: 36 }} onClick={() => void loadCounts()}>
                            {t('payment.retry')}
                        </Button>
                    )}
                />
            )}
            <Select
                mode="multiple"
                value={selected}
                onChange={setSelected}
                placeholder={t('stock.totals.pick')}
                style={{ minWidth: 340, minHeight: 44 }}
                disabled={countsError}
                options={counts.map(c => {
                    const areaTaken = selected.some(id => id !== c.id && counts.find(x => x.id === id)?.area === c.area);
                    return {
                        value: c.id,
                        label: `${formatDateLabel(c.count_day, language)} · ${c.area} · ${t(`stock.status.${c.status}` as TranslationKey)}`,
                        disabled: areaTaken,
                    };
                })}
            />
            {selected.length > 0 && <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.totals.onePerArea')}</Text>}
            {countsError ? null : selected.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.totals.none')} />
            ) : totalsError ? (
                <Alert
                    type="error"
                    showIcon
                    message={t('stock.totals.loadFail')}
                    action={(
                        <Button size="small" style={{ minHeight: 36 }} onClick={() => void load()}>
                            {t('payment.retry')}
                        </Button>
                    )}
                />
            ) : (
                <>
                    <Table<StockCountTotalRow>
                        rowKey={(row, index) => totalRowKey(row, index ?? 0)}
                        size="small"
                        loading={loading}
                        columns={columns}
                        dataSource={rows}
                        pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true }}
                        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.totals.empty')} /> }}
                    />
                    <Space wrap>
                        <Text strong>{t('stock.totals.total')}: {money(total, language)}</Text>
                        {noCostCount > 0 && (
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {formatTranslation(t('stock.totals.noCostCount'), { count: noCostCount })}
                            </Text>
                        )}
                    </Space>
                </>
            )}
        </Space>
    );
};

// ---------------- Productos ----------------

interface ProductFormValues {
    area: CountArea;
    section: string;
    sort_order: number;
    name: string;
    count_unit: string;
    invu_code: string;
    invu_name: string;
    invu_unit: InvuUnit;
    factor: number;
    step: number;
    min_qty: number | null;
    max_qty: number | null;
    shared: boolean;
    count_last: boolean;
    active: boolean;
    note: string;
}

const emptyProduct = (area: CountArea): ProductFormValues => ({
    area,
    section: '',
    sort_order: 0,
    name: '',
    count_unit: '',
    invu_code: '',
    invu_name: '',
    invu_unit: 'Unidad',
    factor: 1,
    step: 1,
    min_qty: null,
    max_qty: null,
    shared: false,
    count_last: false,
    active: true,
    note: '',
});

const ProductsTab: React.FC = () => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [products, setProducts] = useState<CountProduct[]>([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState('');
    const [areaFilter, setAreaFilter] = useState<CountArea | ''>('');
    const [sectionFilter, setSectionFilter] = useState('');
    const [logOpen, setLogOpen] = useState(false);
    const [logArea, setLogArea] = useState<CountArea>('Cocina');
    const [logRows, setLogRows] = useState<CountProductLogEntry[]>([]);
    const [logLoading, setLogLoading] = useState(false);
    const [editing, setEditing] = useState<CountProduct | null>(null);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [form] = Form.useForm<ProductFormValues>();

    const load = useCallback(async () => {
        if (!clientId) return;
        setLoading(true);
        try {
            setProducts(await getCountProducts(clientId));
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        } finally {
            setLoading(false);
        }
    }, [clientId, t]);

    useEffect(() => { void load(); }, [load]);

    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return products.filter(p =>
            (!areaFilter || p.area === areaFilter)
            && (!sectionFilter || p.section === sectionFilter)
            && (!needle || p.name.toLowerCase().includes(needle) || p.invu_code.toLowerCase().includes(needle)));
    }, [products, query, areaFilter, sectionFilter]);

    const sectionOptions = useMemo(
        () => Array.from(new Set(products.map(p => p.section))).filter(Boolean).sort((a, b) => a.localeCompare(b)),
        [products]
    );

    const openLog = async (targetArea: CountArea) => {
        setLogOpen(true);
        setLogArea(targetArea);
        setLogLoading(true);
        try {
            setLogRows(await getCountProductLog(clientId, targetArea));
        } catch (cause) {
            console.error(cause);
            message.error(t(stockCountError(cause).key));
        } finally {
            setLogLoading(false);
        }
    };

    const openNew = () => {
        setEditing(null);
        form.setFieldsValue(emptyProduct('Cocina'));
        setDrawerOpen(true);
    };

    const openEdit = (product: CountProduct) => {
        setEditing(product);
        form.setFieldsValue({ ...product });
        setDrawerOpen(true);
    };

    const save = async () => {
        if (saving) return;
        let values: ProductFormValues;
        try {
            values = await form.validateFields();
        } catch {
            // Rechazo de la validación: el Form ya muestra los errores.
            return;
        }
        setSaving(true);
        try {
            const input: CountProductInput = {
                ...values,
                area: editing ? editing.area : values.area,
                sort_order: values.sort_order ?? 0,
                min_qty: values.min_qty ?? null,
                max_qty: values.max_qty ?? null,
            };
            if (editing) await updateCountProduct(editing.id, input);
            else await createCountProduct(clientId, input);
            message.success(t('stock.products.saved'));
            setDrawerOpen(false);
            setEditing(null);
            await load();
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        } finally {
            setSaving(false);
        }
    };

    const columns: ColumnsType<CountProduct> = [
        {
            title: t('stock.products.name'), key: 'name',
            render: (_, p) => (
                <span>
                    <Text style={{ fontSize: 13 }}>{p.name}</Text>
                    {p.parts && <Tag color="purple" style={{ marginLeft: 6 }}>{t('stock.products.mixture')}</Tag>}
                    {p.invu_code === '' && <Tag color="default" style={{ marginLeft: 6 }}>{t('stock.products.noCode')}</Tag>}
                </span>
            ),
        },
        { title: t('stock.counts.area'), key: 'area', render: (_, p) => <Text style={{ fontSize: 13 }}>{p.area}</Text> },
        { title: t('stock.products.section'), key: 'section', render: (_, p) => <Text style={{ fontSize: 13 }}>{p.section}</Text> },
        { title: t('stock.products.invuCode'), key: 'code', render: (_, p) => <Text style={{ fontSize: 13 }}>{p.invu_code || '—'}</Text> },
        { title: t('stock.products.factor'), key: 'factor', align: 'right', render: (_, p) => <Text style={{ fontSize: 13 }}>{p.factor}</Text> },
        {
            title: t('stock.products.active'), key: 'active',
            render: (_, p) => <Tag color={p.active ? 'green' : 'default'}>{p.active ? t('stock.products.active') : t('stock.products.inactive')}</Tag>,
        },
        { title: '', key: 'actions', render: (_, p) => <Button size="small" style={{ minHeight: 32 }} onClick={() => openEdit(p)}>{t('stock.products.edit')}</Button> },
    ];

    const label = (text: string) => <Text strong style={{ fontSize: 13 }}>{text}</Text>;

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Alert type="info" showIcon message={t('stock.products.factorHelp')} />
            <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.products.noDelete')}</Text>
            <Space wrap>
                <Input {...inputProps} value={query} onChange={e => setQuery(e.target.value)} placeholder={t('stock.products.search')} allowClear style={{ minWidth: 220, minHeight: 44 }} />
                <Select
                    value={areaFilter || undefined}
                    onChange={value => setAreaFilter((value ?? '') as CountArea | '')}
                    allowClear
                    placeholder={t('stock.products.filterArea')}
                    style={{ minWidth: 140, minHeight: 44 }}
                    options={AREAS.map(a => ({ value: a, label: a }))}
                />
                <Select
                    value={sectionFilter || undefined}
                    onChange={value => setSectionFilter(value ?? '')}
                    allowClear
                    showSearch
                    placeholder={t('stock.products.filterSection')}
                    style={{ minWidth: 180, minHeight: 44 }}
                    options={sectionOptions.map(s => ({ value: s, label: s }))}
                />
                <Button style={{ minHeight: 44 }} onClick={() => void openLog(areaFilter || 'Cocina')}>{t('stock.products.log')}</Button>
                <Button type="primary" icon={<PlusOutlined />} style={{ minHeight: 44 }} onClick={openNew}>{t('stock.products.add')}</Button>
            </Space>
            <Table<CountProduct>
                rowKey="id"
                size="small"
                loading={loading}
                columns={columns}
                dataSource={filtered}
                pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true }}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} /> }}
            />

            <Drawer
                maskClosable={false}
                open={drawerOpen}
                title={editing ? t('stock.products.edit') : t('stock.products.add')}
                width={520}
                onClose={() => { setDrawerOpen(false); setEditing(null); }}
                footer={(
                    <div style={{ textAlign: 'right' }}>
                        <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => void save()}>
                            {t('stock.products.save')}
                        </Button>
                    </div>
                )}
                destroyOnHidden
            >
                <Form form={form} layout="vertical" initialValues={emptyProduct('Cocina')}>
                    <Form.Item name="name" label={label(t('stock.products.name'))} rules={[{ required: true }]}>
                        <Input maxLength={160} />
                    </Form.Item>
                    <Form.Item name="area" label={label(t('stock.counts.area'))} extra={editing ? t('stock.products.areaLocked') : undefined}>
                        <Select disabled={Boolean(editing)} options={AREAS.map(a => ({ value: a, label: a }))} />
                    </Form.Item>
                    <Form.Item name="section" label={label(t('stock.products.section'))}>
                        <Input maxLength={80} />
                    </Form.Item>
                    <Form.Item name="count_unit" label={label(t('stock.products.countUnit'))} rules={[{ required: true }]}>
                        <Input maxLength={40} />
                    </Form.Item>
                    <Form.Item name="invu_code" label={label(t('stock.products.invuCode'))}>
                        <Input maxLength={60} />
                    </Form.Item>
                    <Form.Item name="invu_name" label={label(t('stock.products.invuName'))}>
                        <Input maxLength={160} />
                    </Form.Item>
                    <Form.Item name="invu_unit" label={label(t('stock.products.invuUnit'))}>
                        <Select options={INVU_UNITS.map(u => ({ value: u, label: u }))} />
                    </Form.Item>
                    <Form.Item
                        name="factor"
                        label={label(t('stock.products.factor'))}
                        rules={[{ required: true, type: 'number', min: 0.000001, message: t('stock.products.errFactor') }]}
                    >
                        <InputNumber min={0.000001} style={{ width: '100%' }} />
                    </Form.Item>
                    <Form.Item
                        name="step"
                        label={label(t('stock.products.step'))}
                        rules={[{ required: true, type: 'number', min: 0.000001, message: t('stock.products.errStep') }]}
                    >
                        <InputNumber min={0.000001} style={{ width: '100%' }} />
                    </Form.Item>
                    <Row gutter={8}>
                        <Col span={12}>
                            <Form.Item name="min_qty" label={label(t('stock.products.min'))}>
                                <InputNumber min={0} style={{ width: '100%' }} />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item
                                name="max_qty"
                                label={label(t('stock.products.max'))}
                                dependencies={['min_qty']}
                                rules={[{
                                    validator: (_, value) => {
                                        const min = form.getFieldValue('min_qty');
                                        if (value !== null && value !== undefined && min !== null && min !== undefined && value < min) {
                                            return Promise.reject(new Error(t('stock.products.errMaxMin')));
                                        }
                                        return Promise.resolve();
                                    },
                                }]}
                            >
                                <InputNumber min={0} style={{ width: '100%' }} />
                            </Form.Item>
                        </Col>
                    </Row>
                    <Form.Item name="sort_order" label={label(t('stock.products.sortOrder'))}>
                        <InputNumber style={{ width: '100%' }} />
                    </Form.Item>
                    <Space size={16} wrap>
                        <Space><Form.Item name="shared" valuePropName="checked" noStyle><Switch /></Form.Item><Text style={{ fontSize: 13 }}>{t('stock.products.shared')}</Text></Space>
                        <Space><Form.Item name="count_last" valuePropName="checked" noStyle><Switch /></Form.Item><Text style={{ fontSize: 13 }}>{t('stock.products.countLast')}</Text></Space>
                        <Space><Form.Item name="active" valuePropName="checked" noStyle><Switch /></Form.Item><Text style={{ fontSize: 13 }}>{t('stock.products.active')}</Text></Space>
                    </Space>
                </Form>
            </Drawer>

            <Modal
                maskClosable={false}
                open={logOpen}
                title={t('stock.products.log')}
                onCancel={() => setLogOpen(false)}
                footer={null}
                width={720}
            >
                <Select
                    value={logArea}
                    onChange={value => void openLog(value)}
                    style={{ minWidth: 160, minHeight: 44, marginBottom: 12 }}
                    options={AREAS.map(a => ({ value: a, label: a }))}
                />
                <Table<CountProductLogEntry>
                    rowKey="id"
                    size="small"
                    loading={logLoading}
                    dataSource={logRows}
                    pagination={{ pageSize: 10, size: 'small', hideOnSinglePage: true }}
                    locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.products.logEmpty')} /> }}
                    columns={[
                        { title: t('stock.products.logDate'), key: 'date', render: (_, row) => <Text style={{ fontSize: 13 }}>{formatDateLabel(row.changed_at, language)}</Text> },
                        { title: t('stock.products.logWho'), key: 'who', render: (_, row) => <Text style={{ fontSize: 13 }}>{row.changed_by_name || '—'}</Text> },
                        { title: t('stock.products.logProduct'), key: 'product', render: (_, row) => <Text style={{ fontSize: 13 }}>{row.product_name}</Text> },
                        { title: t('stock.products.logDetail'), key: 'detail', render: (_, row) => <Text style={{ fontSize: 13 }}>{row.detail}</Text> },
                        { title: t('stock.products.logReason'), key: 'reason', render: (_, row) => <Text style={{ fontSize: 13 }}>{row.reason || '—'}</Text> },
                    ]}
                />
            </Modal>
        </Space>
    );
};

export default StockCount;
