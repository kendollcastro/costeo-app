import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Empty, Grid, Input, Modal, Popconfirm, Select, Space, Spin, Switch, Typography, message } from 'antd';
import { AudioOutlined, PlusOutlined, SaveOutlined, SettingOutlined } from '@ant-design/icons';
import { useAuth } from '../../contexts/AuthContext';
import { useClient } from '../../contexts/ClientContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useCan } from '../../hooks/useCan';
import { formatDateLabel } from '../../utils/personal';
import { addDays } from '../../domain/personal/week';
import { formatTranslation } from '../../utils/planilla';
import { countProgress, groupCountProducts, showUncountedRow } from '../../domain/conteo/products';
import { buildAdjustInput, canRemoveProduct } from '../../domain/conteo/adjust';
import { formatQtyNumber, parseCountQty } from '../../domain/conteo/qty';
import { sendLinesResilient } from '../../domain/conteo/sendLines';
import { todayInCostaRica } from '../../domain/ventas/periods';
import {
    SaveQueue,
    pendingStorageKey,
    type PendingChange,
    type SaveQueueErrorInfo,
    type SaveStatus,
} from '../../domain/conteo/saveQueue';
import {
    continueStockCount,
    getLastSentCount,
    adjustCountProduct,
    addCountProduct,
    deleteCountExtra,
    getCountExtras,
    getCountLines,
    getCountNotes,
    getCountProducts,
    getOpenCount,
    getStockCount,
    saveCountExtra,
    saveCountLines,
    saveCountNote,
    startStockCount,
    stockCountError,
    submitStockCount,
} from '../../services/stockCounts';
import CountKeyboard from './CountKeyboard';
import ProductRow from './ProductRow';
import ProductOptionsModal from './ProductOptionsModal';
import AddProductModal from './AddProductModal';
import ListSettingsDrawer from './ListSettingsDrawer';
import VoiceCount from './VoiceCount';
import { getOrderVendors, setProductOrdering } from '../../services/purchases';
import type { CountArea, CountProduct, OrderVendor, StockCount, StockCountExtra } from '../../types';
import type { TranslationKey } from '../../i18n/translations';

const { Text } = Typography;

const AREAS: readonly CountArea[] = ['Cocina', 'Bar'];
const MAX_QTY = 100000;

const STATUS_LABEL = (status: SaveStatus, t: (k: TranslationKey) => string): string => {
    if (status === 'saving') return t('stock.save.saving');
    if (status === 'offline') return t('stock.save.offline');
    if (status === 'saved') return t('stock.save.saved');
    return t('stock.save.dirty');
};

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

const toSendLine = (change: PendingChange) => ({
    product_id: change.product_id,
    qty: change.qty,
    counted_at: change.counted_at,
});

export interface CountTabProps {
    editCountId: string | null;
    onFinishEdit: () => void;
    onChanged: () => void;
    /** Conteo enviado: pasa a la lista de compras. */
    onSubmitted?: (countId: string) => void;
}

const CountTab: React.FC<CountTabProps> = ({ editCountId, onFinishEdit, onChanged, onSubmitted }) => {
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
    const [notes, setNotes] = useState<Map<string, string>>(new Map());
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
    const [currentKey, setCurrentKey] = useState<string | null>(null);
    const [padTarget, setPadTarget] = useState<string | null>(null);
    const [optionsTarget, setOptionsTarget] = useState<string | null>(null);
    const [addOpen, setAddOpen] = useState(false);
    const [listOpen, setListOpen] = useState(false);
    const [voiceOpen, setVoiceOpen] = useState(false);
    const [lastSent, setLastSent] = useState<{ count: StockCount; counted: number } | null>(null);
    const [starting, setStarting] = useState(false);
    const [vendors, setVendors] = useState<OrderVendor[]>([]);
    const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
    const [wide, setWide] = useState(false);
    const [narrow, setNarrow] = useState(false);
    const mobileNav = Grid.useBreakpoint().lg === false;

    const queueRef = useRef<SaveQueue | null>(null);
    const loadRequestRef = useRef(0);
    const onlyUncountedRef = useRef(false);
    onlyUncountedRef.current = onlyUncounted;
    const keptVisibleRef = useRef<Set<string>>(new Set());
    const containerRef = useRef<HTMLDivElement | null>(null);
    const boardRef = useRef<HTMLDivElement | null>(null);
    const railRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
        const onOnline = () => setOnline(true);
        const onOffline = () => setOnline(false);
        window.addEventListener('online', onOnline);
        window.addEventListener('offline', onOffline);
        return () => {
            window.removeEventListener('online', onOnline);
            window.removeEventListener('offline', onOffline);
        };
    }, []);

    useEffect(() => {
        const element = containerRef.current;
        if (!element || typeof ResizeObserver === 'undefined') return;
        const update = () => {
            const width = element.clientWidth;
            setWide(width >= 860);
            setNarrow(width < 640);
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => observer.disconnect();
    }, [loading]);

    const load = useCallback(async (): Promise<StockCount | null> => {
        const requestId = ++loadRequestRef.current;
        if (!clientId) return null;
        setLoading(true);
        setLoadError(false);
        try {
            const target = editCountId ? await getStockCount(editCountId) : await getOpenCount(clientId, area);
            const effectiveArea = target?.area ?? area;
            const [allProducts, lines, extrasRows, noteRows] = await Promise.all([
                getCountProducts(clientId, effectiveArea),
                target ? getCountLines(target.id) : Promise.resolve([]),
                target ? getCountExtras(target.id) : Promise.resolve([]),
                target ? getCountNotes(target.id) : Promise.resolve([]),
            ]);
            if (requestId !== loadRequestRef.current) return null;
            setArea(effectiveArea);
            setProducts(allProducts);
            setCount(target);
            setExtras(extrasRows);
            const noteMap = new Map<string, string>();
            noteRows.forEach(row => noteMap.set(row.product_id, row.note));
            setNotes(noteMap);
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

    useEffect(() => {
        if (!count) return;
        const queue = new SaveQueue({
            countId: count.id,
            storageKey: pendingStorageKey(clientId, userId, count.id),
            storage: localStorage,
            send: (id, changes) => sendLinesResilient(
                changes,
                batch => saveCountLines(id, batch.map(toSendLine)).then(() => undefined),
                change => saveCountLines(id, [change].map(toSendLine)).then(() => undefined)
            ),
            onStatus: next => {
                setStatus(next);
                if (next !== 'error') setSaveError(null);
            },
            onError: setSaveError,
        });
        queueRef.current = queue;
        void queue.resume();
        return () => {
            queueRef.current = null;
            queue.dispose();
        };
    }, [count, clientId, userId]);

    // Sin proveedores se puede contar igual: solo quedan vacíos los ajustes de pedido.
    useEffect(() => {
        if (!clientId) return;
        let active = true;
        getOrderVendors(clientId).then(rows => { if (active) setVendors(rows); }).catch(cause => console.error(cause));
        return () => { active = false; };
    }, [clientId]);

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

    const countedIds = useMemo(() => new Set(values.keys()), [values]);
    const progress = useMemo(() => countProgress(products, countedIds), [products, countedIds]);
    const groups = useMemo(
        () => groupCountProducts(products, t('stock.products.countLast')),
        [products, t]
    );

    useEffect(() => {
        if (groups.length === 0) {
            setCurrentKey(null);
            return;
        }
        setCurrentKey(prev => (prev && groups.some(group => group.key === prev) ? prev : groups[0].key));
    }, [groups]);

    const needle = query.trim().toLowerCase();
    const isSearching = needle.length > 0;

    const matchesFilter = useCallback((product: CountProduct): boolean => {
        if (!onlyUncounted && !isSearching) return true;
        if (isSearching && !product.name.toLowerCase().includes(needle)) return false;
        return !onlyUncounted || showUncountedRow({
            counted: values.has(product.id),
            keptVisible: keptVisibleRef.current.has(product.id),
        });
    }, [onlyUncounted, isSearching, needle, values]);

    const categoryCards = useMemo(() => groups.map(group => {
        const shown = group.products.filter(matchesFilter);
        const categoryProgressInfo = countProgress(group.products, countedIds);
        return {
            key: group.key,
            section: group.section,
            shown,
            counted: categoryProgressInfo.counted,
            total: categoryProgressInfo.total,
            percent: categoryProgressInfo.percent,
            complete: categoryProgressInfo.total > 0 && categoryProgressInfo.counted === categoryProgressInfo.total,
        };
    }), [groups, countedIds, matchesFilter]);

    const currentCard = isSearching
        ? null
        : categoryCards.find(card => card.key === currentKey) ?? categoryCards[0] ?? null;

    const currentIndex = currentCard ? categoryCards.findIndex(card => card.key === currentCard.key) : -1;
    const nextCard = currentIndex >= 0 && currentIndex + 1 < categoryCards.length ? categoryCards[currentIndex + 1] : null;

    const removedProducts = useMemo(
        () => products.filter(product => !product.active && product.area === area),
        [products, area]
    );

    const visibleRows = useMemo(() => {
        if (isSearching) {
            return categoryCards
                .map(card => ({ key: card.key, section: card.section, products: card.shown }))
                .filter(card => card.products.length > 0);
        }
        if (!currentCard) return [];
        return currentCard.shown.length > 0
            ? [{ key: currentCard.key, section: currentCard.section, products: currentCard.shown }]
            : [];
    }, [isSearching, categoryCards, currentCard]);

    // Cambiar de categoría vuelve al inicio de la lista y centra su botón.
    const selectCategory = (key: string) => {
        keptVisibleRef.current.clear();
        setCurrentKey(key);
        setQuery('');
        window.requestAnimationFrame(() => {
            const board = boardRef.current;
            if (board && board.getBoundingClientRect().top < 0) board.scrollIntoView({ block: 'start' });
            railRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
        });
    };

    const handleStart = async () => {
        if (!clientId || starting) return;
        setStarting(true);
        try {
            await startStockCount(clientId, area);
            await load();
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
        } finally {
            setStarting(false);
        }
    };

    // Sin conteo abierto: si ya se envió uno hoy o ayer, se ofrece seguirlo.
    const noCount = !loading && count === null;
    useEffect(() => {
        if (!clientId || !noCount) return;
        let active = true;
        getLastSentCount(clientId, area, addDays(todayInCostaRica(), -1))
            .then(value => { if (active) setLastSent(value); })
            .catch(cause => { console.error(cause); if (active) setLastSent(null); });
        return () => { active = false; };
    }, [clientId, area, noCount]);
    const resumable = lastSent && lastSent.count.area === area ? lastSent : null;

    const handleContinue = async () => {
        if (!resumable || starting) return;
        setStarting(true);
        try {
            await continueStockCount(resumable.count.id);
            setLastSent(null);
            await load();
        } catch (cause) {
            message.error(t(stockCountError(cause).key));
            await load();
        } finally {
            setStarting(false);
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
            await submitStockCount(count.id, allowMissing);
            message.success(t('stock.submitted'));
            queueRef.current?.discard();
            setCount(null);
            setValues(new Map());
            onSubmitted?.(count.id);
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
        await queueRef.current?.flush();
        if (queueRef.current?.hasPending() || saveError) {
            message.warning(t('stock.submitPending'));
            return;
        }
        if (values.size === 0) {
            message.warning(t('stock.submitEmpty'));
            return;
        }
        setMissingOpen(true);
    };

    const handleFinishCorrection = async () => {
        await queueRef.current?.flush();
        if (queueRef.current?.hasPending() || saveError) {
            message.warning(t('stock.submitPending'));
            return;
        }
        onFinishEdit();
    };

    const handleDiscardSaveError = async () => {
        queueRef.current?.discard();
        setSaveError(null);
        const target = await load();
        if (!target || target.status === 'revisado' || target.status === 'anulado') {
            onFinishEdit();
        }
    };

    // ---- Ajustes de la lista (⋯) ----

    const optionsProduct = optionsTarget ? products.find(product => product.id === optionsTarget) ?? null : null;

    const saveNote = async (comment: string) => {
        if (!count || !optionsProduct) return;
        await saveCountNote(count.id, optionsProduct.id, comment);
        setNotes(prev => {
            const next = new Map(prev);
            if (comment.trim() === '') next.delete(optionsProduct.id);
            else next.set(optionsProduct.id, comment.trim());
            return next;
        });
    };

    const saveLimits = async (input: { min: number | null; max: number | null; note: string }) => {
        if (!optionsProduct) return;
        await adjustCountProduct({
            id: optionsProduct.id,
            active: optionsProduct.active,
            min_qty: input.min,
            max_qty: input.max,
            note: input.note,
            reason: '',
        });
        setProducts(prev => prev.map(product => (product.id === optionsProduct.id
            ? { ...product, min_qty: input.min, max_qty: input.max, note: input.note.trim() }
            : product)));
    };

    const saveOrdering = async (input: { vendorId: string | null; orderUnit: string; unitsPerOrder: number | null; inOrders: boolean }) => {
        if (!optionsProduct) return;
        await setProductOrdering({ id: optionsProduct.id, ...input });
        setProducts(prev => prev.map(product => (product.id === optionsProduct.id
            ? { ...product, vendor_id: input.vendorId, order_unit: input.orderUnit, units_per_order: input.unitsPerOrder, in_orders: input.inOrders }
            : product)));
    };

    const hideProduct = async (target: CountProduct, reason: string): Promise<boolean> => {
        await queueRef.current?.flush();
        if (!canRemoveProduct({
            hasPending: Boolean(queueRef.current?.hasPending()),
            hasSaveError: Boolean(saveError),
        })) {
            message.warning(t('stock.opts.pending'));
            return false;
        }
        await adjustCountProduct(buildAdjustInput(target, { active: false, reason }));
        setProducts(prev => prev.map(product => (product.id === target.id ? { ...product, active: false } : product)));
        // La base quita la línea solo si el conteo está abierto. En una corrección
        // hay que borrarla aquí: algo que no se ve no puede quedar sumando.
        if (values.has(target.id)) {
            setProductQty(target.id, null);
            await queueRef.current?.flush();
        }
        return true;
    };

    const restoreProduct = async (product: CountProduct) => {
        await adjustCountProduct(buildAdjustInput(product, { active: true }));
        setProducts(prev => prev.map(item => (item.id === product.id ? { ...item, active: true } : item)));
    };

    const addProduct = async (input: { name: string; unit: string; section: string; note: string }) => {
        if (!clientId) return;
        await addCountProduct({ clientId, area, ...input });
        setProducts(await getCountProducts(clientId, area));
    };

    const padProduct = padTarget ? products.find(product => product.id === padTarget) ?? null : null;
    const isEditing = Boolean(count && count.status !== 'abierto');
    const areaLocked = lockedArea !== null || isEditing;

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

    const rail = (
        <nav
            ref={railRef}
            aria-label={t('stock.cats')}
            style={wide
                ? { position: 'sticky', top: 0, alignSelf: 'start', maxHeight: 'calc(100dvh - 75px)', background: '#fff', border: '1px solid #E3E7ED', borderRadius: 12, overflowY: 'auto', padding: 6 }
                : { position: 'sticky', top: 0, zIndex: 5, display: 'flex', gap: 4, overflowX: 'auto', background: '#fff', borderBottom: '1px solid #E3E7ED', padding: 6 }}
        >
            {categoryCards.map(card => (
                <button
                    key={card.key}
                    type="button"
                    aria-current={card.key === currentCard?.key && !isSearching}
                    onClick={() => selectCategory(card.key)}
                    style={{
                        flex: '0 0 auto', width: wide ? '100%' : undefined, minHeight: 52, whiteSpace: wide ? 'normal' : 'nowrap', textAlign: 'left', cursor: 'pointer',
                        background: card.key === currentCard?.key && !isSearching ? '#EFF4FF' : 'none',
                        border: '1px solid transparent', borderColor: card.key === currentCard?.key && !isSearching ? '#2563EB' : 'transparent',
                        borderRadius: 10, padding: '7px 10px', color: 'inherit', fontWeight: 500,
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontWeight: 600, fontSize: wide ? 15 : 16, lineHeight: 1.25 }}>{card.section}</span>
                        <span style={{ color: card.complete ? '#0F7A43' : '#5B6472', fontSize: 14, fontWeight: 700 }}>
                            {card.complete ? '✓ ' : ''}{card.counted}/{card.total}
                        </span>
                    </div>
                    <span style={{ display: 'block', height: 4, borderRadius: 4, background: '#E3E7ED', marginTop: 6 }}>
                        <span style={{ display: 'block', height: '100%', borderRadius: 4, width: `${card.percent}%`, background: card.complete ? '#0F7A43' : '#2563EB' }} />
                    </span>
                </button>
            ))}
        </nav>
    );

    const list = (
        <div style={{ padding: wide ? '0 0 12px 12px' : '10px 0 12px' }}>
            {visibleRows.length === 0 ? (
                <Text type="secondary">{isSearching ? t('stock.searchEmpty') : t('stock.categoryEmpty')}</Text>
            ) : visibleRows.map(row => (
                <div key={row.key}>
                    {isSearching && <h2 style={{ fontSize: 20, margin: '4px 0 10px' }}>{row.section}</h2>}
                    {row.products.map(product => (
                        <ProductRow
                            key={product.id}
                            product={product}
                            qty={values.has(product.id) ? values.get(product.id)! : null}
                            note={notes.get(product.id) ?? ''}
                            language={language}
                            narrow={narrow}
                            onMinus={() => setProductQty(product.id, Math.max(0, Number(((values.get(product.id) ?? 0) - (product.step || 1)).toFixed(4))))}
                            onPlus={() => setProductQty(product.id, Number(((values.get(product.id) ?? 0) + (product.step || 1)).toFixed(4)))}
                            onOpenPad={() => setPadTarget(product.id)}
                            onNoHay={() => setProductQty(product.id, 0)}
                            onOptions={() => setOptionsTarget(product.id)}
                        />
                    ))}
                </div>
            ))}
        </div>
    );

    return (
        <div ref={containerRef} style={{ width: '100%' }}>
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    {count && (
                        <div style={{ flex: '1 0 auto' }}>
                            <Text strong style={{ display: 'block', fontSize: 16, lineHeight: 1.3 }}>
                                {formatTranslation(t('stock.countHeader'), {
                                    date: formatDateLabel(count.count_day, language),
                                    area: count.area,
                                })}
                            </Text>
                            <Text type="secondary" style={{ fontSize: 14 }}>
                                {`${progress.counted}/${progress.total} · ${STATUS_LABEL(status, t)}`}
                            </Text>
                        </div>
                    )}
                    {!areaLocked && (
                        <Select
                            value={area}
                            onChange={value => setArea(value)}
                            style={{ minWidth: 120, minHeight: 48 }}
                            aria-label={t('stock.area.label')}
                            options={AREAS.map(a => ({ value: a, label: a }))}
                        />
                    )}
                    {count && (
                        <>
                            <Input
                                value={query}
                                onChange={e => { keptVisibleRef.current.clear(); setQuery(e.target.value); }}
                                placeholder={t('stock.search')}
                                aria-label={t('stock.search')}
                                allowClear
                                style={{ flex: '1 1 160px', width: 160, minHeight: 48 }}
                            />
                            <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 48, cursor: 'pointer', fontSize: 14 }}>
                                <Switch
                                    checked={onlyUncounted}
                                    onChange={value => { keptVisibleRef.current.clear(); setOnlyUncounted(value); }}
                                />
                                {t('stock.onlyUncounted')}
                            </label>
                        </>
                    )}
                    {!count && (
                        <>
                            {resumable && (
                                <Button type="primary" loading={starting} style={{ minHeight: 48 }} onClick={() => void handleContinue()}>
                                    {formatTranslation(t('stock.resume.button'), { date: formatDateLabel(resumable.count.count_day, language) })}
                                </Button>
                            )}
                            <Button type={resumable ? 'default' : 'primary'} icon={<PlusOutlined />} disabled={starting} style={{ minHeight: 48 }} onClick={() => void handleStart()}>
                                {t(resumable ? 'stock.resume.other' : 'stock.start')}
                            </Button>
                            <Button icon={<SettingOutlined />} style={{ minHeight: 48 }} onClick={() => setListOpen(true)}>{t('stock.list.title')}</Button>
                        </>
                    )}
                    {/* Se guarda solo: el botón aparece cuando algo quedó sin guardar. */}
                    {count && !isEditing && status !== 'saved' && (
                        <Button icon={<SaveOutlined />} style={{ minHeight: 48 }} loading={status === 'saving'} onClick={() => void queueRef.current?.flush()}>
                            {t('stock.saveNow')}
                        </Button>
                    )}
                    {count && !isEditing && (
                        <Button type="primary" style={{ minHeight: 48 }} loading={submitting} onClick={() => void handleSubmit()}>
                            {t('stock.submit')}
                        </Button>
                    )}
                    {count && isEditing && (
                        <Button type="primary" icon={<SaveOutlined />} style={{ minHeight: 48 }} onClick={() => void handleFinishCorrection()}>
                            {t('stock.counts.finishEdit')}
                        </Button>
                    )}
                </div>

                {count && !isEditing && <Text type="secondary" style={{ fontSize: 14 }}>{t('stock.resume.autosave')}</Text>}
                {count && isEditing && <Text type="warning" style={{ fontSize: 14 }}>{t('stock.counts.correcting')}</Text>}
                {count && count.count_day !== todayInCostaRica() && (
                    <Alert type="warning" showIcon message={formatTranslation(t('stock.oldCount'), {
                        date: formatDateLabel(count.count_day, language),
                    })} />
                )}

                {saveError && (
                    <Alert
                        type="error"
                        showIcon
                        message={saveError.code === 'COUNT_CLOSED' ? t('stock.closed.title') : t(stockCountError(new Error(saveError.message)).key)}
                        description={(
                            <div>
                                <div>{t('stock.closed.message')}</div>
                                {saveError.pending.map(change => (
                                    <div key={change.product_id}>
                                        <Text style={{ fontSize: 14 }}>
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

                {!count ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={resumable
                        ? formatTranslation(t('stock.resume.info'), { area, count: resumable.counted, name: resumable.count.submitted_by_name || '—' })
                        : t('stock.start')} />
                ) : (
                    <div ref={boardRef} style={wide ? { display: 'grid', gridTemplateColumns: '216px minmax(0, 1fr)', alignItems: 'start' } : undefined}>
                        {rail}
                        <section style={{ minWidth: 0 }} aria-label={isSearching ? t('stock.searchResults') : currentCard?.section}>
                            {list}
                        </section>
                    </div>
                )}

                {extras.length > 0 && (
                    <div>
                        <Text strong style={{ fontSize: 14 }}>{t('stock.extra.list')}</Text>
                        {extras.map(extra => (
                            <div key={extra.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                <Text style={{ fontSize: 14 }}>{extra.name} · {formatQtyNumber(extra.qty, language)} {extra.unit}</Text>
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
                    </div>
                )}
            </Space>

            {/* Fuera del Space: adentro, sticky no funciona. */}
            {count && (
                <div
                    style={{
                        display: 'flex', gap: 10, justifyContent: 'space-between', flexWrap: 'wrap',
                        position: 'sticky', bottom: mobileNav ? 64 : 0, zIndex: 5, background: '#fff', borderTop: '1px solid #E3E7ED',
                        padding: '8px 0', marginTop: 8,
                    }}
                >
                    <Space wrap>
                        <Button style={{ minHeight: 54 }} onClick={() => setAddOpen(true)}>{t('stock.add.button')}</Button>
                        <Button icon={<AudioOutlined />} aria-label={t('stock.voice.button')} style={{ minHeight: 54, minWidth: 54 }} onClick={() => setVoiceOpen(true)}>{narrow ? null : t('stock.voice.button')}</Button>
                        <Button icon={<SettingOutlined />} aria-label={t('stock.list.title')} style={{ minHeight: 54, minWidth: 54 }} onClick={() => setListOpen(true)}>{narrow ? null : t('stock.list.title')}</Button>
                    </Space>
                    <Space wrap>
                        {!isSearching && nextCard ? (
                            <Button
                                type="primary"
                                style={{ minHeight: 54 }}
                                onClick={() => selectCategory(nextCard.key)}
                            >
                                {formatTranslation(t('stock.nextCategory'), { name: nextCard.section })}
                            </Button>
                        ) : (
                            <Button type="primary" style={{ minHeight: 54 }} loading={submitting} onClick={() => void handleSubmit()}>
                                {t('stock.reviewSend')}
                            </Button>
                        )}
                    </Space>
                </div>
            )}

            {padProduct && (
                <CountKeyboard
                    key={padProduct.id}
                    title={padProduct.name}
                    unit={padProduct.count_unit}
                    current={values.has(padProduct.id) ? values.get(padProduct.id)! : null}
                    onChange={value => {
                        setProductQty(padProduct.id, value === null ? null : Math.min(MAX_QTY, value));
                        setPadTarget(null);
                    }}
                    onCancel={() => setPadTarget(null)}
                />
            )}

            {voiceOpen && (
                <VoiceCount
                    // Empieza por la categoría abierta y sigue con las demás.
                    products={[...groups.slice(Math.max(0, currentIndex)), ...groups.slice(0, Math.max(0, currentIndex))]
                        .flatMap(group => group.products).filter(product => !values.has(product.id))}
                    onSet={setProductQty}
                    onClose={() => setVoiceOpen(false)}
                />
            )}

            {listOpen && (
                <ListSettingsDrawer
                    products={products}
                    vendors={vendors}
                    online={online}
                    onClose={() => setListOpen(false)}
                    onHide={hideProduct}
                    onShow={restoreProduct}
                    onOptions={product => setOptionsTarget(product.id)}
                />
            )}

            {optionsProduct && (
                <ProductOptionsModal
                    key={optionsProduct.id}
                    product={optionsProduct}
                    note={notes.get(optionsProduct.id) ?? ''}
                    language={language}
                    online={online}
                    onClose={() => setOptionsTarget(null)}
                    onSaveNote={saveNote}
                    onSaveLimits={saveLimits}
                    vendors={vendors}
                    onSaveOrdering={saveOrdering}
                    onRemove={reason => hideProduct(optionsProduct, reason)}
                />
            )}

            {addOpen && (
                <AddProductModal
                    currentSection={currentCard?.section ?? ''}
                    removed={removedProducts}
                    online={online}
                    onClose={() => setAddOpen(false)}
                    onAdd={addProduct}
                    onRestore={restoreProduct}
                    onExtra={() => { setAddOpen(false); setExtraOpen(true); }}
                />
            )}

            <Modal
                maskClosable={false}
                open={extraOpen}
                title={t('stock.extra.title')}
                onOk={() => void handleAddExtra()}
                onCancel={() => setExtraOpen(false)}
                okText={t('stock.extra.add')}
                cancelText={t('sales.history.close')}
            >
                <Space direction="vertical" size={10} style={{ width: '100%' }}>
                    <Input value={extraDraft.name} onChange={e => setExtraDraft(p => ({ ...p, name: e.target.value }))} placeholder={t('stock.extra.name')} maxLength={160} style={{ minHeight: 48 }} />
                    <Input value={extraDraft.unit} onChange={e => setExtraDraft(p => ({ ...p, unit: e.target.value }))} placeholder={t('stock.extra.unit')} maxLength={40} style={{ minHeight: 48 }} />
                    <Input value={extraDraft.qty} onChange={e => setExtraDraft(p => ({ ...p, qty: e.target.value }))} placeholder={t('stock.extra.qty')} style={{ minHeight: 48 }} />
                    <Input value={extraDraft.note} onChange={e => setExtraDraft(p => ({ ...p, note: e.target.value }))} placeholder={t('stock.extra.note')} maxLength={300} style={{ minHeight: 48 }} />
                </Space>
            </Modal>

            <Modal
                maskClosable={false}
                open={missingOpen}
                title={t('stock.submitConfirmTitle')}
                onOk={() => void doSubmit(missingProducts.length > 0)}
                onCancel={() => setMissingOpen(false)}
                okText={t(missingProducts.length > 0 ? 'stock.submitAnyway' : 'stock.submit')}
                okButtonProps={{ loading: submitting, type: missingProducts.length > 0 ? 'default' : 'primary' }}
                cancelText={t(missingProducts.length > 0 ? 'stock.keepCounting' : 'sales.history.close')}
                cancelButtonProps={{ type: missingProducts.length > 0 ? 'primary' : 'default' }}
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
                                {missingProducts.map(product => <div key={product.id}><Text type="secondary" style={{ fontSize: 14 }}>• {product.name}</Text></div>)}
                            </div>
                        </>
                    )}
                </Space>
            </Modal>
        </div>
    );
};

export default CountTab;
