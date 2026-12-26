import React, { useMemo, useState } from 'react';
import { Button, Empty, Segmented, Select, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useClient } from '../../contexts/ClientContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatMoney } from '../../utils/personal';
import {
    ALL_CATEGORIES,
    UNCATEGORIZED_CATEGORY,
    aggregateItems,
    filterItemsByCategory,
    getItemCategories,
    rankItems,
    type AggregatedItem,
    type ItemRankingMetric,
} from '../../domain/ventas/breakdowns';
import type { InvuDailyItem } from '../../types';

const { Text } = Typography;
const { Option } = Select;

const TOP_ITEMS_LIMIT = 10;

interface RankedItem extends AggregatedItem {
    rank: number;
}

interface SalesItemsTableProps {
    items: InvuDailyItem[];
}

/**
 * Platos vendidos del periodo: top 10 con interruptor Por cantidad / Por monto,
 * filtro por categoría y opción de ver todos (paginado).
 */
const SalesItemsTable: React.FC<SalesItemsTableProps> = ({ items }) => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const currency = activeClient?.currency ?? 'crc';

    const [metric, setMetric] = useState<ItemRankingMetric>('quantity');
    const [category, setCategory] = useState<string>(ALL_CATEGORIES);
    const [showAll, setShowAll] = useState(false);

    const aggregated = useMemo(() => aggregateItems(items), [items]);
    const categories = useMemo(() => getItemCategories(aggregated), [aggregated]);
    const hasUncategorized = useMemo(
        () => aggregated.some(item => !item.category.trim()),
        [aggregated]
    );

    const ranked = useMemo(
        () => rankItems(
            filterItemsByCategory(aggregated, category),
            metric,
            showAll ? undefined : TOP_ITEMS_LIMIT
        ),
        [aggregated, category, metric, showAll]
    );

    const dataSource = useMemo<RankedItem[]>(
        () => ranked.map((item, index) => ({ ...item, rank: index + 1 })),
        [ranked]
    );

    const columns: ColumnsType<RankedItem> = [
        {
            title: '#',
            dataIndex: 'rank',
            key: 'rank',
            width: 48,
            render: (rank: number) => (
                <Text type="secondary" style={{ fontSize: 13 }}>{rank}</Text>
            ),
        },
        {
            title: t('sales.items.name'),
            dataIndex: 'name',
            key: 'name',
            ellipsis: true,
            render: (name: string, row) => (
                <div style={{ minWidth: 0 }}>
                    <Text strong style={{ fontSize: 13 }}>{name}</Text>
                    {row.subcategory && (
                        <div>
                            <Text type="secondary" style={{ fontSize: 13 }}>{row.subcategory}</Text>
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: t('sales.items.category'),
            dataIndex: 'category',
            key: 'category',
            width: 140,
            responsive: ['md'],
            ellipsis: true,
            render: (value: string) => value.trim() || '—',
        },
        {
            title: t('sales.items.quantity'),
            dataIndex: 'quantity',
            key: 'quantity',
            width: 96,
            align: 'right',
            render: (quantity: number) => (
                <Text style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {new Intl.NumberFormat(language === 'en' ? 'en-US' : 'es-CR', {
                        maximumFractionDigits: 2,
                    }).format(quantity)}
                </Text>
            ),
        },
        {
            title: t('sales.items.net'),
            dataIndex: 'net',
            key: 'net',
            width: 128,
            align: 'right',
            render: (net: number) => (
                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(net, currency, language)}
                </Text>
            ),
        },
    ];

    if (aggregated.length === 0) {
        return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('sales.items.empty')} />;
    }

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Space wrap size={[8, 8]}>
                <Segmented
                    value={metric}
                    onChange={value => setMetric(value as ItemRankingMetric)}
                    options={[
                        { label: t('sales.items.metric.quantity'), value: 'quantity' },
                        { label: t('sales.items.metric.net'), value: 'net' },
                    ]}
                />
                <Select
                    value={category}
                    onChange={setCategory}
                    style={{ minWidth: 168 }}
                    aria-label={t('sales.items.category')}
                >
                    <Option value={ALL_CATEGORIES}>{t('sales.items.allCategories')}</Option>
                    {categories.map(item => (
                        <Option key={item} value={item}>{item}</Option>
                    ))}
                    {hasUncategorized && (
                        <Option value={UNCATEGORIZED_CATEGORY}>{t('sales.items.uncategorized')}</Option>
                    )}
                </Select>
                <Button type="link" size="small" onClick={() => setShowAll(prev => !prev)}>
                    {showAll ? t('sales.items.top') : t('sales.items.viewAll')}
                </Button>
            </Space>

            <Table<RankedItem>
                rowKey="item_id"
                size="small"
                columns={columns}
                dataSource={dataSource}
                pagination={showAll
                    ? { pageSize: TOP_ITEMS_LIMIT, hideOnSinglePage: true, size: 'small' }
                    : false}
            />
        </div>
    );
};

export default SalesItemsTable;
