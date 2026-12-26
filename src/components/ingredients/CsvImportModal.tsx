import React, { useState } from 'react';
import { Modal, Upload, Button, Typography, message, Table, Alert } from 'antd';
import { InboxOutlined, DownloadOutlined, ImportOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { parseIngredientCsv, importIngredientsFromCsv, type ImportRow } from '../../services/ingredientImport';

const { Dragger } = Upload;
const { Text } = Typography;

interface CsvImportModalProps {
    visible: boolean;
    onClose: () => void;
    onSuccess: () => void;
}

const CSV_TEMPLATE = 'name,unit,price,stock,yield,min_stock,max_stock,category\nLomo de Res,kg,12000,12.5,85,5,20,meats\nCebolla Morada,kg,1500,3.2,90,2,10,produce';

const CsvImportModal: React.FC<CsvImportModalProps> = ({ visible, onClose, onSuccess }) => {
    const { t } = useLanguage();
    const [rows, setRows] = useState<ImportRow[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const handleFile = (file: File) => {
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const parsed = parseIngredientCsv(reader.result as string);
                if (parsed.length === 0) {
                    setError(t('csv.empty'));
                    setRows([]);
                } else {
                    setRows(parsed);
                    setError('');
                }
            } catch (e) {
                setRows([]);
                setError(e instanceof Error ? e.message : t('csv.error'));
            }
        };
        reader.readAsText(file, 'utf-8');
        return false;
    };

    const handleDownloadTemplate = () => {
        const blob = new Blob([CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'inventario_plantilla.csv';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const handleImport = async () => {
        if (rows.length === 0) return;
        setLoading(true);
        try {
            const result = await importIngredientsFromCsv(rows);
            message.success(
                `${t('csv.imported')}: ${result.created} ${t('csv.created')}, ${result.updated} ${t('csv.updated')}, ${result.skipped} ${t('csv.skipped')}`
            );
            onSuccess();
            setRows([]);
            onClose();
        } catch (e) {
            console.error(e);
            message.error(t('csv.importFail'));
        } finally {
            setLoading(false);
        }
    };

    const handleClose = () => {
        setRows([]);
        setError('');
        onClose();
    };

    const columns = [
        { title: t('csv.col.name'), dataIndex: 'name', key: 'name' },
        { title: t('csv.col.unit'), dataIndex: 'unit', key: 'unit', width: 80 },
        { title: t('csv.col.price'), dataIndex: 'price', key: 'price', width: 100, render: (v: number | undefined) => v ?? '—' },
        { title: t('csv.col.stock'), dataIndex: 'stock', key: 'stock', width: 80, render: (v: number | undefined) => v ?? '—' },
        { title: t('csv.col.category'), dataIndex: 'category', key: 'category', width: 120 },
    ];

    return (
        <Modal
            maskClosable={false}
            title={t('csv.title')}
            open={visible}
            onCancel={handleClose}
            width={720}
            footer={[
                <Button key="template" icon={<DownloadOutlined />} onClick={handleDownloadTemplate} style={{ float: 'left' }}>
                    {t('csv.template')}
                </Button>,
                <Button key="cancel" onClick={handleClose}>
                    {t('ing.modal.cancel')}
                </Button>,
                <Button
                    key="import"
                    type="primary"
                    icon={<ImportOutlined />}
                    loading={loading}
                    disabled={rows.length === 0}
                    onClick={handleImport}
                >
                    {t('csv.import')} {rows.length > 0 && `(${rows.length})`}
                </Button>
            ]}
        >
            <Dragger
                accept=".csv,text/csv"
                beforeUpload={handleFile}
                showUploadList={false}
                style={{ borderRadius: 12, background: '#F9FAFB', padding: 12 }}
            >
                <p className="ant-upload-drag-icon">
                    <InboxOutlined style={{ fontSize: 40, color: '#2563EB' }} />
                </p>
                <p className="ant-upload-text" style={{ fontWeight: 600 }}>{t('csv.drop')}</p>
                <p className="ant-upload-hint" style={{ fontSize: 13 }}>{t('csv.dropHint')}</p>
            </Dragger>

            {error && (
                <Alert type="error" showIcon message={error} style={{ marginTop: 16 }} />
            )}

            {rows.length > 0 && (
                <>
                    <Alert
                        type="info"
                        showIcon
                        message={`${t('csv.preview')}: ${rows.length} ${t('csv.rows')}`}
                        style={{ marginTop: 16 }}
                    />
                    <Table
                        dataSource={rows.slice(0, 5)}
                        columns={columns}
                        pagination={false}
                        size="small"
                        style={{ marginTop: 12 }}
                        rowKey={(_, index) => String(index)}
                    />
                    {rows.length > 5 && (
                        <Text type="secondary" style={{ fontSize: 13, display: 'block', marginTop: 8 }}>
                            {t('csv.showingFirst')} 5 {t('csv.of')} {rows.length}
                        </Text>
                    )}
                </>
            )}
        </Modal>
    );
};

export default CsvImportModal;
