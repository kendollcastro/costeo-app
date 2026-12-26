import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Col,
    Empty,
    Input,
    InputNumber,
    Modal,
    Progress,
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
import type { ColumnsType } from 'antd/es/table';
import {
    MinusOutlined,
    PlusOutlined,
    SaveOutlined,
} from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import { formatDateLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import { round2 } from '../utils/currency';
import { countProgress, groupCountProducts } from '../domain/conteo/products';
import { parseCountQty, qtyState } from '../domain/conteo/qty';
import { formatOrderListText } from '../domain/conteo/order';
import { mergePending, type PendingChange } from '../domain/conteo/pending';
import {
    createCountProduct,
    deleteCountExtra,
    getCountExtras,
    getCountLines,
    getCountProducts,
    getOpenCount,
    getStockCountTotals,
    getStockCounts,
    getStockOrderList,
    reviewStockCount,
    saveCountExtra,
    saveCountLines,
    startStockCount,
    stockCountError,
    submitStockCount,
    updateCountProduct,
    type CountProductInput,
    type ReviewAction,
} from '../services/stockCounts';
import type {
    CountArea,
    CountProduct,
    InvuUnit,
    StockCount,
    StockCountExtra,
    StockCountStatus,
    StockCountTotalRow,
    StockOrderRow,
} from '../types';
import type { TranslationKey } from '../i18n/translations';

const { Title, Text } = Typography;

const AREAS: readonly CountArea[] = ['Cocina', 'Bar'];
const INVU_UNITS: readonly InvuUnit[] = ['Litros', 'Kilogramo', 'Unidad'];

const STATUS_TAG: Record<StockCountStatus, string> = {
    abierto: 'blue',
    enviado: 'orange',
    revisado: 'green',
    anulado: 'default',
};

const inputProps = { size: 'large' as const, style: { minHeight: 44 } };

const money = (value: number, language: 'en' | 'es') => formatMoney(value, 'crc', language);

const queueKey = (clientId: string, userId: string, countId: string): string =>
    `siwafood-stockcount|${clientId}|${userId}|${countId}`;

const areaLabel = (area: CountArea, t: (k: TranslationKey) => string): string =>
    area === 'Cocina' ? t('area.kitchen') : t('area.floor');

// ---------------- Página ----------------

const StockCount: React.FC = () => {
    const { t } = useLanguage();
    const { can } = useCan();

    const canView = can('stock.view');
    const canCount = can('stock.count');
    const canReview = can('stock.review');

    const [tab, setTab] = useState(canCount ? 'count' : 'counts');
    const [refreshKey, setRefreshKey] = useState(0);
    const bump = () => setRefreshKey(k => k + 1);

    const tabItems = [
        ...(canCount ? [{ key: 'count', label: t('stock.tab.count'), children: <CountTab key={refreshKey} onChanged={bump} /> }] : []),
        ...(canView ? [{ key: 'counts', label: t('stock.tab.counts'), children: <CountsTab key={refreshKey} canReview={canReview} onChanged={bump} /> }] : []),
        ...(canReview ? [{ key: 'totals', label: t('stock.tab.totals'), children: <TotalsTab key={refreshKey} /> }] : []),
        ...(canReview ? [{ key: 'products', label: t('stock.tab.products'), children: <ProductsTab key={refreshKey} /> }] : []),
    ];

    return (
        <div>
            <Title level={2} style={{ margin: 0 }}>{t('stock.title')}</Title>
            <Text type="secondary">{t('stock.subtitle')}</Text>
            <div style={{ marginTop: 8 }}>
                <Tabs activeKey={tab} onChange={setTab} items={tabItems} />
            </div>
        </div>
    );
};

// ---------------- Contar ----------------

const CountTab: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
    const { t } = useLanguage();
    const { activeClient } = useClient();
    const { session } = useAuth();
    const { role } = useCan();

    const clientId = activeClient?.id ?? '';
    const userId = session?.user.id ?? '';
    const lockedArea: CountArea | null = role === 'kitchen_lead' ? 'Cocina' : role === 'floor_lead' ? 'Bar' : null;

    const [area, setArea] = useState<CountArea>(lockedArea ?? 'Cocina');
    const [products, setProducts] = useState<CountProduct[]>([]);
    const [count, setCount] = useState<StockCount | null>(null);
    const [values, setValues] = useState<Map<string, number>>(new Map());
    const [, setPending] = useState<PendingChange[]>([]);
    const [extras, setExtras] = useState<StockCountExtra[]>([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState('');
    const [onlyUncounted, setOnlyUncounted] = useState(false);
    const [status, setStatus] = useState<'saved' | 'saving' | 'offline'>('saved');
    const [extraOpen, setExtraOpen] = useState(false);
    const [extraDraft, setExtraDraft] = useState({ name: '', unit: '', qty: '', note: '' });
    const [missingOpen, setMissingOpen] = useState<{ ids: string[]; submitting: boolean } | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const pendingRef = useRef<PendingChange[]>([]);
    const saveTimer = useRef<number | null>(null);
    const flushingRef = useRef(false);

    const persistQueue = useCallback((next: PendingChange[]) => {
        if (!clientId || !userId || !count) return;
        try {
            const key = queueKey(clientId, userId, count.id);
            if (next.length === 0) localStorage.removeItem(key);
            else localStorage.setItem(key, JSON.stringify(next));
        } catch { /* localStorage no disponible */ }
    }, [clientId, userId, count]);

    const readQueue = useCallback((countId: string): PendingChange[] => {
        try {
            const raw = localStorage.getItem(queueKey(clientId, userId, countId));
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed as PendingChange[] : [];
        } catch {
            return [];
        }
    }, [clientId, userId]);

    // Carga inicial: productos del área, conteo abierto y sus líneas.
    const load = useCallback(async () => {
        if (!clientId) return;
        setLoading(true);
        try {
            const [allProducts, open] = await Promise.all([
                getCountProducts(clientId, area),
                getOpenCount(clientId, area),
            ]);
            setProducts(allProducts);
            setCount(open);
            if (open) {
                const [lines, extrasRows] = await Promise.all([
                    getCountLines(open.id),
                    getCountExtras(open.id),
                ]);
                const base = new Map<string, number>();
                lines.forEach(line => base.set(line.product_id, line.qty));
                // La cola local gana sobre lo del servidor (cambios sin guardar).
                const queued = readQueue(open.id);
                for (const change of queued) {
                    if (change.qty === null) base.delete(change.product_id);
                    else base.set(change.product_id, change.qty);
                }
                setValues(base);
                setPending(queued);
                pendingRef.current = queued;
                setExtras(extrasRows);
            } else {
                setValues(new Map());
                setPending([]);
                pendingRef.current = [];
                setExtras([]);
            }
            setStatus('saved');
        } catch (cause) {
            console.error(cause);
            message.error(t('stock.errors.generic'));
        } finally {
            setLoading(false);
        }
    }, [clientId, area, readQueue, t]);

    useEffect(() => {
        void load();
    }, [load]);

    const flush = useCallback(async () => {
        if (flushingRef.current) return;
        const batch = pendingRef.current;
        if (!count || batch.length === 0) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setStatus('offline');
            return;
        }
        flushingRef.current = true;
        setStatus('saving');
        try {
            await saveCountLines(count.id, batch.map(change => ({
                product_id: change.product_id,
                qty: change.qty,
                counted_at: change.counted_at,
            })));
            // Se quitan de la cola solo los que se enviaron con ese mismo valor:
            // un valor más nuevo que haya llegado mientras tanto se conserva.
            const sent = new Map(batch.map(change => [change.product_id, change.qty]));
            const remaining = pendingRef.current.filter(change => {
                const sentQty = sent.get(change.product_id);
                return !(sent.has(change.product_id) && sentQty === change.qty);
            });
            pendingRef.current = remaining;
            setPending(remaining);
            persistQueue(remaining);
            setStatus('saved');
        } catch (cause) {
            console.error(cause);
            setStatus('offline');
            // La cola queda en memoria y en localStorage para reintentar.
        } finally {
            flushingRef.current = false;
        }
    }, [count, persistQueue]);

    const scheduleFlush = useCallback((next: PendingChange[]) => {
        pendingRef.current = next;
        setPending(next);
        persistQueue(next);
        if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => { void flush(); }, 1000);
    }, [flush, persistQueue]);

    // Reintento al volver la conexión y al reabrir.
    useEffect(() => {
        const retry = () => { void flush(); };
        window.addEventListener('online', retry);
        return () => window.removeEventListener('online', retry);
    }, [flush]);

    const setProductQty = (productId: string, qty: number | null) => {
        if (!count) return;
        setValues(prev => {
            const next = new Map(prev);
            if (qty === null) next.delete(productId);
            else next.set(productId, qty);
            return next;
        });
        const change: PendingChange = { product_id: productId, qty, counted_at: new Date().toISOString() };
        scheduleFlush(mergePending(pendingRef.current, [change]));
    };

    const countedIds = useMemo(() => new Set(values.keys()), [values]);
    const progress = useMemo(() => countProgress(products, countedIds), [products, countedIds]);
    const groups = useMemo(() => groupCountProducts(products, t('stock.products.countLast')), [products, t]);

    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return groups.map(group => ({
            ...group,
            products: group.products.filter(product => {
                if (onlyUncounted && values.has(product.id)) return false;
                if (needle && !product.name.toLowerCase().includes(needle)) return false;
                return true;
            }),
        })).filter(group => group.products.length > 0);
    }, [groups, query, onlyUncounted, values]);

    const handleStart = async () => {
        if (!clientId) return;
        try {
            const id = await startStockCount(clientId, area);
            await load();
            if (id) message.success(t('stock.continue'));
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        }
    };

    const handleAddExtra = async () => {
        if (!count) return;
        const parsed = parseCountQty(extraDraft.qty);
        if (!extraDraft.name.trim() || !extraDraft.unit.trim() || parsed.status !== 'ok') return;
        try {
            await saveCountExtra(count.id, extraDraft.name, extraDraft.unit, parsed.value, extraDraft.note);
            message.success(t('stock.extra.saved'));
            setExtraDraft({ name: '', unit: '', qty: '', note: '' });
            setExtraOpen(false);
            setExtras(await getCountExtras(count.id));
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        }
    };

    const handleDeleteExtra = async (id: string) => {
        try {
            await deleteCountExtra(id);
            if (count) setExtras(await getCountExtras(count.id));
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        }
    };

    const missingProducts = useMemo(
        () => products.filter(product => product.active && !values.has(product.id)),
        [products, values]
    );

    const doSubmit = async (allowMissing: boolean) => {
        if (!count) return;
        setSubmitting(true);
        try {
            const missing = await submitStockCount(count.id, allowMissing);
            message.success(t('stock.submitted'));
            if (missing > 0) message.info(formatTranslation(t('stock.errors.missing'), { count: missing }));
            pendingRef.current = [];
            persistQueue([]);
            setCount(null);
            setValues(new Map());
            onChanged();
        } catch (cause) {
            const info = stockCountError(cause);
            if (info.key === 'stock.errors.missing') {
                setMissingOpen({ ids: missingProducts.map(product => product.id), submitting: false });
            } else {
                message.error(t(info.key));
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleSubmit = async () => {
        if (!count) return;
        // Primero vaciar la cola; si queda algo sin guardar, no se deja enviar.
        await flush();
        if (pendingRef.current.length > 0) {
            message.warning(t('stock.submitPending'));
            return;
        }
        const anyLine = values.size > 0;
        if (!anyLine) {
            message.warning(t('stock.submitEmpty'));
            return;
        }
        if (missingProducts.length > 0) {
            setMissingOpen({ ids: missingProducts.map(product => product.id), submitting: false });
            return;
        }
        await doSubmit(false);
    };

    const missingNames = useMemo(() => {
        if (!missingOpen) return [];
        const set = new Set(missingOpen.ids);
        return products.filter(product => set.has(product.id)).map(product => product.name);
    }, [missingOpen, products]);

    if (loading) {
        return <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}><Spin size="large" /></div>;
    }

    const statusLabel = status === 'saving'
        ? t('stock.save.saving')
        : status === 'offline'
            ? t('stock.save.offline')
            : t('stock.save.saved');

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Space wrap>
                {!lockedArea && (
                    <Select
                        value={area}
                        onChange={value => { setArea(value); }}
                        style={{ minWidth: 160, minHeight: 44 }}
                        aria-label={t('stock.area.label')}
                        options={AREAS.map(a => ({ value: a, label: areaLabel(a, t) }))}
                    />
                )}
                {!count && (
                    <Button type="primary" icon={<PlusOutlined />} style={{ minHeight: 48 }} onClick={() => void handleStart()}>
                        {t('stock.start')}
                    </Button>
                )}
                {count && (
                    <>
                        <Button icon={<SaveOutlined />} style={{ minHeight: 48 }} loading={status === 'saving'} onClick={() => void flush()}>
                            {t('stock.saveNow')}
                        </Button>
                        <Button type="primary" loading={submitting} style={{ minHeight: 48 }} onClick={() => void handleSubmit()}>
                            {t('stock.submit')}
                        </Button>
                        <Text type="secondary" style={{ fontSize: 13 }}>{statusLabel}</Text>
                    </>
                )}
            </Space>

            {count && (
                <div style={{ position: 'sticky', top: 0, zIndex: 5, background: 'var(--ant-color-bg-container, #fff)', padding: '8px 0' }}>
                    <Progress
                        percent={progress.percent}
                        format={() => formatTranslation(t('stock.countProgress'), { counted: progress.counted, total: progress.total })}
                    />
                </div>
            )}

            {!count ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.start')} />
            ) : (
                <>
                    <Space wrap>
                        <Input
                            value={query}
                            onChange={e => setQuery(e.target.value)}
                            placeholder={t('stock.search')}
                            allowClear
                            style={{ minWidth: 200, minHeight: 44 }}
                        />
                        <Space>
                            <Switch checked={onlyUncounted} onChange={setOnlyUncounted} />
                            <Text style={{ fontSize: 13 }}>{t('stock.onlyUncounted')}</Text>
                        </Space>
                        <Button style={{ minHeight: 44 }} onClick={() => setExtraOpen(true)}>
                            {t('stock.extra.title')}
                        </Button>
                    </Space>

                    {extras.length > 0 && (
                        <Card size="small" title={t('stock.extra.list')}>
                            <Space direction="vertical" size={4} style={{ width: '100%' }}>
                                {extras.map(extra => (
                                    <div key={extra.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                        <Text style={{ fontSize: 13 }}>{extra.name} · {extra.qty} {extra.unit}</Text>
                                        <Button size="small" danger style={{ minHeight: 32 }} onClick={() => void handleDeleteExtra(extra.id)}>
                                            {t('stock.extra.delete')}
                                        </Button>
                                    </div>
                                ))}
                            </Space>
                        </Card>
                    )}

                    {filtered.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} />
                    ) : filtered.map(group => (
                        <div key={group.key}>
                            <Text strong style={{ display: 'block', fontSize: 14, margin: '8px 0' }}>{group.section}</Text>
                            <Space direction="vertical" size={8} style={{ width: '100%' }}>
                                {group.products.map(product => (
                                    <ProductRow
                                        key={product.id}
                                        product={product}
                                        qty={values.has(product.id) ? values.get(product.id)! : null}
                                        onChange={qty => setProductQty(product.id, qty)}
                                    />
                                ))}
                            </Space>
                        </div>
                    ))}
                </>
            )}

            <Modal
                open={extraOpen}
                title={t('stock.extra.title')}
                onOk={() => void handleAddExtra()}
                onCancel={() => setExtraOpen(false)}
                okText={t('stock.extra.add')}
                cancelText={t('sales.history.close')}
            >
                <Space direction="vertical" size={10} style={{ width: '100%' }}>
                    <Input {...inputProps} value={extraDraft.name} onChange={e => setExtraDraft(p => ({ ...p, name: e.target.value }))} placeholder={t('stock.extra.name')} maxLength={160} />
                    <Input {...inputProps} value={extraDraft.unit} onChange={e => setExtraDraft(p => ({ ...p, unit: e.target.value }))} placeholder={t('stock.extra.unit')} maxLength={40} />
                    <Input {...inputProps} value={extraDraft.qty} onChange={e => setExtraDraft(p => ({ ...p, qty: e.target.value }))} placeholder={t('stock.extra.qty')} />
                    <Input {...inputProps} value={extraDraft.note} onChange={e => setExtraDraft(p => ({ ...p, note: e.target.value }))} placeholder={t('stock.extra.note')} maxLength={300} />
                </Space>
            </Modal>

            <Modal
                open={missingOpen !== null}
                title={t('stock.missingTitle')}
                onOk={() => { setMissingOpen(m => (m ? { ...m, submitting: true } : m)); void doSubmit(true); }}
                onCancel={() => setMissingOpen(null)}
                okText={t('stock.submit')}
                okButtonProps={{ loading: submitting }}
                cancelText={t('sales.history.close')}
            >
                <Space direction="vertical" size={6} style={{ width: '100%' }}>
                    <Text>{formatTranslation(t('stock.submitMissing'), { count: missingNames.length })}</Text>
                    {missingNames.map(name => <Text key={name} type="secondary" style={{ fontSize: 13 }}>• {name}</Text>)}
                </Space>
            </Modal>
        </Space>
    );
};

// ---------------- Fila de producto ----------------

const ProductRow: React.FC<{
    product: CountProduct;
    qty: number | null;
    onChange: (qty: number | null) => void;
}> = ({ product, qty, onChange }) => {
    const { t } = useLanguage();
    // El texto del campo sigue al valor; los botones de −/+/"No hay"/"Sin contar"
    // lo actualizan a la par (sin efecto que re-sincronice).
    const [text, setText] = useState(qty === null ? '' : String(qty));
    const [invalid, setInvalid] = useState(false);

    const state = qtyState(qty, product.min_qty, product.max_qty);
    const color = state === 'low' ? '#DC2626' : state === 'high' ? '#D97706' : state === 'empty' ? '#6B7280' : '#111827';

    const commit = (raw: string) => {
        const parsed = parseCountQty(raw);
        if (parsed.status === 'empty') {
            setInvalid(false);
            onChange(null);
            return;
        }
        if (parsed.status === 'invalid') {
            setInvalid(true);
            return;
        }
        setInvalid(false);
        setText(String(parsed.value));
        onChange(parsed.value);
    };

    const bump = (delta: number) => {
        const base = qty ?? 0;
        const next = round2(Math.max(0, base + delta * product.step));
        setText(String(next));
        setInvalid(false);
        onChange(next);
    };

    return (
        <Card size="small" style={{ borderRadius: 10 }}>
            <Row gutter={[8, 8]} align="middle">
                <Col xs={24} md={10}>
                    <Text strong style={{ fontSize: 14 }}>{product.name}</Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            {product.invu_code ? `${product.invu_code} · ` : ''}{product.count_unit}
                            {product.note ? ` · ${product.note}` : ''}
                        </Text>
                    </div>
                </Col>
                <Col xs={24} md={8}>
                    <Space.Compact>
                        <Button style={{ minWidth: 44, minHeight: 44 }} icon={<MinusOutlined />} onClick={() => bump(-1)} aria-label="-" />
                        <Input
                            value={text}
                            onChange={e => { setText(e.target.value); }}
                            onBlur={() => commit(text)}
                            onPressEnter={() => commit(text)}
                            style={{ width: 96, minHeight: 44, textAlign: 'center', color, borderColor: invalid ? '#DC2626' : undefined }}
                            inputMode="decimal"
                            aria-label={product.name}
                        />
                        <Button style={{ minWidth: 44, minHeight: 44 }} icon={<PlusOutlined />} onClick={() => bump(1)} aria-label="+" />
                    </Space.Compact>
                    {invalid && (
                        <div><Text type="danger" style={{ fontSize: 12 }}>{t('stock.errors.lines')}</Text></div>
                    )}
                </Col>
                <Col xs={24} md={6} style={{ textAlign: 'right' }}>
                    <Space wrap size={[6, 6]}>
                        <Tag color={state === 'low' ? 'red' : state === 'high' ? 'orange' : state === 'empty' ? 'default' : 'green'}>
                            {qty === null ? t('stock.uncounted') : `${qty} ${product.count_unit}`}
                        </Tag>
                        <Button size="small" style={{ minHeight: 36 }} onClick={() => { setText('0'); setInvalid(false); onChange(0); }}>{t('stock.noItem')}</Button>
                        {qty !== null && (
                            <Button size="small" style={{ minHeight: 36 }} onClick={() => { setText(''); setInvalid(false); onChange(null); }}>{t('stock.clearCount')}</Button>
                        )}
                    </Space>
                </Col>
            </Row>
        </Card>
    );
};

// ---------------- Conteos ----------------

const CountsTab: React.FC<{ canReview: boolean; onChanged: () => void }> = ({ canReview, onChanged }) => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const { session } = useAuth();

    const clientId = activeClient?.id ?? '';
    const userId = session?.user.id ?? '';

    const [counts, setCounts] = useState<StockCount[]>([]);
    const [loading, setLoading] = useState(true);
    const [detail, setDetail] = useState<StockCount | null>(null);
    const [lines, setLines] = useState<{ product_id: string; qty: number; invu_qty: number; name: string; count_unit: string }[]>([]);
    const [orderRows, setOrderRows] = useState<StockOrderRow[]>([]);
    const [productsById, setProductsById] = useState<Map<string, CountProduct>>(new Map());
    const [action, setAction] = useState<{ count: StockCount; kind: ReviewAction | 'correct' } | null>(null);
    const [reason, setReason] = useState('');
    const [acting, setActing] = useState(false);

    const load = useCallback(async () => {
        if (!clientId) return;
        setLoading(true);
        try {
            const [rows, allProducts] = await Promise.all([getStockCounts(clientId), getCountProducts(clientId)]);
            setCounts(rows);
            setProductsById(new Map(allProducts.map(p => [p.id, p])));
        } catch (cause) {
            console.error(cause);
            message.error(t('stock.errors.generic'));
        } finally {
            setLoading(false);
        }
    }, [clientId, t]);

    useEffect(() => { void load(); }, [load]);

    const openDetail = async (count: StockCount) => {
        setDetail(count);
        try {
            const [lineRows, order] = await Promise.all([
                getCountLines(count.id),
                getStockOrderList(count.id).catch(() => [] as StockOrderRow[]),
            ]);
            setLines(lineRows.map(line => {
                const product = productsById.get(line.product_id);
                return {
                    product_id: line.product_id,
                    qty: line.qty,
                    invu_qty: line.invu_qty,
                    name: product?.name ?? line.product_id,
                    count_unit: product?.count_unit ?? '',
                };
            }));
            setOrderRows(order);
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        }
    };

    const runAction = async () => {
        if (!action) return;
        const needsReason = action.kind !== 'revisar';
        if (needsReason && !reason.trim()) return;
        setActing(true);
        try {
            await reviewStockCount(action.count.id, action.kind as ReviewAction, reason.trim());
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

    const copyOrder = async (count: StockCount) => {
        try {
            const rows = detail?.id === count.id ? orderRows : await getStockOrderList(count.id);
            await navigator.clipboard.writeText(formatOrderListText(rows, {
                title: t('stock.counts.orderList'),
                orderVerb: t('stock.counts.orderVerb'),
            }));
            message.success(t('stock.counts.copied'));
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        }
    };

    const columns: ColumnsType<StockCount> = [
        { title: t('stock.counts.day'), key: 'day', render: (_, c) => <Text style={{ fontSize: 13 }}>{formatDateLabel(c.count_day, language)}</Text> },
        { title: t('stock.counts.area'), key: 'area', render: (_, c) => <Text style={{ fontSize: 13 }}>{areaLabel(c.area, t)}</Text> },
        { title: t('stock.counts.status'), key: 'status', render: (_, c) => <Tag color={STATUS_TAG[c.status]}>{t(`stock.status.${c.status}` as TranslationKey)}</Tag> },
        { title: t('stock.counts.submittedBy'), key: 'submitted', render: (_, c) => <Text style={{ fontSize: 13 }}>{c.submitted_by_name || '—'}</Text> },
        { title: t('stock.counts.missing'), key: 'missing', align: 'right', render: (_, c) => <Text style={{ fontSize: 13 }}>{c.missing}</Text> },
        {
            title: '', key: 'actions', render: (_, c) => (
                <Button size="small" style={{ minHeight: 32 }} onClick={() => void openDetail(c)}>{t('stock.counts.detail')}</Button>
            ),
        },
    ];

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Table<StockCount>
                rowKey="id"
                size="small"
                loading={loading}
                columns={columns}
                dataSource={counts}
                pagination={{ pageSize: 12, size: 'small', hideOnSinglePage: true }}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.counts.empty')} /> }}
            />

            <Modal
                open={detail !== null}
                title={detail ? `${formatDateLabel(detail.count_day, language)} · ${areaLabel(detail.area, t)}` : ''}
                footer={null}
                width={720}
                onCancel={() => setDetail(null)}
                destroyOnHidden
            >
                {detail && (
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                        <Space wrap>
                            <Tag color={STATUS_TAG[detail.status]}>{t(`stock.status.${detail.status}` as TranslationKey)}</Tag>
                            <Text type="secondary" style={{ fontSize: 12 }}>{t('stock.counts.submittedBy')}: {detail.submitted_by_name || '—'}</Text>
                            <Text type="secondary" style={{ fontSize: 12 }}>{t('stock.counts.missing')}: {detail.missing}</Text>
                            <Button size="small" style={{ minHeight: 32 }} onClick={() => void copyOrder(detail)}>{t('stock.counts.copy')}</Button>
                        </Space>

                        {detail.log && (
                            <Card size="small" title={t('stock.counts.log')}>
                                {detail.log.split('\n').map((line, index) => (
                                    <div key={index}><Text style={{ fontSize: 12 }}>{line}</Text></div>
                                ))}
                            </Card>
                        )}

                        {lines.length === 0 ? (
                            <Text type="secondary">{t('stock.counts.emptyLines')}</Text>
                        ) : (
                            <Table
                                rowKey="product_id"
                                size="small"
                                pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true }}
                                dataSource={lines}
                                columns={[
                                    { title: t('stock.counts.counted'), key: 'name', render: (_, row) => <Text style={{ fontSize: 13 }}>{row.name}</Text> },
                                    { title: t('stock.counts.invu'), key: 'invu', align: 'right', render: (_, row) => <Text style={{ fontSize: 13 }}>{row.qty} {row.count_unit} → {row.invu_qty}</Text> },
                                ]}
                            />
                        )}

                        {canReview && (
                            <Space wrap>
                                {detail.status === 'enviado' && (
                                    <Button
                                        type="primary"
                                        disabled={detail.submitted_by === userId}
                                        style={{ minHeight: 44 }}
                                        onClick={() => { setAction({ count: detail, kind: 'revisar' }); setReason(''); }}
                                    >
                                        {t('stock.counts.review')}
                                    </Button>
                                )}
                                {(detail.status === 'enviado' || detail.status === 'revisado') && (
                                    <>
                                        <Button style={{ minHeight: 44 }} onClick={() => { setAction({ count: detail, kind: 'correct' }); setReason(''); }}>
                                            {t('stock.counts.correct')}
                                        </Button>
                                        <Button style={{ minHeight: 44 }} onClick={() => { setAction({ count: detail, kind: 'reabrir' }); setReason(''); }}>
                                            {t('stock.counts.reopen')}
                                        </Button>
                                    </>
                                )}
                                {detail.status !== 'anulado' && (
                                    <Button danger style={{ minHeight: 44 }} onClick={() => { setAction({ count: detail, kind: 'anular' }); setReason(''); }}>
                                        {t('stock.counts.void')}
                                    </Button>
                                )}
                                {detail.status === 'enviado' && detail.submitted_by === userId && (
                                    <Text type="warning" style={{ fontSize: 13 }}>{t('stock.counts.ownReview')}</Text>
                                )}
                            </Space>
                        )}
                    </Space>
                )}
            </Modal>

            <Modal
                open={action !== null}
                title={action?.kind === 'correct' ? t('stock.counts.correct') : t(`stock.counts.${action?.kind}` as TranslationKey)}
                onOk={() => void runAction()}
                onCancel={() => setAction(null)}
                okText={action?.kind === 'correct' ? t('stock.counts.correcting') : t('stock.counts.review')}
                okButtonProps={{ disabled: action?.kind !== 'revisar' && !reason.trim(), loading: acting }}
                cancelText={t('sales.history.close')}
            >
                <Text strong style={{ display: 'block', marginBottom: 6 }}>{t('stock.counts.reason')} *</Text>
                <Input.TextArea rows={3} value={reason} onChange={e => setReason(e.target.value)} maxLength={300} autoFocus />
            </Modal>
        </Space>
    );
};

// ---------------- Totales ----------------

const TotalsTab: React.FC = () => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [counts, setCounts] = useState<StockCount[]>([]);
    const [selected, setSelected] = useState<string[]>([]);
    const [rows, setRows] = useState<StockCountTotalRow[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!clientId) return;
        void getStockCounts(clientId).then(setCounts).catch(() => setCounts([]));
    }, [clientId]);

    const load = useCallback(async () => {
        if (selected.length === 0) { setRows([]); return; }
        setLoading(true);
        try {
            setRows(await getStockCountTotals(selected));
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
            setRows([]);
        } finally {
            setLoading(false);
        }
    }, [selected, t]);

    useEffect(() => { void load(); }, [load]);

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
                    {r.incomplete && <div><Text type="warning" style={{ fontSize: 12 }}>{t('stock.totals.incomplete')}</Text></div>}
                </span>
            ),
        },
        { title: t('stock.totals.qty'), key: 'qty', align: 'right', render: (_, r) => <Text style={{ fontSize: 13 }}>{r.invu_qty} {r.invu_unit}</Text> },
        { title: t('stock.totals.areas'), key: 'areas', render: (_, r) => <Text style={{ fontSize: 13 }}>{r.areas}</Text> },
        {
            title: t('stock.totals.cost'), key: 'cost', align: 'right',
            render: (_, r) => r.unit_cost === null
                ? <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.totals.noCost')}</Text>
                : <Text style={{ fontSize: 13 }}>{money(r.unit_cost, language)}</Text>,
        },
        {
            title: t('stock.totals.value'), key: 'value', align: 'right',
            render: (_, r) => r.value === null
                ? <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.totals.noCost')}</Text>
                : <Text strong style={{ fontSize: 13 }}>{money(r.value, language)}</Text>,
        },
    ];

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Alert type="info" showIcon message={t('stock.totals.noWrite')} />
            <Select
                mode="multiple"
                value={selected}
                onChange={setSelected}
                placeholder={t('stock.totals.pick')}
                style={{ minWidth: 320, minHeight: 44 }}
                options={counts.map(c => ({
                    value: c.id,
                    label: `${formatDateLabel(c.count_day, language)} · ${areaLabel(c.area, t)} · ${t(`stock.status.${c.status}` as TranslationKey)}`,
                }))}
            />
            {selected.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.totals.none')} />
            ) : (
                <>
                    <Table<StockCountTotalRow>
                        rowKey="invu_code"
                        size="small"
                        loading={loading}
                        columns={columns}
                        dataSource={rows}
                        pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true }}
                        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.totals.empty')} /> }}
                    />
                    <Text strong>{t('stock.totals.total')}: {money(total, language)}</Text>
                </>
            )}
        </Space>
    );
};

// ---------------- Productos ----------------

const emptyProduct = (area: CountArea): CountProductInput => ({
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
    const { t } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [products, setProducts] = useState<CountProduct[]>([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState('');
    const [editing, setEditing] = useState<CountProduct | null>(null);
    const [draft, setDraft] = useState<CountProductInput>(emptyProduct('Cocina'));
    const [saving, setSaving] = useState(false);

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
        return products.filter(p => !needle || p.name.toLowerCase().includes(needle) || p.invu_code.toLowerCase().includes(needle));
    }, [products, query]);

    const openNew = () => {
        setEditing(null);
        setDraft(emptyProduct('Cocina'));
    };

    const openEdit = (product: CountProduct) => {
        setEditing(product);
        setDraft({
            area: product.area, section: product.section, sort_order: product.sort_order, name: product.name,
            count_unit: product.count_unit, invu_code: product.invu_code, invu_name: product.invu_name,
            invu_unit: product.invu_unit, factor: product.factor, step: product.step, min_qty: product.min_qty,
            max_qty: product.max_qty, shared: product.shared, count_last: product.count_last, active: product.active, note: product.note,
        });
    };

    const save = async () => {
        if (!draft.name.trim() || !draft.count_unit.trim() || draft.factor <= 0 || saving) return;
        setSaving(true);
        try {
            if (editing) await updateCountProduct(editing.id, draft);
            else await createCountProduct(clientId, draft);
            message.success(t('stock.products.saved'));
            setEditing(null);
            setDraft(emptyProduct('Cocina'));
            await load();
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        } finally {
            setSaving(false);
        }
    };

    const columns: ColumnsType<CountProduct> = [
        { title: t('stock.products.name'), key: 'name', render: (_, p) => <Text style={{ fontSize: 13 }}>{p.name}</Text> },
        { title: t('stock.counts.area'), key: 'area', render: (_, p) => <Text style={{ fontSize: 13 }}>{areaLabel(p.area, t)}</Text> },
        { title: t('stock.products.section'), key: 'section', render: (_, p) => <Text style={{ fontSize: 13 }}>{p.section}</Text> },
        { title: t('stock.products.invuCode'), key: 'code', render: (_, p) => <Text style={{ fontSize: 13 }}>{p.invu_code || '—'}</Text> },
        { title: t('stock.products.factor'), key: 'factor', align: 'right', render: (_, p) => <Text style={{ fontSize: 13 }}>{p.factor}</Text> },
        {
            title: t('stock.products.active'), key: 'active', render: (_, p) => (
                <Tag color={p.active ? 'green' : 'default'}>{p.active ? t('stock.products.active') : t('stock.products.inactive')}</Tag>
            ),
        },
        { title: '', key: 'actions', render: (_, p) => <Button size="small" style={{ minHeight: 32 }} onClick={() => openEdit(p)}>{t('stock.products.edit')}</Button> },
    ];

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Alert type="info" showIcon message={t('stock.products.factorHelp')} />
            <Text type="secondary" style={{ fontSize: 12 }}>{t('stock.products.noDelete')}</Text>
            <Row gutter={[12, 12]}>
                <Col xs={24} md={18}>
                    <Row gutter={[8, 8]}>
                        <Col xs={12} md={8}><Input {...inputProps} value={draft.name} onChange={e => setDraft(p => ({ ...p, name: e.target.value }))} placeholder={t('stock.products.name')} maxLength={160} /></Col>
                        <Col xs={12} md={4}>
                            <Select value={draft.area} onChange={v => setDraft(p => ({ ...p, area: v }))} style={{ width: '100%', minHeight: 44 }} options={AREAS.map(a => ({ value: a, label: areaLabel(a, t) }))} />
                        </Col>
                        <Col xs={12} md={6}><Input {...inputProps} value={draft.section} onChange={e => setDraft(p => ({ ...p, section: e.target.value }))} placeholder={t('stock.products.section')} maxLength={80} /></Col>
                        <Col xs={12} md={6}><Input {...inputProps} value={draft.count_unit} onChange={e => setDraft(p => ({ ...p, count_unit: e.target.value }))} placeholder={t('stock.products.countUnit')} maxLength={40} /></Col>
                        <Col xs={12} md={8}><Input {...inputProps} value={draft.invu_code} onChange={e => setDraft(p => ({ ...p, invu_code: e.target.value }))} placeholder={t('stock.products.invuCode')} maxLength={60} /></Col>
                        <Col xs={12} md={8}><Input {...inputProps} value={draft.invu_name} onChange={e => setDraft(p => ({ ...p, invu_name: e.target.value }))} placeholder={t('stock.products.invuName')} maxLength={160} /></Col>
                        <Col xs={12} md={8}>
                            <Select value={draft.invu_unit} onChange={v => setDraft(p => ({ ...p, invu_unit: v }))} style={{ width: '100%', minHeight: 44 }} options={INVU_UNITS.map(u => ({ value: u, label: u }))} />
                        </Col>
                        <Col xs={8} md={4}><InputNumber {...inputProps} style={{ width: '100%', minHeight: 44 }} value={draft.factor} onChange={v => setDraft(p => ({ ...p, factor: v ?? 0 }))} placeholder={t('stock.products.factor')} min={0} /></Col>
                        <Col xs={8} md={4}><InputNumber {...inputProps} style={{ width: '100%', minHeight: 44 }} value={draft.step} onChange={v => setDraft(p => ({ ...p, step: v ?? 1 }))} placeholder={t('stock.products.step')} min={0} /></Col>
                        <Col xs={8} md={4}><InputNumber {...inputProps} style={{ width: '100%', minHeight: 44 }} value={draft.min_qty} onChange={v => setDraft(p => ({ ...p, min_qty: v }))} placeholder={t('stock.products.min')} min={0} /></Col>
                        <Col xs={8} md={4}><InputNumber {...inputProps} style={{ width: '100%', minHeight: 44 }} value={draft.max_qty} onChange={v => setDraft(p => ({ ...p, max_qty: v }))} placeholder={t('stock.products.max')} min={0} /></Col>
                        <Col xs={8} md={4}><InputNumber {...inputProps} style={{ width: '100%', minHeight: 44 }} value={draft.sort_order} onChange={v => setDraft(p => ({ ...p, sort_order: v ?? 0 }))} placeholder={t('stock.products.sortOrder')} /></Col>
                        <Col xs={24} md={12}>
                            <Space wrap>
                                <Switch checked={draft.shared} onChange={v => setDraft(p => ({ ...p, shared: v }))} /> <Text style={{ fontSize: 13 }}>{t('stock.products.shared')}</Text>
                                <Switch checked={draft.count_last} onChange={v => setDraft(p => ({ ...p, count_last: v }))} /> <Text style={{ fontSize: 13 }}>{t('stock.products.countLast')}</Text>
                                <Switch checked={draft.active} onChange={v => setDraft(p => ({ ...p, active: v }))} /> <Text style={{ fontSize: 13 }}>{t('stock.products.active')}</Text>
                            </Space>
                        </Col>
                    </Row>
                </Col>
                <Col xs={24} md={6}>
                    <Space direction="vertical" size={8} style={{ width: '100%' }}>
                        <Input {...inputProps} value={query} onChange={e => setQuery(e.target.value)} placeholder={t('stock.products.search')} allowClear />
                        <Button type="primary" icon={<SaveOutlined />} loading={saving} style={{ width: '100%', minHeight: 44 }} onClick={() => void save()}>
                            {editing ? t('stock.products.edit') : t('stock.products.add')}
                        </Button>
                        {editing && (
                            <Button icon={<PlusOutlined />} style={{ width: '100%', minHeight: 44 }} onClick={openNew}>{t('stock.products.add')}</Button>
                        )}
                    </Space>
                </Col>
            </Row>
            <Table<CountProduct>
                rowKey="id"
                size="small"
                loading={loading}
                columns={columns}
                dataSource={filtered}
                pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true }}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} /> }}
            />
        </Space>
    );
};

export default StockCount;
