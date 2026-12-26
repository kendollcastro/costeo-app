import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Col,
    Drawer,
    Empty,
    Form,
    Input,
    InputNumber,
    Modal,
    Popconfirm,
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
import { MinusOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import { formatDateLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import { todayInCostaRica } from '../domain/ventas/periods';
import { round2 } from '../utils/currency';
import { countProgress, groupCountProducts, showUncountedRow } from '../domain/conteo/products';
import { formatQtyInput, formatQtyNumber, parseCountQty, quantitiesEqual, qtyState } from '../domain/conteo/qty';
import { formatOrderListText } from '../domain/conteo/order';
import { correctionFinishBlocker, reviewButtonState } from '../domain/conteo/revision';
import { sendLinesResilient } from '../domain/conteo/sendLines';
import {
    SaveQueue,
    pendingStorageKey,
    type PendingChange,
    type SaveQueueErrorInfo,
    type SaveStatus,
} from '../domain/conteo/saveQueue';
import {
    createCountProduct,
    deleteCountExtra,
    getCountExtras,
    getCountLines,
    getCountProducts,
    getOpenCount,
    getStockCount,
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

const REVIEW_ACTION_LABEL: Record<'revisar' | 'reabrir' | 'anular', TranslationKey> = {
    revisar: 'stock.counts.review',
    reabrir: 'stock.counts.reopen',
    anular: 'stock.counts.void',
};

const inputProps = { size: 'large' as const, style: { minHeight: 44 } };

/** Mismo máximo que la base (`l.qty > 100000` en save_count_lines). */
const MAX_QTY = 100000;

const money = (value: number, language: 'en' | 'es') => formatMoney(value, 'crc', language);

const readPending = (storage: Storage, key: string): PendingChange[] => {
    try {
        const raw = storage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? (parsed as PendingChange[]) : [];
    } catch {
        return [];
    }
};

// ---------------- Página ----------------

const StockCount: React.FC = () => {
    const { t } = useLanguage();
    const { can } = useCan();

    const canView = can('stock.view');
    const canCount = can('stock.count');
    const canReview = can('stock.review');

    const [tab, setTab] = useState(canCount ? 'count' : 'counts');
    const [editCountId, setEditCountId] = useState<string | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);
    const bump = () => setRefreshKey(k => k + 1);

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
                />
            ),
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
            <Title level={2} style={{ margin: 0 }}>{t('stock.title')}</Title>
            <Text type="secondary">{t('stock.subtitle')}</Text>
            <div style={{ marginTop: 8 }}>
                <Tabs activeKey={tab} onChange={setTab} items={tabItems} />
            </div>
        </div>
    );
};

// ---------------- Contar ----------------

const STATUS_LABEL = (status: SaveStatus, t: (k: TranslationKey) => string): string => {
    if (status === 'saving') return t('stock.save.saving');
    if (status === 'offline') return t('stock.save.offline');
    if (status === 'saved') return t('stock.save.saved');
    return t('stock.save.dirty');
};

export const CountTab: React.FC<{
    editCountId: string | null;
    onFinishEdit: () => void;
    onChanged: () => void;
}> = ({ editCountId, onFinishEdit, onChanged }) => {
    const { t, language } = useLanguage();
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
    const [invalidIds, setInvalidIds] = useState<Set<string>>(new Set());
    const [extras, setExtras] = useState<StockCountExtra[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [query, setQuery] = useState('');
    const [onlyUncounted, setOnlyUncounted] = useState(false);
    const [status, setStatus] = useState<SaveStatus>('saved');
    const [extraOpen, setExtraOpen] = useState(false);
    const [extraDraft, setExtraDraft] = useState({ name: '', unit: '', qty: '', note: '' });
    const [missingOpen, setMissingOpen] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [saveError, setSaveError] = useState<SaveQueueErrorInfo | null>(null);

    const queueRef = useRef<SaveQueue | null>(null);
    const loadRequestRef = useRef(0);
    // Con "Solo sin contar", un producto que se está contando sigue visible
    // hasta que el usuario cambie el filtro o la búsqueda.
    const onlyUncountedRef = useRef(false);
    onlyUncountedRef.current = onlyUncounted;
    const keptVisibleRef = useRef<Set<string>>(new Set());

    const load = useCallback(async (): Promise<StockCount | null> => {
        const requestId = ++loadRequestRef.current;
        if (!clientId) return null;
        setLoading(true);
        setLoadError(false);
        try {
            const target = editCountId
                ? await getStockCount(editCountId)
                : await getOpenCount(clientId, area);
            const effectiveArea = target?.area ?? area;
            const [allProducts, lines, extrasRows] = await Promise.all([
                getCountProducts(clientId, effectiveArea),
                target ? getCountLines(target.id) : Promise.resolve([]),
                target ? getCountExtras(target.id) : Promise.resolve([]),
            ]);
            // Ignorá cargas tardías (área o conteo anterior).
            if (requestId !== loadRequestRef.current) return null;
            setArea(effectiveArea);
            setProducts(allProducts);
            setCount(target);
            setExtras(extrasRows);
            const base = new Map<string, number>();
            lines.forEach(line => base.set(line.product_id, line.qty));
            if (target) {
                const pending = readPending(localStorage, pendingStorageKey(clientId, userId, target.id));
                for (const change of pending) {
                    if (change.qty === null) base.delete(change.product_id);
                    else base.set(change.product_id, change.qty);
                }
            }
            setValues(base);
            setInvalidIds(new Set());
            keptVisibleRef.current.clear();
            return target;
        } catch (cause) {
            if (requestId !== loadRequestRef.current) return null;
            console.error(cause);
            setLoadError(true);
            return null;
        } finally {
            if (requestId === loadRequestRef.current) setLoading(false);
        }
    }, [clientId, userId, area, editCountId]);

    useEffect(() => {
        void load();
    }, [load]);

    // Cola independiente por conteo (clientId + userId + countId).
    useEffect(() => {
        if (!count) return;
        const queue = new SaveQueue({
            countId: count.id,
            storageKey: pendingStorageKey(clientId, userId, count.id),
            storage: localStorage,
            send: (id, changes) => sendLinesResilient(
                changes,
                batch => saveCountLines(id, batch).then(() => undefined),
                change => saveCountLines(id, [change]).then(() => undefined)
            ),
            // Un guardado posterior que sale bien limpia el error mostrado.
            onStatus: next => {
                setStatus(next);
                if (next !== 'error') setSaveError(null);
            },
            onError: setSaveError,
        });
        queueRef.current = queue;
        // Reenvía lo que quedó pendiente de una sesión anterior.
        void queue.resume();
        return () => {
            queueRef.current = null;
            // Al desmontar o cambiar de conteo, los pendientes van a SU conteo.
            queue.dispose();
        };
    }, [count, clientId, userId]);

    const setProductQty = useCallback((productId: string, qty: number | null) => {
        if (onlyUncountedRef.current) keptVisibleRef.current.add(productId);
        setValues(prev => {
            const next = new Map(prev);
            if (qty === null) next.delete(productId);
            else next.set(productId, qty);
            return next;
        });
        queueRef.current?.enqueue([{
            product_id: productId,
            qty,
            counted_at: new Date().toISOString(),
        }]);
    }, []);

    const setProductValidity = useCallback((productId: string, invalid: boolean) => {
        setInvalidIds(prev => {
            const has = prev.has(productId);
            if (invalid === has) return prev;
            const next = new Set(prev);
            if (invalid) next.add(productId);
            else next.delete(productId);
            return next;
        });
    }, []);

    const countedIds = useMemo(() => new Set(values.keys()), [values]);
    const progress = useMemo(() => countProgress(products, countedIds), [products, countedIds]);
    const groups = useMemo(
        () => groupCountProducts(products, t('stock.products.countLast')),
        [products, t]
    );

    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return groups.map(group => ({
            ...group,
            products: group.products.filter(product => {
                if (onlyUncounted && !showUncountedRow({
                    counted: values.has(product.id),
                    keptVisible: keptVisibleRef.current.has(product.id),
                })) return false;
                if (needle && !product.name.toLowerCase().includes(needle)) return false;
                return true;
            }),
        })).filter(group => group.products.length > 0);
    }, [groups, query, onlyUncounted, values]);

    const handleStart = async () => {
        if (!clientId) return;
        try {
            await startStockCount(clientId, area);
            await load();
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
    const invalidNames = useMemo(
        () => products.filter(product => invalidIds.has(product.id)).map(product => product.name),
        [products, invalidIds]
    );

    const doSubmit = async (allowMissing: boolean) => {
        if (!count) return;
        setSubmitting(true);
        try {
            await submitStockCount(count.id, allowMissing);
            message.success(t('stock.submitted'));
            queueRef.current?.discard();
            setCount(null);
            setValues(new Map());
            onChanged();
        } catch (cause) {
            const info = stockCountError(cause);
            if (info.key === 'stock.errors.missing') setMissingOpen(false);
            message.error(t(info.key));
        } finally {
            setSubmitting(false);
        }
    };

    const handleSubmit = async () => {
        if (!count) return;
        // Espera el envío en curso y vacía la cola antes de seguir.
        await queueRef.current?.flush();
        if (queueRef.current?.hasPending() || saveError) {
            message.warning(t('stock.submitPending'));
            return;
        }
        if (invalidIds.size > 0) {
            message.warning(formatTranslation(t('stock.invalidBlocks'), { names: invalidNames.join(', ') }));
            return;
        }
        if (values.size === 0) {
            message.warning(t('stock.submitEmpty'));
            return;
        }
        // Siempre se confirma: después de enviarlo, solo administración corrige.
        // Si faltan productos, la lista va en el mismo aviso.
        setMissingOpen(true);
    };

    // "Terminar corrección": solo cierra con todo guardado.
    const handleFinishCorrection = async () => {
        await queueRef.current?.flush();
        const blocker = correctionFinishBlocker({
            pendingCount: queueRef.current?.pending().length ?? 0,
            hasSaveError: Boolean(saveError),
            invalidCount: invalidIds.size,
        });
        if (blocker === 'error') {
            message.warning(t(stockCountError(new Error(saveError?.message ?? '')).key));
            return;
        }
        if (blocker === 'pending') {
            message.warning(t('stock.submitPending'));
            return;
        }
        if (blocker === 'invalid') {
            message.warning(formatTranslation(t('stock.invalidBlocks'), { names: invalidNames.join(', ') }));
            return;
        }
        onFinishEdit();
    };

    // Descartar: recarga desde el servidor (nunca mostrar como contado algo no
    // guardado) y, si el conteo ya se cerró, sale de la edición.
    const handleDiscardSaveError = async () => {
        queueRef.current?.discard();
        setSaveError(null);
        const target = await load();
        if (!target || target.status === 'revisado' || target.status === 'anulado') {
            onFinishEdit();
        }
    };

    if (loading) {
        return <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}><Spin size="large" /></div>;
    }

    if (loadError) {
        return (
            <Alert
                type="error"
                showIcon
                message={t('stock.loadFail')}
                action={<Button size="small" style={{ minHeight: 36 }} onClick={() => void load()}>{t('payment.retry')}</Button>}
            />
        );
    }

    const isEditing = Boolean(count && count.status !== 'abierto');
    const areaLocked = lockedArea !== null || isEditing;

    return (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Space wrap>
                <Select
                    value={area}
                    onChange={value => setArea(value)}
                    disabled={areaLocked}
                    style={{ minWidth: 160, minHeight: 44 }}
                    aria-label={t('stock.area.label')}
                    options={AREAS.map(a => ({ value: a, label: a }))}
                />
                {!count && (
                    <Button type="primary" icon={<PlusOutlined />} style={{ minHeight: 48 }} onClick={() => void handleStart()}>
                        {t('stock.start')}
                    </Button>
                )}
                {count && !isEditing && (
                    <>
                        <Button icon={<SaveOutlined />} style={{ minHeight: 48 }} loading={status === 'saving'} onClick={() => void queueRef.current?.flush()}>
                            {t('stock.saveNow')}
                        </Button>
                        <Button type="primary" loading={submitting} style={{ minHeight: 48 }} onClick={() => void handleSubmit()}>
                            {t('stock.submit')}
                        </Button>
                    </>
                )}
                {count && isEditing && (
                    <Button
                        type="primary"
                        icon={<SaveOutlined />}
                        loading={status === 'saving'}
                        style={{ minHeight: 48 }}
                        onClick={() => void handleFinishCorrection()}
                    >
                        {t('stock.counts.finishEdit')}
                    </Button>
                )}
                {count && <Text type="secondary" style={{ fontSize: 13 }}>{STATUS_LABEL(status, t)}</Text>}
            </Space>

            {count && (
                <Space direction="vertical" size={4} style={{ width: '100%' }}>
                    <Text strong style={{ fontSize: 14 }}>
                        {formatTranslation(t('stock.countHeader'), {
                            date: formatDateLabel(count.count_day, language),
                            area: count.area,
                        })}
                    </Text>
                    {isEditing && (
                        <Text type="warning" style={{ fontSize: 13 }}>{t('stock.counts.correcting')}</Text>
                    )}
                    {count.count_day !== todayInCostaRica() && (
                        <Alert
                            type="warning"
                            showIcon
                            message={formatTranslation(t('stock.oldCount'), {
                                date: formatDateLabel(count.count_day, language),
                            })}
                        />
                    )}
                </Space>
            )}

            {saveError && (
                <Alert
                    type="error"
                    showIcon
                    message={saveError.code === 'COUNT_CLOSED'
                        ? t('stock.closed.title')
                        : t(stockCountError(new Error(saveError.message)).key)}
                    description={(
                        <div>
                            <div>{t('stock.closed.message')}</div>
                            {saveError.pending.map(change => (
                                <div key={change.product_id}>
                                    <Text style={{ fontSize: 12 }}>
                                        {products.find(p => p.id === change.product_id)?.name ?? change.product_id}
                                        {change.qty === null ? ` · ${t('stock.clearCount')}` : ` · ${change.qty}`}
                                    </Text>
                                </div>
                            ))}
                            <Button size="small" danger style={{ marginTop: 8 }} onClick={() => void handleDiscardSaveError()}>
                                {t('stock.closed.discard')}
                            </Button>
                        </div>
                    )}
                />
            )}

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
                            onChange={e => { keptVisibleRef.current.clear(); setQuery(e.target.value); }}
                            placeholder={t('stock.search')}
                            allowClear
                            style={{ minWidth: 200, minHeight: 44 }}
                        />
                        <Space>
                            <Switch
                                checked={onlyUncounted}
                                onChange={value => { keptVisibleRef.current.clear(); setOnlyUncounted(value); }}
                            />
                            <Text style={{ fontSize: 13 }}>{t('stock.onlyUncounted')}</Text>
                        </Space>
                        <Button style={{ minHeight: 44 }} onClick={() => setExtraOpen(true)}>
                            {t('stock.extra.title')}
                        </Button>
                    </Space>

                    {invalidIds.size > 0 && (
                        <Alert type="warning" showIcon message={formatTranslation(t('stock.invalidBlocks'), { names: invalidNames.join(', ') })} />
                    )}

                    {extras.length > 0 && (
                        <Card size="small" title={t('stock.extra.list')}>
                            <Space direction="vertical" size={4} style={{ width: '100%' }}>
                                {extras.map(extra => (
                                    <div key={extra.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                        <Text style={{ fontSize: 13 }}>
                                            {extra.name} · {formatQtyNumber(extra.qty, language)} {extra.unit}
                                        </Text>
                                        <Popconfirm
                                            title={formatTranslation(t('stock.extra.deleteConfirm'), { name: extra.name })}
                                            okText={t('stock.extra.delete')}
                                            cancelText={t('sales.history.close')}
                                            onConfirm={() => void handleDeleteExtra(extra.id)}
                                        >
                                            <Button size="small" danger style={{ minHeight: 44 }}>
                                                {t('stock.extra.delete')}
                                            </Button>
                                        </Popconfirm>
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
                                        language={language}
                                        onChange={setProductQty}
                                        onValidity={setProductValidity}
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
                open={missingOpen}
                title={t('stock.submitConfirmTitle')}
                onOk={() => void doSubmit(missingProducts.length > 0)}
                onCancel={() => setMissingOpen(false)}
                okText={t('stock.submit')}
                okButtonProps={{ loading: submitting }}
                cancelText={t('sales.history.close')}
            >
                <Space direction="vertical" size={6} style={{ width: '100%' }}>
                    <Text>
                        {formatTranslation(t('stock.submitConfirm'), {
                            date: count ? formatDateLabel(count.count_day, language) : '',
                            area: count?.area ?? area,
                        })}
                    </Text>
                    <Text type="warning">{t('stock.submitIrreversible')}</Text>
                    {missingProducts.length > 0 && (
                        <>
                            <Text>{formatTranslation(t('stock.submitMissing'), { count: missingProducts.length })}</Text>
                            <div style={{ maxHeight: '40vh', overflowY: 'auto' }}>
                                {missingProducts.map(product => <div key={product.id}><Text type="secondary" style={{ fontSize: 13 }}>• {product.name}</Text></div>)}
                            </div>
                        </>
                    )}
                </Space>
            </Modal>
        </Space>
    );
};

// ---------------- Fila de producto (memorizada) ----------------

interface ProductRowProps {
    product: CountProduct;
    qty: number | null;
    language: 'en' | 'es';
    onChange: (productId: string, qty: number | null) => void;
    onValidity: (productId: string, invalid: boolean) => void;
}

const ProductRowBase: React.FC<ProductRowProps> = ({
    product, qty, language, onChange, onValidity,
}) => {
    const { t } = useLanguage();
    // El campo muestra coma decimal en español y sin separador de miles (1500),
    // para que parseCountQty lo relea bien.
    const [text, setText] = useState(qty === null ? '' : formatQtyInput(qty, language));
    const [invalid, setInvalid] = useState(false);

    const state = qtyState(qty, product.min_qty, product.max_qty);
    const color = state === 'low' ? '#DC2626' : state === 'high' ? '#D97706' : state === 'empty' ? '#6B7280' : '#111827';

    const reportValidity = (isInvalid: boolean) => {
        setInvalid(isInvalid);
        onValidity(product.id, isInvalid);
    };

    const handleText = (raw: string) => {
        setText(raw);
        const parsed = parseCountQty(raw);
        reportValidity(parsed.status === 'invalid' || (parsed.status === 'ok' && parsed.value > MAX_QTY));
    };

    const commit = () => {
        const parsed = parseCountQty(text);
        if (parsed.status === 'empty') {
            reportValidity(false);
            // Salir sin cambios no guarda nada.
            if (qty !== null) onChange(product.id, null);
            return;
        }
        if (parsed.status === 'invalid' || parsed.value > MAX_QTY) {
            reportValidity(true);
            return;
        }
        reportValidity(false);
        setText(formatQtyInput(parsed.value, language));
        if (!quantitiesEqual(qty, parsed.value)) onChange(product.id, parsed.value);
    };

    const bump = (delta: number) => {
        const base = qty ?? 0;
        const next = round2(Math.min(MAX_QTY, Math.max(0, base + delta * product.step)));
        setText(formatQtyInput(next, language));
        reportValidity(false);
        onChange(product.id, next);
    };

    const setValue = (value: number | null) => {
        setText(value === null ? '' : formatQtyInput(value, language));
        reportValidity(false);
        onChange(product.id, value);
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
                            onChange={e => handleText(e.target.value)}
                            onBlur={commit}
                            onPressEnter={commit}
                            style={{ width: 96, minHeight: 44, textAlign: 'center', color, borderColor: invalid ? '#DC2626' : undefined }}
                            inputMode="decimal"
                            aria-label={product.name}
                        />
                        <Button style={{ minWidth: 44, minHeight: 44 }} icon={<PlusOutlined />} onClick={() => bump(1)} aria-label="+" />
                    </Space.Compact>
                    {invalid && <div><Text type="danger" style={{ fontSize: 12 }}>{t('stock.invalidQty')}</Text></div>}
                </Col>
                <Col xs={24} md={6} style={{ textAlign: 'right' }}>
                    <Space wrap size={[6, 6]}>
                        <Tag color={state === 'low' ? 'red' : state === 'high' ? 'orange' : state === 'empty' ? 'default' : 'green'}>
                            {qty === null ? t('stock.uncounted') : `${formatQtyNumber(qty, language)} ${product.count_unit}`}
                        </Tag>
                        <Button style={{ minHeight: 44 }} onClick={() => setValue(0)}>{t('stock.noItem')}</Button>
                        {qty !== null && (
                            <Button style={{ minHeight: 44 }} onClick={() => setValue(null)}>{t('stock.removeCount')}</Button>
                        )}
                    </Space>
                </Col>
            </Row>
        </Card>
    );
};

const ProductRow = memo(ProductRowBase, (prev, next) =>
    prev.product === next.product
    && prev.qty === next.qty
    && prev.language === next.language
    && prev.onChange === next.onChange
    && prev.onValidity === next.onValidity
);

// ---------------- Conteos ----------------

interface CountDetail {
    count: StockCount;
    lines: { product_id: string; name: string; count_unit: string; qty: number; invu_qty: number }[];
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
            const [lineRows, extrasRows, products, orderRows] = await Promise.all([
                getCountLines(count.id),
                getCountExtras(count.id),
                getCountProducts(clientId, count.area),
                getStockOrderList(count.id).then(rows => ({ rows, error: false })).catch(() => ({ rows: [], error: true })),
            ]);
            if (requestId !== detailRequestRef.current) return;
            const countedIds = new Set(lineRows.map(line => line.product_id));
            const byId = new Map(products.map(product => [product.id, product]));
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

    const columns: ColumnsType<StockCount> = [
        { title: t('stock.counts.day'), key: 'day', render: (_, c) => <Text style={{ fontSize: 13 }}>{formatDateLabel(c.count_day, language)}</Text> },
        { title: t('stock.counts.area'), key: 'area', render: (_, c) => <Text style={{ fontSize: 13 }}>{c.area}</Text> },
        { title: t('stock.counts.status'), key: 'status', render: (_, c) => <Tag color={STATUS_TAG[c.status]}>{t(`stock.status.${c.status}` as TranslationKey)}</Tag> },
        { title: t('stock.counts.submittedBy'), key: 'submitted', render: (_, c) => <Text style={{ fontSize: 13 }}>{c.submitted_by_name || '—'}</Text> },
        { title: t('stock.counts.missing'), key: 'missing', align: 'right', render: (_, c) => <Text style={{ fontSize: 13 }}>{c.missing}</Text> },
        { title: '', key: 'actions', render: (_, c) => <Button size="small" style={{ minHeight: 32 }} onClick={() => void openDetail(c)}>{t('stock.counts.detail')}</Button> },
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
                <Table<StockCount>
                    rowKey="id"
                    size="small"
                    loading={loading}
                    columns={columns}
                    dataSource={counts}
                    pagination={{ pageSize: 12, size: 'small', hideOnSinglePage: true }}
                    locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stock.counts.empty')} /> }}
                />
            )}

            <Modal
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
                            <Text type="secondary" style={{ fontSize: 12 }}>{t('stock.counts.submittedBy')}: {detail.count.submitted_by_name || '—'}</Text>
                            <Text type="secondary" style={{ fontSize: 12 }}>{t('stock.counts.missing')}: {detail.count.missing}</Text>
                        </Space>

                        {detail.count.log && (
                            <Card size="small" title={t('stock.counts.log')}>
                                {detail.count.log.split('\n').map((line, index) => (
                                    <div key={index}><Text style={{ fontSize: 12 }}>{line}</Text></div>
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
                                    { title: t('stock.counts.counted'), key: 'name', render: (_, row) => <Text style={{ fontSize: 13 }}>{row.name}</Text> },
                                    { title: t('stock.counts.invu'), key: 'invu', align: 'right', render: (_, row) => <Text style={{ fontSize: 13 }}>{formatQtyNumber(row.qty, language)} {row.count_unit} → {formatQtyNumber(row.invu_qty, language)}</Text> },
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
                            <Text type="warning" style={{ fontSize: 12 }}>{t('stock.counts.orderMissing')}</Text>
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
                    {r.incomplete && <div><Text type="warning" style={{ fontSize: 12 }}>{t('stock.totals.incomplete')}</Text></div>}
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
            {selected.length > 0 && <Text type="secondary" style={{ fontSize: 12 }}>{t('stock.totals.onePerArea')}</Text>}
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
                        rowKey="invu_code"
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
    const { t } = useLanguage();
    const { activeClient } = useClient();
    const clientId = activeClient?.id ?? '';
    const [products, setProducts] = useState<CountProduct[]>([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState('');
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
        return products.filter(p => !needle || p.name.toLowerCase().includes(needle) || p.invu_code.toLowerCase().includes(needle));
    }, [products, query]);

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
        { title: t('stock.products.name'), key: 'name', render: (_, p) => <Text style={{ fontSize: 13 }}>{p.name}</Text> },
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
            <Text type="secondary" style={{ fontSize: 12 }}>{t('stock.products.noDelete')}</Text>
            <Space wrap>
                <Input {...inputProps} value={query} onChange={e => setQuery(e.target.value)} placeholder={t('stock.products.search')} allowClear style={{ minWidth: 220, minHeight: 44 }} />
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
        </Space>
    );
};

export default StockCount;
