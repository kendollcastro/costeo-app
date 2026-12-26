import type { ThemeConfig } from 'antd';

/**
 * Tema de toda la app. En pantallas táctiles (iPad, celular) los controles
 * miden 44 px; con mouse quedan en el tamaño normal de Ant Design.
 * Cambiar el tamaño de los botones se hace AQUÍ, no pantalla por pantalla.
 */
export const buildAppTheme = (touch: boolean): ThemeConfig => ({
    token: {
        colorPrimary: '#2563EB',
        fontFamily: 'Inter, sans-serif',
        borderRadius: 6,
        fontSizeSM: 13,
        // Contraste mínimo 4,5:1 sobre blanco y sobre el gris del fondo.
        colorTextSecondary: '#595F69',
        colorTextDescription: '#595F69',
        colorWarning: '#B45309',
        colorSuccess: '#15803D',
        ...(touch ? {
            controlHeight: 44,
            controlHeightSM: 40,
            controlHeightLG: 48,
            controlInteractiveSize: 22,
        } : {}),
    },
    components: {
        Layout: {
            siderBg: '#001529', // Dark Sider
            headerBg: '#ffffff',
            bodyBg: '#f0f2f5',
        },
        ...(touch ? {
            Button: { paddingInlineSM: 12 },
            Input: { paddingBlock: 9 },
            InputNumber: { paddingBlock: 9 },
            Switch: { trackHeight: 28, trackMinWidth: 52, handleSize: 24 },
            DatePicker: { cellHeight: 38, cellWidth: 42 },
        } : {}),
    },
});
