import React from 'react';
import { Button, Result } from 'antd';
import { LogoutOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';

interface AccountNoAccessProps {
    onSignOut: () => void | Promise<void>;
}

/** Cuenta sin rol válido o sin restaurante asignado: mensaje claro y salida. */
const AccountNoAccess: React.FC<AccountNoAccessProps> = ({ onSignOut }) => {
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
                status="warning"
                title={t('account.noAccessTitle')}
                subTitle={t('account.noAccessDescription')}
                extra={
                    <Button
                        type="primary"
                        icon={<LogoutOutlined />}
                        style={{ minHeight: 44 }}
                        onClick={() => void onSignOut()}
                    >
                        {t('account.signOut')}
                    </Button>
                }
            />
        </div>
    );
};

export default AccountNoAccess;
