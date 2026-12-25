import React from 'react';
import { Result } from 'antd';
import { translations, type Language } from '../../i18n/translations';

const currentLanguage = (): Language => {
    const stored = localStorage.getItem('horizon_hill_lang');
    return stored === 'en' ? 'en' : 'es';
};

/**
 * Faltan VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY.
 * Nunca se muestran los valores ni detalles de configuración.
 */
const ConfigMissing: React.FC = () => {
    const lang = currentLanguage();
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
                title={translations[lang]['config.missing.title']}
                subTitle={translations[lang]['config.missing.description']}
            />
        </div>
    );
};

export default ConfigMissing;
