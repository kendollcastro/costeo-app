import React from 'react';
import { Button, Dropdown, Typography, message } from 'antd';
import { EllipsisOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';

const { Text } = Typography;

/** Lo que casi no se usa va detrás de "⋯": no se toca sin querer. */
const MoreMenu: React.FC<{ fullNumber?: string; voidLabel?: string; onVoid?: () => void }> = ({ fullNumber, voidLabel, onVoid }) => {
    const { t } = useLanguage();
    const copy = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            message.success(t('payables.pay.copied'));
        } catch {
            message.error(t('payables.errors.generic'));
        }
    };
    const items = [
        ...(fullNumber ? [{
            key: 'number',
            label: <>{t('payables.copyNumber')}<br /><Text type="secondary" style={{ fontSize: 13 }}>{fullNumber}</Text></>,
            onClick: () => void copy(fullNumber),
        }] : []),
        ...(onVoid ? [{ key: 'void', danger: true, label: voidLabel, onClick: onVoid, style: { minHeight: 44 } }] : []),
    ];
    if (items.length === 0) return <span />;
    return (
        <Dropdown trigger={['click']} placement="bottomRight" menu={{ items }}>
            <Button type="text" icon={<EllipsisOutlined />} aria-label={t('payables.more')} style={{ minWidth: 44, minHeight: 44 }} />
        </Dropdown>
    );
};

export default MoreMenu;
