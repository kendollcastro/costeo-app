import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Col,
    Empty,
    Grid,
    Input,
    Modal,
    Popconfirm,
    Row,
    Segmented,
    Select,
    Space,
    Spin,
    Tag,
    Tabs,
    Typography,
    message,
} from 'antd';
import { InputNumber } from '../components/common/NumberField';
import {
    CheckOutlined,
    CloseOutlined,
    CopyOutlined,
    DeleteOutlined,
    EditOutlined,
    ReloadOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import { useSectionAccess } from '../contexts/SectionAccessContext';
import { effectiveSectionAccess } from '../domain/access/sections';
import { addDays } from '../domain/personal/week';
import { resolveSalesPeriod, todayInCostaRica, type SalesPeriodKey } from '../domain/ventas/periods';
import { sumSales } from '../domain/ventas/metrics';
import { getDailySales } from '../services/invuSales';
import {
    displayPrice,
    estimateCost,
    formatQuantity,
    inputUnitsForBase,
    toBase,
    type WasteInputUnit,
} from '../domain/mermas/units';
import { REASON_LABEL_KEYS, WASTE_REASONS, reasonRequiresNote } from '../domain/mermas/reasons';
import { buildWasteSummary } from '../domain/mermas/summary';
import { buildWasteExport } from '../domain/mermas/export';
import { latestCatalogSync, recentProducts, searchCatalog } from '../domain/mermas/catalog';
import {
    createWasteEntry,
    deleteWasteEntry,
    getCatalog,
    getWasteEntries,
    markWasteLoaded,
    reviewWaste,
    syncInvuCatalog,
    updateWasteEntry,
    wasteErrorKey,
} from '../services/waste';
import { formatDateTimeLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import type {
    InvuCatalogItem,
    WasteArea,
    WasteEntry,
    WasteKind,
    WasteReason,
} from '../types';
import type { UserRole } from '../domain/auth/roles';
import type { TranslationKey } from '../i18n/translations';

const { Title, Text } = Typography;
const { useBreakpoint } = Grid;

/** Roles que pueden actualizar el catálogo desde Invu. */
const CATALOG_SYNC_ROLES: readonly UserRole[] = ['consultant', 'owner', 'manager', 'floor_lead'];

const SUMMARY_PERIODS: readonly SalesPeriodKey[] = [
    'this_week',
    'last_week',
    'this_month',
    'last_month',
    'custom',
];

const AREA_BY_ROLE: Partial<Record<UserRole, WasteArea>> = {
    kitchen_lead: 'Cocina',
    floor_lead: 'Bar',
};

const bigButtonStyle: React.CSSProperties = {
    minHeight: 48,
    fontSize: 14,
};

interface EntryFormState {
    kind: WasteKind;
    item: InvuCatalogItem | null;
    quantity: number | null;
    unit: WasteInputUnit;
    reason: WasteReason | null;
    notes: string;
    day: string;
}

const emptyForm = (today: string, kind: WasteKind = 'ingredient'): EntryFormState => ({
    kind,
    item: null,
    quantity: null,
    unit: kind === 'menu_item' ? 'u' : 'g',
    reason: null,
    notes: '',
    day: today,
});

interface WasteProps {
    catalog: InvuCatalogItem[];
    entries: WasteEntry[];
    userId: string;
    role: UserRole | null;
    currency: 'usd' | 'crc';
    today: string;
    onChanged: () => Promise<void>;
}

const Waste: React.FC = () => {
    const { role, can } = useCan();
    const { session } = useAuth();
    const { activeClient } = useClient();
    const { t } = useLanguage();
    const { overrides } = useSectionAccess();
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const userId = session?.user.id ?? '';
    const today = useMemo(() => todayInCostaRica(), []);

    const canView = can('waste.view');
    const canCreate = can('waste.create');
    const canReview = can('waste.review');
    const canLoad = can('waste.load');
    const canSyncCatalog = (CATALOG_SYNC_ROLES as readonly string[]).includes(role ?? '');
    const canSeeSales = useMemo(
        () => effectiveSectionAccess(role, 'sales', overrides, can),
        [role, overrides, can]
    );

    const [catalog, setCatalog] = useState<InvuCatalogItem[]>([]);
    const [entries, setEntries] = useState<WasteEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [syncingCatalog, setSyncingCatalog] = useState(false);
    const requestRef = useRef(0);
    const tRef = useRef(t);
    tRef.current = t;

    const loadAll = useCallback(async (options?: { silent?: boolean }) => {
        const translate = tRef.current;
        if (!clientId) {
            requestRef.current += 1;
            setCatalog([]);
            setEntries([]);
            setLoading(false);
            return;
        }
        const requestId = ++requestRef.current;
        if (!options?.silent) setLoading(true);
        try {
            const [cat, rows] = await Promise.all([
                getCatalog(clientId),
                getWasteEntries(clientId, '2000-01-01', today),
            ]);
            if (requestId !== requestRef.current) return;
            setCatalog(cat);
            setEntries(rows);
        } catch (cause) {
            if (requestId !== requestRef.current) return;
            console.error(cause);
            message.error(translate('waste.loadFail'));
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, today]);

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    const handleSyncCatalog = async () => {
        if (!clientId || syncingCatalog) return;
        setSyncingCatalog(true);
        try {
            await syncInvuCatalog(clientId);
            message.success(t('waste.catalog.synced'));
            await loadAll({ silent: true });
        } catch (cause) {
            console.error(cause);
            const detail = cause instanceof Error && cause.message ? cause.message : '';
            message.error({
                content: detail
                    ? `${t('waste.catalog.syncFail')}: ${detail}`
                    : t('waste.catalog.syncFail'),
                duration: 6,
            });
        } finally {
            setSyncingCatalog(false);
        }
    };

    const defaultTab = canCreate ? 'register' : canReview ? 'review' : 'summary';
    const catalogSyncedAt = useMemo(() => latestCatalogSync(catalog), [catalog]);

    const tabItems = [
        ...(canCreate
            ? [{
                key: 'register',
                label: t('waste.tab.register'),
                children: (
                    <RegisterTab
                        catalog={catalog}
                        entries={entries}
                        userId={userId}
                        role={role}
                        currency={currency}
                        today={today}
                        onChanged={() => loadAll({ silent: true })}
                    />
                ),
            }]
            : []),
        ...(canReview
            ? [{
                key: 'review',
                label: t('waste.tab.review'),
                children: (
                    <ReviewTab
                        entries={entries}
                        userId={userId}
                        currency={currency}
                        today={today}
                        canLoad={canLoad}
                        onChanged={() => loadAll({ silent: true })}
                    />
                ),
            }]
            : []),
        ...(canView
            ? [{
                key: 'summary',
                label: t('waste.tab.summary'),
                children: (
                    <SummaryTab
                        entries={entries}
                        clientId={clientId}
                        currency={currency}
                        canSeeSales={canSeeSales}
                        today={today}
                        catalogSyncedAt={catalogSyncedAt}
                        canSyncCatalog={canSyncCatalog}
                        syncingCatalog={syncingCatalog}
                        onSyncCatalog={() => void handleSyncCatalog()}
                    />
                ),
            }]
            : []),
    ];

    return (
        <div>
            <Title level={2} style={{ margin: 0 }}>{t('waste.title')}</Title>
            <Text type="secondary">{t('waste.subtitle')}</Text>

            {loading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
                    <Spin size="large" />
                </div>
            ) : tabItems.length === 0 ? (
                <Card variant="borderless" style={{ borderRadius: 16, marginTop: 16 }}>
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('waste.loadFail')} />
                </Card>
            ) : (
                <div style={{ marginTop: 8 }}>
                    <Tabs
                        key={`${defaultTab}-${clientId}-${userId}`}
                        defaultActiveKey={defaultTab}
                        items={tabItems}
                        size={isMobile ? 'small' : 'large'}
                    />
                </div>
            )}
        </div>
    );
};

// ---------------- Registrar ----------------

const RegisterTab: React.FC<WasteProps> = ({
    catalog,
    entries,
    userId,
    role,
    currency,
    today,
    onChanged,
}) => {
    const { t, language } = useLanguage();
    const lockedArea = role ? (AREA_BY_ROLE[role] ?? null) : null;

    const [form, setForm] = useState<EntryFormState>(() => emptyForm(today));
    const [editingId, setEditingId] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [saving, setSaving] = useState(false);
    const [validation, setValidation] = useState<string | null>(null);
    const [areaChoice, setAreaChoice] = useState<WasteArea>(lockedArea ?? 'Cocina');
    const area = lockedArea ?? areaChoice;

    const minDay = addDays(today, -7);

    const recents = useMemo(
        () => recentProducts(entries, area, today)
            .map(ref => catalog.find(item => item.kind === ref.kind && item.invu_id === ref.invu_id))
            .filter((item): item is InvuCatalogItem => Boolean(item && item.kind === form.kind)),
        [entries, area, today, catalog, form.kind]
    );

    const searchResults = useMemo(
        () => searchCatalog(catalog, form.kind, query, 8),
        [catalog, form.kind, query]
    );

    const baseQuantity = useMemo(() => {
        if (form.quantity === null || form.quantity === undefined) return null;
        try {
            return toBase(form.quantity, form.unit);
        } catch {
            return null;
        }
    }, [form.quantity, form.unit]);

    const estimated = useMemo(() => {
        if (!form.item || baseQuantity === null) return null;
        return estimateCost(baseQuantity, form.item.unit_cost);
    }, [form.item, baseQuantity]);

    const resetForm = useCallback(() => {
        setEditingId(null);
        setForm(prev => ({ ...emptyForm(today, prev.kind), kind: prev.kind }));
        setQuery('');
        setValidation(null);
    }, [today]);

    const pickItem = (item: InvuCatalogItem) => {
        setForm(prev => ({
            ...prev,
            kind: item.kind,
            item,
            unit: item.unit === 'g' ? 'g' : item.unit === 'ml' ? 'ml' : 'u',
        }));
        setQuery('');
        setValidation(null);
    };

    const startEdit = (entry: WasteEntry) => {
        const item = catalog.find(c => c.kind === entry.kind && c.invu_id === entry.invu_id) ?? null;
        setEditingId(entry.id);
        setForm({
            kind: entry.kind,
            item,
            quantity: entry.quantity,
            unit: entry.unit,
            reason: entry.reason,
            notes: entry.notes,
            day: entry.day,
        });
        setValidation(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const handleSave = async () => {
        if (saving) return;
        if (!form.item) {
            setValidation(t('waste.validation.pickItem'));
            return;
        }
        let baseQty: number;
        try {
            baseQty = toBase(form.quantity ?? 0, form.unit);
        } catch {
            setValidation(t('waste.validation.quantity'));
            return;
        }
        if (!form.reason) {
            setValidation(t('waste.validation.reason'));
            return;
        }
        if (reasonRequiresNote(form.reason) && !form.notes.trim()) {
            setValidation(t('waste.errors.noteRequired'));
            return;
        }
        if (!form.day || form.day < minDay || form.day > today) {
            setValidation(t('waste.errors.dayRange'));
            return;
        }

        setSaving(true);
        setValidation(null);
        try {
            if (editingId) {
                await updateWasteEntry(editingId, {
                    day: form.day,
                    kind: form.item.kind,
                    invu_id: form.item.invu_id,
                    quantity: baseQty,
                    reason: form.reason,
                    notes: form.notes.trim(),
                });
                message.success(t('waste.updated'));
                resetForm();
            } else {
                await createWasteEntry({
                    client_id: form.item.client_id,
                    day: form.day,
                    area,
                    kind: form.item.kind,
                    invu_id: form.item.invu_id,
                    quantity: baseQty,
                    reason: form.reason,
                    notes: form.notes.trim(),
                });
                message.success(t('waste.saved'));
                // Queda listo para otro registro del mismo producto.
                setForm(prev => ({ ...prev, quantity: null, notes: '' }));
            }
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(wasteErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (entry: WasteEntry) => {
        try {
            await deleteWasteEntry(entry.id);
            message.success(t('waste.deleted'));
            if (editingId === entry.id) resetForm();
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(wasteErrorKey(cause)));
        }
    };

    const todayEntries = useMemo(
        () => entries
            .filter(entry => entry.day === today)
            .sort((a, b) => b.created_at.localeCompare(a.created_at)),
        [entries, today]
    );

    return (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
            {editingId && (
                <Alert
                    type="info"
                    showIcon
                    message={t('waste.editTitle')}
                    action={
                        <Button size="small" onClick={resetForm}>
                            {t('waste.cancelEdit')}
                        </Button>
                    }
                />
            )}

            <Alert type="warning" showIcon message={t('waste.notice.paid')} />

            {!lockedArea && (
                <div>
                    <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
                        {t('waste.area.label')}
                    </Text>
                    <Segmented
                        block
                        value={areaChoice}
                        onChange={value => setAreaChoice(value as WasteArea)}
                        options={[
                            { label: t('waste.area.Cocina'), value: 'Cocina' },
                            { label: t('waste.area.Bar'), value: 'Bar' },
                        ]}
                        style={{ maxWidth: 360 }}
                    />
                </div>
            )}

            <div>
                <Segmented
                    block
                    value={form.kind}
                    onChange={value => {
                        const kind = value as WasteKind;
                        setForm(prev => {
                            const keptItem = prev.item && prev.item.kind === kind ? prev.item : null;
                            return {
                                ...prev,
                                kind,
                                item: keptItem,
                                // Sin producto elegido: "u" para platos y "g" para ingredientes;
                                // con producto (si se conserva) manda su unidad base.
                                unit: keptItem
                                    ? keptItem.unit
                                    : kind === 'menu_item'
                                        ? 'u'
                                        : 'g',
                            };
                        });
                    }}
                    options={[
                        { label: t('waste.kind.ingredient'), value: 'ingredient' },
                        { label: t('waste.kind.menu_item'), value: 'menu_item' },
                    ]}
                    style={{ maxWidth: 420 }}
                />
            </div>

            <div>
                <Input
                    size="large"
                    prefix={<SearchOutlined />}
                    placeholder={t('waste.search.placeholder')}
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    allowClear
                />
                {recents.length > 0 && (
                    <div style={{ marginTop: 12 }}>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
                            {t('waste.recent.title')}
                        </Text>
                        <Space wrap size={[6, 6]}>
                            {recents.map(item => (
                                <Button
                                    key={`recent-${item.kind}-${item.invu_id}`}
                                    size="small"
                                    style={{ minHeight: 36, fontSize: 13 }}
                                    onClick={() => pickItem(item)}
                                >
                                    {item.name}
                                </Button>
                            ))}
                        </Space>
                    </div>
                )}

                {/* La lista sale al buscar (o si todavía no hay frecuentes) y se
                    cierra al elegir: así Cantidad y Guardar quedan a la vista. */}
                {(query.trim() !== '' || (recents.length === 0 && !form.item)) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                    {searchResults.length === 0 ? (
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {catalog.length === 0 ? t('waste.catalog.empty') : t('waste.search.empty')}
                        </Text>
                    ) : (
                        searchResults.map(item => {
                            const selected = form.item?.invu_id === item.invu_id && form.item?.kind === item.kind;
                            return (
                                <Button
                                    key={`${item.kind}-${item.invu_id}`}
                                    block
                                    type={selected ? 'primary' : 'default'}
                                    style={{ ...bigButtonStyle, height: 'auto', padding: '8px 12px', textAlign: 'left' }}
                                    onClick={() => pickItem(item)}
                                >
                                    <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%' }}>
                                        <span style={{ minWidth: 0 }}>
                                            <span style={{ display: 'block', fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                {item.name}
                                            </span>
                                            {item.code && (
                                                <span style={{ display: 'block', fontSize: 13, opacity: 0.7 }}>{item.code}</span>
                                            )}
                                        </span>
                                        <span style={{ fontSize: 13, flexShrink: 0 }}>
                                            {formatTranslation(t('waste.item.unitCost'), {
                                                cost: formatMoney(displayPrice(item.unit_cost, item.unit).amount, currency, language),
                                                unit: t(displayPrice(item.unit_cost, item.unit).unitLabelKey),
                                            })}
                                        </span>
                                    </span>
                                </Button>
                            );
                        })
                    )}
                </div>
                )}
            </div>

            {form.item && (
                <Card size="small" style={{ borderRadius: 12 }}>
                    <Text strong style={{ fontSize: 14 }}>{form.item.name}</Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {formatTranslation(t('waste.item.unitCost'), {
                                cost: formatMoney(displayPrice(form.item.unit_cost, form.item.unit).amount, currency, language),
                                unit: t(displayPrice(form.item.unit_cost, form.item.unit).unitLabelKey),
                            })}
                            {form.item.code ? ` · ${form.item.code}` : ''}
                        </Text>
                    </div>
                </Card>
            )}

            <Row gutter={[12, 12]}>
                <Col xs={14} sm={12} md={8}>
                    <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
                        {t('waste.quantity')}
                    </Text>
                    <InputNumber
                        size="large"
                        min={0}
                        step={form.unit === 'u' ? 1 : 0.1}
                        thousands={form.unit !== 'kg' && form.unit !== 'L'}
                        value={form.quantity}
                        onChange={value => setForm(prev => ({ ...prev, quantity: value }))}
                        style={{ width: '100%', minHeight: 44 }}
                        placeholder="0"
                    />
                </Col>
                <Col xs={10} sm={12} md={6}>
                    <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
                        &nbsp;
                    </Text>
                    <Select
                        size="large"
                        value={form.unit}
                        onChange={value => setForm(prev => ({ ...prev, unit: value }))}
                        style={{ width: '100%', minHeight: 44 }}
                        options={inputUnitsForBase(form.item?.unit ?? (form.kind === 'menu_item' ? 'u' : 'g')).map(unit => ({
                            label: unit,
                            value: unit,
                        }))}
                    />
                </Col>
                <Col xs={24} md={10}>
                    <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
                        {t('waste.date.label')}
                    </Text>
                    <Input
                        type="date"
                        size="large"
                        value={form.day}
                        min={minDay}
                        max={today}
                        onChange={event => setForm(prev => ({ ...prev, day: event.target.value }))}
                        style={{ minHeight: 44 }}
                    />
                </Col>
            </Row>

            {form.item && form.item.unit_cost === 0 && (
                <Alert type="warning" showIcon message={t('waste.cost.zero')} />
            )}
            {estimated !== null && form.item && form.item.unit_cost > 0 && (
                <Text strong style={{ fontSize: 14 }}>
                    {t('waste.cost.estimate')}: {formatMoney(estimated, currency, language)}
                    {baseQuantity !== null && (
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {' '}({formatQuantity(baseQuantity, form.item.unit, language)})
                        </Text>
                    )}
                </Text>
            )}

            <div>
                <Row gutter={[8, 8]}>
                    {WASTE_REASONS.map(reason => (
                        <Col key={reason} xs={12} md={8}>
                            <Button
                                block
                                type={form.reason === reason ? 'primary' : 'default'}
                                style={{ ...bigButtonStyle, height: 'auto', padding: '10px 8px', whiteSpace: 'normal' }}
                                onClick={() => {
                                    setForm(prev => ({ ...prev, reason }));
                                    setValidation(null);
                                }}
                            >
                                {t(REASON_LABEL_KEYS[reason])}
                            </Button>
                        </Col>
                    ))}
                </Row>
            </div>

            <div>
                <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
                    {t('waste.notes.label')}
                    {form.reason && reasonRequiresNote(form.reason) ? ' *' : ''}
                </Text>
                <Input.TextArea
                    rows={2}
                    value={form.notes}
                    onChange={event => setForm(prev => ({ ...prev, notes: event.target.value }))}
                    placeholder={t('waste.notes.placeholder')}
                    maxLength={500}
                />
            </div>

            {validation && <Alert type="error" showIcon message={validation} />}

            <Button
                type="primary"
                size="large"
                block
                loading={saving}
                disabled={saving}
                style={{ minHeight: 52, fontSize: 16 }}
                onClick={() => void handleSave()}
            >
                {t('waste.save')}
            </Button>

            <div>
                <Title level={5} style={{ marginTop: 8, marginBottom: 8 }}>
                    {t('waste.today.title')}
                </Title>
                {todayEntries.length === 0 ? (
                    <Text type="secondary" style={{ fontSize: 13 }}>{t('waste.today.empty')}</Text>
                ) : (
                    <Space direction="vertical" size={8} style={{ width: '100%' }}>
                        {todayEntries.map(entry => {
                            const ownPending = entry.created_by === userId && entry.status === 'registrada';
                            return (
                                <Card key={entry.id} size="small" style={{ borderRadius: 10 }}>
                                    <Row justify="space-between" align="middle" gutter={[8, 4]}>
                                        <Col xs={24} sm={16}>
                                            <Text strong style={{ fontSize: 13 }}>{entry.item_name}</Text>
                                            <div>
                                                <Text type="secondary" style={{ fontSize: 13 }}>
                                                    {formatQuantity(entry.quantity, entry.unit, language)}
                                                    {' · '}{t(REASON_LABEL_KEYS[entry.reason])}
                                                    {' · '}{formatMoney(entry.cost, currency, language)}
                                                </Text>
                                            </div>
                                        </Col>
                                        <Col xs={24} sm={8} style={{ textAlign: 'right' }}>
                                            <Space size={4} wrap>
                                                <Tag>{t(`waste.status.${entry.status}` as TranslationKey)}</Tag>
                                                {ownPending && (
                                                    <>
                                                        <Button
                                                            size="small"
                                                            icon={<EditOutlined />}
                                                            style={{ minHeight: 36 }}
                                                            onClick={() => startEdit(entry)}
                                                        >
                                                            {t('waste.edit')}
                                                        </Button>
                                                        <Popconfirm
                                                            title={t('waste.deleteConfirm')}
                                                            onConfirm={() => void handleDelete(entry)}
                                                            okText={t('waste.delete')}
                                                            cancelText={t('sales.history.close')}
                                                        >
                                                            <Button
                                                                size="small"
                                                                danger
                                                                icon={<DeleteOutlined />}
                                                                style={{ minHeight: 36 }}
                                                            >
                                                                {t('waste.delete')}
                                                            </Button>
                                                        </Popconfirm>
                                                    </>
                                                )}
                                            </Space>
                                        </Col>
                                    </Row>
                                </Card>
                            );
                        })}
                    </Space>
                )}
            </div>
        </Space>
    );
};

// ---------------- Revisar ----------------

interface ReviewTabProps {
    entries: WasteEntry[];
    userId: string;
    currency: 'usd' | 'crc';
    today: string;
    canLoad: boolean;
    onChanged: () => Promise<void>;
}

const ReviewTab: React.FC<ReviewTabProps> = ({
    entries,
    userId,
    currency,
    today,
    canLoad,
    onChanged,
}) => {
    const { t, language } = useLanguage();
    const [selected, setSelected] = useState<string[]>([]);
    const [acting, setActing] = useState(false);
    const [rejectOpen, setRejectOpen] = useState(false);
    const [rejectNote, setRejectNote] = useState('');
    const [loadTarget, setLoadTarget] = useState<string[] | null>(null);
    const [loadNumber, setLoadNumber] = useState('');

    const pending = useMemo(
        () => entries
            .filter(entry => entry.status === 'registrada')
            .sort((a, b) => a.day.localeCompare(b.day) || a.created_at.localeCompare(b.created_at)),
        [entries]
    );

    const pendingByDay = useMemo(() => {
        const grouped = new Map<string, WasteEntry[]>();
        for (const entry of pending) {
            const list = grouped.get(entry.day) ?? [];
            list.push(entry);
            grouped.set(entry.day, list);
        }
        return [...grouped.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    }, [pending]);

    const exportRows = useMemo(() => buildWasteExport(entries), [entries]);

    const toggle = (id: string, checked: boolean) => {
        setSelected(prev => (checked ? [...prev, id] : prev.filter(item => item !== id)));
    };

    const runApprove = async () => {
        if (selected.length === 0 || acting) return;
        setActing(true);
        try {
            await reviewWaste(selected, true, '');
            message.success(t('waste.review.approved'));
            setSelected([]);
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(wasteErrorKey(cause)));
        } finally {
            setActing(false);
        }
    };

    const runReject = async () => {
        if (selected.length === 0 || acting) return;
        if (!rejectNote.trim()) {
            message.warning(t('waste.review.rejectNoteRequired'));
            return;
        }
        setActing(true);
        try {
            await reviewWaste(selected, false, rejectNote.trim());
            message.success(t('waste.review.rejected'));
            setSelected([]);
            setRejectOpen(false);
            setRejectNote('');
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(wasteErrorKey(cause)));
        } finally {
            setActing(false);
        }
    };

    const copyRow = async (text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            message.success(t('waste.load.copied'));
        } catch {
            message.error(t('waste.errors.generic'));
        }
    };

    const runMarkLoaded = async () => {
        if (!loadTarget) return;
        const number = Number(loadNumber);
        if (!Number.isInteger(number) || number <= 0) {
            message.warning(t('waste.load.invalidNumber'));
            return;
        }
        setActing(true);
        try {
            await markWasteLoaded(loadTarget, number);
            message.success(t('waste.load.done'));
            setLoadTarget(null);
            setLoadNumber('');
            await onChanged();
        } catch (cause) {
            console.error(cause);
            message.error(t(wasteErrorKey(cause)));
        } finally {
            setActing(false);
        }
    };

    return (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Title level={5} style={{ margin: 0 }}>{t('waste.review.pendingTitle')}</Title>

            {pending.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('waste.review.empty')} />
            ) : (
                pendingByDay.map(([day, dayEntries]) => (
                    <div key={day}>
                        <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>
                            {day === today ? `${day} · ${t('sales.period.today')}` : day}
                        </Text>
                        <Space direction="vertical" size={8} style={{ width: '100%' }}>
                            {dayEntries.map(entry => {
                                const own = entry.created_by === userId;
                                return (
                                    <Card key={entry.id} size="small" style={{ borderRadius: 10 }}>
                                        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                                            <Checkbox
                                                checked={selected.includes(entry.id)}
                                                disabled={own}
                                                onChange={event => toggle(entry.id, event.target.checked)}
                                                style={{ marginTop: 4 }}
                                            />
                                            <div style={{ minWidth: 0, flex: 1 }}>
                                                <Text strong style={{ fontSize: 13 }}>{entry.item_name}</Text>
                                                <div>
                                                    <Text type="secondary" style={{ fontSize: 13 }}>
                                                        {entry.area} · {t(REASON_LABEL_KEYS[entry.reason])}
                                                        {' · '}{formatQuantity(entry.quantity, entry.unit, language)}
                                                    </Text>
                                                </div>
                                                <div>
                                                    <Text type="secondary" style={{ fontSize: 13 }}>
                                                        {formatTranslation(t('waste.review.byUser'), {
                                                            name: entry.created_by_name || '—',
                                                        })}
                                                        {' · '}{formatMoney(entry.cost, currency, language)}
                                                    </Text>
                                                </div>
                                                {entry.notes && (
                                                    <Text style={{ fontSize: 13 }}>{entry.notes}</Text>
                                                )}
                                                {own && (
                                                    <div>
                                                        <Text type="warning" style={{ fontSize: 13 }}>
                                                            {t('waste.review.own')}
                                                        </Text>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </Card>
                                );
                            })}
                        </Space>
                    </div>
                ))
            )}

            {pending.length > 0 && (
                <Space wrap>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        {formatTranslation(t('waste.review.selected'), { count: selected.length })}
                    </Text>
                    <Button
                        type="primary"
                        icon={<CheckOutlined />}
                        loading={acting}
                        disabled={selected.length === 0 || acting}
                        style={{ minHeight: 44 }}
                        onClick={() => void runApprove()}
                    >
                        {t('waste.review.approve')}
                    </Button>
                    <Button
                        danger
                        icon={<CloseOutlined />}
                        disabled={selected.length === 0 || acting}
                        style={{ minHeight: 44 }}
                        onClick={() => {
                            setRejectNote('');
                            setRejectOpen(true);
                        }}
                    >
                        {t('waste.review.reject')}
                    </Button>
                </Space>
            )}

            <Modal
                maskClosable={false}
                open={rejectOpen}
                title={t('waste.review.reject')}
                onOk={() => void runReject()}
                onCancel={() => setRejectOpen(false)}
                okText={t('waste.review.reject')}
                okButtonProps={{ danger: true, loading: acting }}
                cancelText={t('sales.history.close')}
            >
                <Text strong style={{ display: 'block', marginBottom: 6 }}>
                    {t('waste.review.rejectNote')} *
                </Text>
                <Input.TextArea
                    rows={3}
                    value={rejectNote}
                    onChange={event => setRejectNote(event.target.value)}
                    maxLength={500}
                    autoFocus
                />
            </Modal>

            {canLoad && (
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16 }}
                    title={<span style={{ fontSize: 16 }}>{t('waste.load.title')}</span>}
                >
                    {exportRows.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('waste.load.empty')} />
                    ) : (
                        <Space direction="vertical" size={8} style={{ width: '100%' }}>
                            {exportRows.map(row => {
                                const line = `${row.item_name} (${row.invu_id}): ${formatQuantity(row.quantity, row.unit, language)}`;
                                return (
                                    <div
                                        key={row.ids.join(',')}
                                        style={{
                                            display: 'flex',
                                            gap: 8,
                                            alignItems: 'center',
                                            flexWrap: 'wrap',
                                            padding: '8px 0',
                                            borderBottom: '1px solid #F3F4F6',
                                        }}
                                    >
                                        <div style={{ flex: 1, minWidth: 180 }}>
                                            <Text strong style={{ fontSize: 13 }}>{row.item_name}</Text>
                                            <div>
                                                <Text type="secondary" style={{ fontSize: 13 }}>
                                                    {row.day} · {row.area} · {t(REASON_LABEL_KEYS[row.reason])}
                                                    {' · '}ID {row.invu_id}
                                                    {' · '}{formatQuantity(row.quantity, row.unit, language)}
                                                </Text>
                                            </div>
                                        </div>
                                        <Button
                                            size="small"
                                            icon={<CopyOutlined />}
                                            style={{ minHeight: 36 }}
                                            onClick={() => void copyRow(line)}
                                        >
                                            {t('waste.load.copy')}
                                        </Button>
                                        <Button
                                            size="small"
                                            type="primary"
                                            style={{ minHeight: 36 }}
                                            onClick={() => {
                                                setLoadTarget(row.ids);
                                                setLoadNumber('');
                                            }}
                                        >
                                            {t('waste.load.markLoaded')}
                                        </Button>
                                    </div>
                                );
                            })}
                        </Space>
                    )}
                </Card>
            )}

            <Modal
                maskClosable={false}
                open={loadTarget !== null}
                title={t('waste.load.markLoaded')}
                onOk={() => void runMarkLoaded()}
                onCancel={() => setLoadTarget(null)}
                okText={t('waste.load.markLoaded')}
                okButtonProps={{ loading: acting }}
                cancelText={t('sales.history.close')}
            >
                <Text strong style={{ display: 'block', marginBottom: 6 }}>
                    {t('waste.load.numberLabel')}
                </Text>
                <InputNumber
                    min={1}
                    precision={0}
                    value={loadNumber === '' ? null : Number(loadNumber)}
                    onChange={value => setLoadNumber(value === null ? '' : String(value))}
                    style={{ width: '100%', minHeight: 44 }}
                    autoFocus
                />
            </Modal>
        </Space>
    );
};

// ---------------- Resumen ----------------

interface SummaryTabProps {
    entries: WasteEntry[];
    clientId: string;
    currency: 'usd' | 'crc';
    canSeeSales: boolean;
    today: string;
    catalogSyncedAt: string | null;
    canSyncCatalog: boolean;
    syncingCatalog: boolean;
    onSyncCatalog: () => void;
}

const SummaryTab: React.FC<SummaryTabProps> = ({
    entries,
    clientId,
    currency,
    canSeeSales,
    today,
    catalogSyncedAt,
    canSyncCatalog,
    syncingCatalog,
    onSyncCatalog,
}) => {
    const { t, language } = useLanguage();
    const [periodKey, setPeriodKey] = useState<SalesPeriodKey>('this_week');
    const [customDraft, setCustomDraft] = useState<{ start: string; end: string }>({ start: '', end: '' });
    const [customApplied, setCustomApplied] = useState<{ start: string; end: string } | null>(null);
    const [salesState, setSalesState] = useState<{ key: string; net: number | null } | null>(null);

    const range = useMemo(
        () => resolveSalesPeriod(periodKey, today, customApplied?.start, customApplied?.end),
        [periodKey, today, customApplied]
    );

    const salesKey = `${clientId}|${range.startDay}|${range.endDay}`;

    useEffect(() => {
        if (!canSeeSales || !clientId) return;
        let cancelled = false;
        getDailySales(clientId, range.startDay, range.endDay)
            .then(rows => {
                if (!cancelled) setSalesState({ key: salesKey, net: sumSales(rows).net });
            })
            .catch(cause => {
                if (!cancelled) {
                    console.error(cause);
                    setSalesState({ key: salesKey, net: null });
                }
            });
        return () => {
            cancelled = true;
        };
    }, [canSeeSales, clientId, range.startDay, range.endDay, salesKey]);

    // Ventas netas del rango actual; mientras cargan (o sin acceso) el % es "—".
    const netSales = salesState?.key === salesKey ? salesState.net : null;

    const periodEntries = useMemo(
        () => entries.filter(entry => entry.day >= range.startDay && entry.day <= range.endDay),
        [entries, range.startDay, range.endDay]
    );

    const summary = useMemo(
        () => buildWasteSummary(periodEntries, canSeeSales ? netSales : null),
        [periodEntries, netSales, canSeeSales]
    );

    const maxReason = Math.max(1, ...summary.byReason.map(row => row.amount));
    const maxProduct = Math.max(1, ...summary.byProduct.map(row => row.amount));

    const renderBars = (
        rows: { key: string; label: string; amount: number }[],
        max: number
    ) => (
        <Space direction="vertical" size={6} style={{ width: '100%' }}>
            {rows.map(row => (
                <div key={row.key}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <Text style={{ fontSize: 13 }}>{row.label}</Text>
                        <Text strong style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>
                            {formatMoney(row.amount, currency, language)}
                        </Text>
                    </div>
                    <div style={{ height: 8, background: '#F3F4F6', borderRadius: 4, marginTop: 2 }}>
                        <div
                            style={{
                                height: 8,
                                width: `${Math.max(2, (row.amount / max) * 100)}%`,
                                background: '#2563EB',
                                borderRadius: 4,
                            }}
                        />
                    </div>
                </div>
            ))}
        </Space>
    );

    return (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <Segmented
                    value={periodKey}
                    onChange={value => setPeriodKey(value as SalesPeriodKey)}
                    options={SUMMARY_PERIODS.map(option => ({
                        label: t(`sales.period.${option}` as TranslationKey),
                        value: option,
                    }))}
                />
                {periodKey === 'custom' && (
                    <Space size={6} wrap>
                        <Input
                            type="date"
                            value={customDraft.start}
                            onChange={event => setCustomDraft(prev => ({ ...prev, start: event.target.value }))}
                            aria-label={t('sales.period.from')}
                            style={{ width: 150 }}
                        />
                        <Text type="secondary" style={{ fontSize: 13 }}>{t('sales.period.to')}</Text>
                        <Input
                            type="date"
                            value={customDraft.end}
                            onChange={event => setCustomDraft(prev => ({ ...prev, end: event.target.value }))}
                            aria-label={t('sales.period.to')}
                            style={{ width: 150 }}
                        />
                        <Button
                            size="small"
                            disabled={!customDraft.start || !customDraft.end}
                            onClick={() => setCustomApplied({ start: customDraft.start, end: customDraft.end })}
                        >
                            {t('sales.period.apply')}
                        </Button>
                    </Space>
                )}
            </div>

            <Row gutter={[12, 12]}>
                <Col xs={12} md={6}>
                    <Card size="small" style={{ borderRadius: 12, height: '100%' }}>
                        <Text type="secondary" style={{ fontSize: 13, display: 'block' }}>
                            {t('waste.summary.total')}
                        </Text>
                        <Text strong style={{ fontSize: 18, display: 'block', marginTop: 4 }}>
                            {formatMoney(summary.total, currency, language)}
                        </Text>
                    </Card>
                </Col>
                {canSeeSales && (
                    <Col xs={12} md={6}>
                        <Card size="small" style={{ borderRadius: 12, height: '100%' }}>
                            <Text type="secondary" style={{ fontSize: 13, display: 'block' }}>
                                {t('waste.summary.percent')}
                            </Text>
                            <Text strong style={{ fontSize: 18, display: 'block', marginTop: 4 }}>
                                {summary.percentOfSales === null ? '—' : `${summary.percentOfSales}%`}
                            </Text>
                        </Card>
                    </Col>
                )}
                <Col xs={12} md={6}>
                    <Card size="small" style={{ borderRadius: 12, height: '100%' }}>
                        <Text type="secondary" style={{ fontSize: 13, display: 'block' }}>
                            {t('waste.summary.count')}
                        </Text>
                        <Text strong style={{ fontSize: 18, display: 'block', marginTop: 4 }}>
                            {summary.countedCount}
                        </Text>
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small" style={{ borderRadius: 12, height: '100%' }}>
                        <Text type="secondary" style={{ fontSize: 13, display: 'block' }}>
                            {t('waste.summary.pending')}
                        </Text>
                        <Text strong style={{ fontSize: 18, display: 'block', marginTop: 4 }}>
                            {summary.counts.registrada}
                        </Text>
                    </Card>
                </Col>
            </Row>

            {periodEntries.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('waste.summary.empty')} />
            ) : (
                <Row gutter={[12, 12]}>
                    <Col xs={24} md={12}>
                        <Card variant="borderless" style={{ borderRadius: 16 }} title={t('waste.summary.byReasonTitle')}>
                            {renderBars(
                                summary.byReason.map(row => ({
                                    ...row,
                                    label: t(REASON_LABEL_KEYS[row.key as WasteReason]),
                                })),
                                maxReason
                            )}
                        </Card>
                    </Col>
                    <Col xs={24} md={12}>
                        <Card variant="borderless" style={{ borderRadius: 16 }} title={t('waste.summary.byProductTitle')}>
                            {renderBars(summary.byProduct, maxProduct)}
                        </Card>
                    </Col>
                </Row>
            )}

            <Card variant="borderless" style={{ borderRadius: 16 }}>
                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        {catalogSyncedAt
                            ? formatTranslation(t('waste.catalog.updated'), {
                                time: formatDateTimeLabel(catalogSyncedAt, language),
                            })
                            : t('waste.catalog.empty')}
                    </Text>
                    {canSyncCatalog && (
                        <Button
                            icon={<ReloadOutlined />}
                            loading={syncingCatalog}
                            disabled={syncingCatalog}
                            style={{ minHeight: 44 }}
                            onClick={onSyncCatalog}
                        >
                            {t('waste.catalog.syncButton')}
                        </Button>
                    )}
                </Space>
            </Card>
        </Space>
    );
};

export default Waste;
