import React, { useMemo, useRef, useState } from 'react';
import { Alert, Button, Input, Modal, Progress, Space, Typography, message } from 'antd';
import { StopOutlined, SyncOutlined } from '@ant-design/icons';
import { useClient } from '../../contexts/ClientContext';
import { useLanguage } from '../../contexts/LanguageContext';
import {
    DEFAULT_HISTORY_START,
    buildHistoryWindows,
    formatSalesDayRange,
    isISODate,
    todayInCostaRica,
} from '../../domain/ventas/periods';
import { syncInvuSalesHistoryWindow } from '../../services/invuSales';
import { formatTranslation } from '../../utils/planilla';

const { Text } = Typography;

type WindowStatus = 'done' | 'failed';

interface HistoryLoadModalProps {
    open: boolean;
    onClose: () => void;
    /** Se llama cuando todas las ventanas terminaron bien. */
    onCompleted: () => void;
}

/**
 * Carga de historial de ventas (solo consultant): ventanas de 31 días hacia
 * atrás desde hoy, una a la vez, con progreso, botón para detener y reintento
 * de la ventana fallida. Siempre con sales_only para no importar cuentas
 * personales viejas ni tocar el 10% de servicio.
 */
const HistoryLoadModal: React.FC<HistoryLoadModalProps> = ({ open, onClose, onCompleted }) => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const clientId = activeClient?.id ?? '';
    const locale = language === 'en' ? 'en-US' : 'es-CR';

    const [startDate, setStartDate] = useState<string>(DEFAULT_HISTORY_START);
    const [statuses, setStatuses] = useState<Record<number, WindowStatus>>({});
    const [currentIndex, setCurrentIndex] = useState<number | null>(null);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const stopRef = useRef(false);

    const today = useMemo(() => todayInCostaRica(), []);
    const windows = useMemo(
        () => (isISODate(startDate) ? buildHistoryWindows(startDate, today) : []),
        [startDate, today]
    );

    // Al cambiar de restaurante, fecha inicial o reabrir el modal, se reinicia el progreso.
    const resetRun = () => {
        setStatuses({});
        setCurrentIndex(null);
        setError(null);
        stopRef.current = true;
    };

    const handleStartDateChange = (value: string) => {
        setStartDate(value);
        if (!running) resetRun();
    };

    const handleClose = () => {
        if (running) return;
        resetRun();
        onClose();
    };

    const doneCount = useMemo(
        () => Object.values(statuses).filter(status => status === 'done').length,
        [statuses]
    );
    const failedIndex = useMemo(
        () => windows.findIndex((_, index) => statuses[index] === 'failed'),
        [windows, statuses]
    );
    const nextIndex = useMemo(
        () => windows.findIndex((_, index) => statuses[index] !== 'done'),
        [windows, statuses]
    );
    const percent = windows.length > 0 ? Math.round((doneCount / windows.length) * 100) : 0;

    const runFrom = async (startIndex: number) => {
        if (running || startIndex < 0 || startIndex >= windows.length || !clientId) return;
        setRunning(true);
        setError(null);
        stopRef.current = false;

        let index = startIndex;
        let failed = false;
        while (index < windows.length && !stopRef.current) {
            const win = windows[index];
            setCurrentIndex(index);
            try {
                await syncInvuSalesHistoryWindow(clientId, win.endDay, win.days);
                setStatuses(prev => ({ ...prev, [index]: 'done' }));
                index += 1;
            } catch (cause) {
                const detail = cause instanceof Error && cause.message ? cause.message : '';
                setStatuses(prev => ({ ...prev, [index]: 'failed' }));
                setError(detail || t('sales.history.failedGeneric'));
                failed = true;
                break;
            }
        }

        setCurrentIndex(null);
        setRunning(false);
        if (failed) return;
        if (stopRef.current) {
            message.info(t('sales.history.stopped'));
            return;
        }
        message.success(t('sales.history.done'));
        onCompleted();
    };

    const handleStop = () => {
        stopRef.current = true;
    };

    const activeRangeLabel = currentIndex !== null && windows[currentIndex]
        ? formatSalesDayRange(windows[currentIndex].startDay, windows[currentIndex].endDay, locale)
        : null;

    const primaryLabel = failedIndex >= 0 || (error !== null && nextIndex >= 0)
        ? t('sales.history.retry')
        : t('sales.history.start');

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={t('sales.history.title')}
            onCancel={handleClose}
            footer={null}
            destroyOnHidden
            width={480}
        >
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <Text type="secondary" style={{ fontSize: 13 }}>
                    {t('sales.history.description')}
                </Text>

                <div>
                    <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                        {t('sales.history.startDate')}
                    </Text>
                    <Input
                        type="date"
                        value={startDate}
                        disabled={running}
                        onChange={event => handleStartDateChange(event.target.value || DEFAULT_HISTORY_START)}
                        aria-label={t('sales.history.startDate')}
                        style={{ maxWidth: 220 }}
                    />
                </div>

                {windows.length === 0 && (
                    <Alert type="warning" showIcon message={t('sales.history.invalidStart')} />
                )}

                {windows.length > 0 && (
                    <>
                        <div>
                            <div style={{ marginBottom: 4 }}>
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {formatTranslation(t('sales.history.windowDone'), {
                                        done: doneCount,
                                        total: windows.length,
                                    })}
                                </Text>
                            </div>
                            <Progress percent={percent} size="small" />
                            {(currentIndex !== null || activeRangeLabel) && (
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {formatTranslation(t('sales.history.progress'), {
                                        index: (currentIndex ?? doneCount) + 1,
                                        total: windows.length,
                                        range: activeRangeLabel ?? '',
                                    })}
                                </Text>
                            )}
                        </div>

                        {error !== null && (
                            <Alert
                                type="error"
                                showIcon
                                message={t('sales.history.failed')}
                                description={error}
                            />
                        )}

                        <Space wrap>
                            {!running ? (
                                <Button
                                    type="primary"
                                    icon={<SyncOutlined />}
                                    disabled={nextIndex < 0 || nextIndex >= windows.length}
                                    onClick={() => void runFrom(nextIndex)}
                                >
                                    {primaryLabel}
                                </Button>
                            ) : (
                                <Button
                                    danger
                                    icon={<StopOutlined />}
                                    onClick={handleStop}
                                >
                                    {t('sales.history.stop')}
                                </Button>
                            )}
                            <Button disabled={running} onClick={handleClose}>
                                {t('sales.history.close')}
                            </Button>
                        </Space>
                    </>
                )}
            </Space>
        </Modal>
    );
};

export default HistoryLoadModal;
