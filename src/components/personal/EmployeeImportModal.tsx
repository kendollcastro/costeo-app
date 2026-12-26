import React, { useRef, useState } from 'react';
import { Alert, Button, Modal, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { UploadOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { parseEmployeeCsv, type EmployeeCsvError, type EmployeeCsvRow } from '../../domain/personal/employeeCsv';
import { importEmployeesCsv } from '../../services/personal';
import { areaLabel, formatMoney, payTypeLabel } from '../../utils/personal';

const { Text } = Typography;

interface Props {
    open: boolean;
    clientId: string;
    currency: 'usd' | 'crc';
    onCancel: () => void;
    onImported: () => void;
}

const EmployeeImportModal: React.FC<Props> = ({ open, clientId, currency, onCancel, onImported }) => {
    const { t, language } = useLanguage();
    const inputRef = useRef<HTMLInputElement | null>(null);
    const [fileName, setFileName] = useState('');
    const [rows, setRows] = useState<EmployeeCsvRow[]>([]);
    const [parseErrors, setParseErrors] = useState<EmployeeCsvError[]>([]);
    const [importErrors, setImportErrors] = useState<EmployeeCsvError[]>([]);
    const [importing, setImporting] = useState(false);
    const [parsed, setParsed] = useState(false);

    const reset = () => {
        setFileName('');
        setRows([]);
        setParseErrors([]);
        setImportErrors([]);
        setParsed(false);
        if (inputRef.current) inputRef.current.value = '';
    };

    const handleCancel = () => {
        reset();
        onCancel();
    };

    const handleFile = async (file: File | undefined) => {
        if (!file) return;
        setFileName(file.name);
        setImportErrors([]);
        try {
            const content = await file.text();
            const result = parseEmployeeCsv(content);
            setRows(result.rows);
            setParseErrors(result.errors);
            setParsed(true);
        } catch {
            message.error(t('personal.import.parseFail'));
            reset();
        }
    };

    const handleImport = async () => {
        if (rows.length === 0) return;
        setImporting(true);
        setImportErrors([]);
        try {
            const result = await importEmployeesCsv(clientId, rows);
            if (result.created > 0) {
                message.success(t('personal.import.success').replace('{count}', String(result.created)));
                onImported();
            }
            if (result.errors.length > 0) {
                setImportErrors(result.errors);
            } else {
                reset();
                onCancel();
            }
        } catch (error) {
            message.error(error instanceof Error ? error.message : t('personal.saveFail'));
        } finally {
            setImporting(false);
        }
    };

    const allErrors = [...parseErrors, ...importErrors];

    const columns: ColumnsType<EmployeeCsvRow> = [
        { title: t('personal.col.name'), dataIndex: 'full_name', key: 'name' },
        {
            title: t('personal.col.area'),
            dataIndex: 'area',
            key: 'area',
            render: (value: string | undefined) => areaLabel(value, t),
        },
        {
            title: t('personal.col.payType'),
            dataIndex: 'pay_type',
            key: 'pay_type',
            render: (value: EmployeeCsvRow['pay_type']) => payTypeLabel(value, t),
        },
        {
            title: t('personal.salary.monthly'),
            dataIndex: 'monthly_salary',
            key: 'monthly_salary',
            render: (value: number | undefined) =>
                value === undefined ? '—' : formatMoney(value, currency, language),
        },
        { title: t('personal.col.clock'), dataIndex: 'clock_user_id', key: 'clock_user_id' },
    ];

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={t('personal.import.title')}
            onCancel={handleCancel}
            width={820}
            footer={[
                <Button key="cancel" onClick={handleCancel}>
                    {t('personal.cancel')}
                </Button>,
                <Button
                    key="import"
                    type="primary"
                    icon={<UploadOutlined />}
                    loading={importing}
                    disabled={rows.length === 0}
                    onClick={handleImport}
                >
                    {t('personal.import.confirm')}
                </Button>,
            ]}
            destroyOnHidden
        >
            <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
                {t('personal.import.hint')}
            </Text>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
                <input
                    ref={inputRef}
                    type="file"
                    accept=".csv,text/csv,text/plain"
                    aria-label={t('personal.import.select')}
                    onChange={event => handleFile(event.target.files?.[0])}
                    style={{ display: 'none' }}
                />
                <Button icon={<UploadOutlined />} onClick={() => inputRef.current?.click()}>
                    {t('personal.import.select')}
                </Button>
                {fileName && <Tag>{fileName}</Tag>}
            </div>

            {parsed && (
                <Alert
                    type={allErrors.length > 0 ? 'warning' : 'success'}
                    showIcon
                    style={{ marginBottom: 12 }}
                    message={
                        <span>
                            {t('personal.import.preview').replace('{count}', String(rows.length))}
                            {allErrors.length > 0
                                ? ` · ${t('personal.import.errors').replace('{count}', String(allErrors.length))}`
                                : ''}
                        </span>
                    }
                />
            )}

            {rows.length > 0 && (
                <Table
                    size="small"
                    rowKey="line"
                    columns={columns}
                    dataSource={rows}
                    pagination={false}
                    scroll={{ x: 640, y: 260 }}
                />
            )}

            {allErrors.length > 0 && (
                <div
                    style={{
                        marginTop: 12,
                        maxHeight: 160,
                        overflow: 'auto',
                        border: '1px solid #FDE68A',
                        background: '#FFFBEB',
                        borderRadius: 8,
                        padding: '8px 12px',
                    }}
                >
                    {allErrors.map((error, index) => (
                        <div key={`${error.line}-${index}`} style={{ fontSize: 13, color: '#92400E' }}>
                            {t('personal.import.line')} {error.line}: {error.message}
                        </div>
                    ))}
                </div>
            )}
        </Modal>
    );
};

export default EmployeeImportModal;
