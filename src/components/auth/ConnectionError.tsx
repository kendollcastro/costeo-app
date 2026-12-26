import React from 'react';
import { Button, Result, Space } from 'antd';
import { LogoutOutlined, ReloadOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';

interface ConnectionErrorProps {
    onRetry: () => void | Promise<void>;
    onSignOut: () => void | Promise<void>;
}

/** No se pudo conectar: aviso claro con Reintentar y Salir (antes de "sin acceso"). */
const ConnectionError: React.FC<ConnectionErrorProps> = ({ onRetry, onSignOut }) => {
    const { t } = useLanguage();
    return (
        <div
            style={{
                minHeight: '100vh',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 24,
                background: '#F0F2F5',
            }}
        >
            <Result
                status="error"
                title={t('account.connectionTitle')}
                subTitle={t('account.connectionDescription')}
                extra={
                    <Space wrap>
                        <Button
                            type="primary"
                            icon={<ReloadOutlined />}
                            style={{ minHeight: 44 }}
                            onClick={() => void onRetry()}
                        >
                            {t('payment.retry')}
                        </Button>
                        <Button
                            icon={<LogoutOutlined />}
                            style={{ minHeight: 44 }}
                            onClick={() => void onSignOut()}
                        >
                            {t('account.signOut')}
                        </Button>
                    </Space>
                }
            />
        </div>
    );
};

export default ConnectionError;
