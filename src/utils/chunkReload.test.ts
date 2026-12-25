import { describe, it, expect } from 'vitest';
import {
    CHUNK_RELOAD_COOLDOWN_MS,
    CHUNK_RELOAD_FLAG,
    claimChunkReload,
    clearChunkReloadFlag,
    isChunkLoadError,
} from './chunkReload';

const memoryStorage = () => {
    const data = new Map<string, string>();
    return {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => void data.set(key, value),
        removeItem: (key: string) => void data.delete(key),
    };
};

describe('chunk load errors', () => {
    it('recognizes dynamic import failures', () => {
        expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: http://x/assets/a.js'))).toBe(true);
        expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
        expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true);
        expect(isChunkLoadError('Loading chunk 123 failed')).toBe(true);
        expect(isChunkLoadError(new Error('ChunkLoadError: Loading chunk 5 failed'))).toBe(true);
    });

    it('recognizes HTML-instead-of-JavaScript MIME errors across browsers', () => {
        // Chrome / Edge
        expect(isChunkLoadError(new Error(
            'Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html". Strict MIME type checking is enforced for module scripts per HTML spec.'
        ))).toBe(true);
        // Firefox
        expect(isChunkLoadError(new Error(
            'Loading module from “https://app.example/assets/index-abc.js” was blocked because of a disallowed MIME type (“text/html”).'
        ))).toBe(true);
        expect(isChunkLoadError(new Error('not a valid JavaScript MIME type'))).toBe(true);
        // Safari suele fallar al parsear el HTML como JS.
        expect(isChunkLoadError(new Error("SyntaxError: Unexpected token '<'"))).toBe(true);
    });

    it('ignores unrelated errors', () => {
        expect(isChunkLoadError(new Error('Network request failed'))).toBe(false);
        expect(isChunkLoadError(new Error('CLOSING_FORBIDDEN'))).toBe(false);
        expect(isChunkLoadError(null)).toBe(false);
        expect(isChunkLoadError(undefined)).toBe(false);
    });
});

describe('single reload claim', () => {
    it('allows the reload only once within the cooldown window', () => {
        const storage = memoryStorage();
        const t0 = 1_000_000;
        expect(claimChunkReload(storage, t0)).toBe(true);
        expect(storage.getItem(CHUNK_RELOAD_FLAG)).toBe(String(t0));
        // Un segundo fallo inmediato no vuelve a recargar (evita el bucle).
        expect(claimChunkReload(storage, t0 + 1)).toBe(false);
        expect(claimChunkReload(storage, t0 + CHUNK_RELOAD_COOLDOWN_MS - 1)).toBe(false);
    });

    it('allows reloading again after the cooldown (a later deploy)', () => {
        const storage = memoryStorage();
        const t0 = 1_000_000;
        expect(claimChunkReload(storage, t0)).toBe(true);
        expect(claimChunkReload(storage, t0 + CHUNK_RELOAD_COOLDOWN_MS)).toBe(true);
    });

    it('allows reloading again after clearing the flag', () => {
        const storage = memoryStorage();
        const t0 = 1_000_000;
        expect(claimChunkReload(storage, t0)).toBe(true);
        clearChunkReloadFlag(storage);
        expect(storage.getItem(CHUNK_RELOAD_FLAG)).toBeNull();
        expect(claimChunkReload(storage, t0 + 1)).toBe(true);
    });

    it('never reloads when storage is unavailable', () => {
        const broken = {
            getItem: () => { throw new Error('denied'); },
            setItem: () => { throw new Error('denied'); },
            removeItem: () => { throw new Error('denied'); },
        };
        expect(claimChunkReload(broken)).toBe(false);
        expect(() => clearChunkReloadFlag(broken)).not.toThrow();
    });
});
