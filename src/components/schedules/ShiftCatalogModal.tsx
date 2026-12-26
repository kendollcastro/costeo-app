import React, { useCallback, useEffect, useState } from 'react';
import { Button, Input, Modal, Space, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import type { ShiftCatalogItem } from '../../types';
import {
    createShift,
    deleteShift,
    getShiftCatalog,
    updateShift,
} from '../../services/personal';
import { areaLabel } from '../../utils/personal';

const { Text } = Typography;

interface Props {
    open: boolean;
    clientId: string;
    area: string;
    onCancel: () => void;
    onChanged: () => void;
}

const ShiftCatalogModal: React.FC<Props> = ({ open, clientId, area, onCancel, onChanged }) => {
    const { t } = useLanguage();
    const [items, setItems] = useState<ShiftCatalogItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [label, setLabel] = useState('');
    const [adding, setAdding] = useState(false);

    const load = useCallback(async () => {
        if (!clientId) return;
        setLoading(true);
        try {
            const all = await getShiftCatalog(clientId);
            setItems(all.filter(item => item.area === area));
        } catch (error) {
            console.error(error);
            message.error(t('schedules.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [clientId, area, t]);

    useEffect(() => {
        if (open) {
            setLabel('');
            load();
        }
    }, [open, load]);

    const handleAdd = async () => {
        const trimmed = label.trim();
        if (!trimmed) return;
        setAdding(true);
        try {
            await createShift(clientId, { area, label: trimmed, active: true });
            setLabel('');
            await load();
            onChanged();
            message.success(t('schedules.catalog.saved'));
        } catch (error) {
            const text = error instanceof Error ? error.message : '';
            const duplicate = /duplicate|unique|23505/i.test(text);
            message.error(duplicate ? t('schedules.catalog.duplicate') : t('schedules.catalog.addFail'));
        } finally {
            setAdding(false);
        }
    };

    const handleToggle = async (item: ShiftCatalogItem) => {
        try {
            await updateShift(item.id, { active: !item.active });
            await load();
            onChanged();
        } catch (error) {
            console.error(error);
            message.error(t('schedules.catalog.addFail'));
        }
    };

    const handleDelete = async (item: ShiftCatalogItem) => {
        try {
            await deleteShift(item.id);
            await load();
            onChanged();
        } catch (error) {
            console.error(error);
            message.error(t('schedules.catalog.addFail'));
        }
    };

    const columns: ColumnsType<ShiftCatalogItem> = [
        {
            title: t('schedules.catalog.label'),
            dataIndex: 'label',
            key: 'label',
            render: (value: string) => <Text strong>{value}</Text>,
        },
        {
            title: t('personal.col.status'),
            dataIndex: 'active',
            key: 'active',
            width: 120,
            render: (active: boolean) => (
                <Tag color={active ? 'green' : 'default'}>
                    {active ? t('personal.active') : t('personal.inactive')}
                </Tag>
            ),
        },
        {
            title: t('personal.col.actions'),
            key: 'actions',
            width: 210,
            render: (_, item) => (
                <Space size={4} wrap>
                    <Button size="small" onClick={() => handleToggle(item)}>
                        {item.active ? t('schedules.catalog.deactivate') : t('schedules.catalog.activate')}
                    </Button>
                    <Button
                        size="small"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleDelete(item)}
                    />
                </Space>
            ),
        },
    ];

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={`${t('schedules.catalog')} · ${areaLabel(area, t)}`}
            onCancel={onCancel}
            footer={<Button onClick={onCancel}>{t('personal.cancel')}</Button>}
            width={580}
            destroyOnHidden
        >
            <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                {t('schedules.catalog.title')}
            </Text>

            <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
                <Input
                    value={label}
                    placeholder={t('schedules.catalog.label')}
                    onChange={event => setLabel(event.target.value)}
                    onPressEnter={handleAdd}
                />
                <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    loading={adding}
                    disabled={!label.trim()}
                    onClick={handleAdd}
                >
                    {t('schedules.catalog.add')}
                </Button>
            </Space.Compact>

            <Table<ShiftCatalogItem>
                rowKey="id"
                size="small"
                columns={columns}
                dataSource={items}
                loading={loading}
                pagination={false}
                locale={{ emptyText: t('schedules.catalog.empty') }}
            />
        </Modal>
    );
};

export default ShiftCatalogModal;
