/**
 * Recarga única cuando una importación dinámica falla porque se publicó una
 * versión nueva (chunk viejo que ya no existe en el servidor).
 * - En el primer fallo se recarga la página (una sola vez dentro de la ventana
 *   de enfriamiento).
 * - Si vuelve a fallar dentro de ese lapso, la UI muestra "Hay una versión
 *   nueva" con Recargar, sin recargar sola: nunca pantalla en blanco ni bucle.
 * - Pasado el enfriamiento, un fallo nuevo (otro despliegue) puede recargar otra vez.
 */
export const CHUNK_RELOAD_FLAG = 'siwafood-chunk-reload';

/** Ventana en la que un segundo fallo NO dispara recarga automática. */
export const CHUNK_RELOAD_COOLDOWN_MS = 30_000;

export interface ChunkReloadStorage {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
}

const CHUNK_ERROR_PATTERNS: readonly RegExp[] = [
    /Failed to fetch dynamically imported module/i,
    /Importing a module script failed/i,
    /Unable to preload CSS/i,
    /error loading dynamically imported module/i,
    /Failed to load module script/i,
    /ChunkLoadError/i,
    /Loading chunk \d+ failed/i,
    // El servidor devolvió HTML (index.html) en lugar de JavaScript: un asset
    // viejo ya no existe tras publicar una versión nueva.
    /MIME type of ["']?text\/html/i, // Chrome / Edge
    /disallowed MIME type/i, // Firefox
    /Expected a JavaScript( module)? script/i, // Chrome
    /Unexpected token ['"]?</i, // Safari y otros: el parser recibe "<!doctype html>"
    /not a valid JavaScript MIME type/i, // Firefox/otros
];

export const isChunkLoadError = (error: unknown): boolean => {
    const message = error instanceof Error ? error.message : String(error ?? '');
    return CHUNK_ERROR_PATTERNS.some(pattern => pattern.test(message));
};

/**
 * Decide si corresponde recargar. true solo si no hubo un intento reciente
 * (dentro del enfriamiento). Marca el intento con la hora actual.
 */
export const claimChunkReload = (
    storage: ChunkReloadStorage,
    now: number = Date.now()
): boolean => {
    try {
        const stored = storage.getItem(CHUNK_RELOAD_FLAG);
        if (stored) {
            const last = Number(stored);
            if (Number.isFinite(last) && now - last < CHUNK_RELOAD_COOLDOWN_MS) {
                return false;
            }
        }
        storage.setItem(CHUNK_RELOAD_FLAG, String(now));
        return true;
    } catch {
        return false;
    }
};

/** Limpia la marca (por ejemplo, si el usuario recarga a mano). */
export const clearChunkReloadFlag = (storage: ChunkReloadStorage): void => {
    try {
        storage.removeItem(CHUNK_RELOAD_FLAG);
    } catch {
        // Sin storage disponible: no pasa nada.
    }
};
