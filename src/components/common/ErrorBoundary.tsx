import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { translations, type Language } from '../../i18n/translations';
import { claimChunkReload, isChunkLoadError } from '../../utils/chunkReload';

interface Props {
    children?: ReactNode;
}

interface State {
    hasError: boolean;
    error: Error | null;
    newVersion: boolean;
}

/** El boundary está fuera del LanguageProvider: lee el idioma guardado. */
const currentLanguage = (): Language => {
    const stored = localStorage.getItem('horizon_hill_lang');
    return stored === 'en' ? 'en' : 'es';
};

const label = (key: 'app.newVersion' | 'app.reload' | 'app.error'): string =>
    translations[currentLanguage()][key];

class ErrorBoundary extends Component<Props, State> {
    public state: State = {
        hasError: false,
        error: null,
        newVersion: false,
    };

    public static getDerivedStateFromError(error: Error): Partial<State> {
        return { hasError: true, error };
    }

    public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error('Uncaught error:', error, errorInfo);
        // Chunk viejo tras publicar una versión nueva: recargar una sola vez.
        if (isChunkLoadError(error) && claimChunkReload(localStorage)) {
            window.location.reload();
            return;
        }
        if (isChunkLoadError(error)) {
            this.setState({ newVersion: true });
        }
    }

    public render() {
        // Nunca pantalla en blanco: un chunk viejo (versión nueva publicada) y
        // cualquier error no recuperable ofrecen recargar.
        if (this.state.newVersion || this.state.hasError) {
            const message = this.state.newVersion ? label('app.newVersion') : label('app.error');
            return (
                <div style={{ padding: 24, textAlign: 'center' }}>
                    <p style={{ fontSize: 16, marginBottom: 16 }}>{message}</p>
                    <button
                        type="button"
                        onClick={() => window.location.reload()}
                        style={{
                            minHeight: 44,
                            padding: '0 20px',
                            fontSize: 14,
                            borderRadius: 8,
                            border: 'none',
                            background: '#2563EB',
                            color: 'white',
                            cursor: 'pointer',
                        }}
                    >
                        {label('app.reload')}
                    </button>
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;
