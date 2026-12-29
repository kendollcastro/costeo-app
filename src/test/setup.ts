import '@testing-library/jest-dom';
import { act, cleanup, configure } from '@testing-library/react';
import { afterAll, vi } from 'vitest';

// Bajo la suite completa los findBy* pueden tardar más de 1 s: damos margen.
configure({ asyncUtilTimeout: 5000 });

Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation(query => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
    })),
});

// Los avisos de antd (message) viven en su propia raíz de React y se cierran solos
// a los 3 s: si eso cae cuando el archivo de pruebas ya terminó, React trabaja sin
// `window` y vitest sale en 1 aunque todo pase. Aquí se cierran para TODOS los
// archivos y se espera a que React vacíe su cola.
afterAll(async () => {
    vi.useRealTimers();
    cleanup();
    if (document.querySelector('.ant-message, .ant-notification')) {
        const { message, notification } = await import('antd');
        await act(async () => {
            message.destroy();
            notification.destroy();
        });
    }
    await new Promise(resolve => { setTimeout(resolve, 50); });
});
