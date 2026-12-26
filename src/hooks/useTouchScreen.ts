import { useSyncExternalStore } from 'react';

const QUERY = '(pointer: coarse)';

const mediaQuery = (): MediaQueryList | null =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;

const subscribe = (onChange: () => void): (() => void) => {
    const media = mediaQuery();
    media?.addEventListener?.('change', onChange);
    return () => media?.removeEventListener?.('change', onChange);
};

/** ¿Se usa con el dedo? (iPad o celular; una laptop con mouse no). */
export const useTouchScreen = (): boolean =>
    useSyncExternalStore(subscribe, () => mediaQuery()?.matches ?? false, () => false);
