/**
 * Cola de guardado independiente por cliente + usuario + conteo.
 * Cada instancia conoce SU conteo y SU cola: nunca comparte un ref entre áreas.
 * Vive fuera de React para poder probarla.
 */
export interface PendingChange {
    product_id: string;
    qty: number | null;
    counted_at?: string;
}

export type SaveStatus = 'saved' | 'saving' | 'offline' | 'dirty' | 'error';

export interface SaveQueueErrorInfo {
    /** Código COUNT_* si es un error del servidor; null si es de red. */
    code: string | null;
    message: string;
    pending: PendingChange[];
}

export interface SaveQueueStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

export interface SaveQueueOptions {
    countId: string;
    storageKey: string;
    storage: SaveQueueStorage;
    send: (countId: string, changes: PendingChange[]) => Promise<void>;
    isOnline?: () => boolean;
    /** Programa el reintento; devuelve un cancelador. */
    schedule?: (callback: () => void, ms: number) => () => void;
    onStatus?: (status: SaveStatus) => void;
    onError?: (info: SaveQueueErrorInfo) => void;
    retryDelaysMs?: number[];
    finalRetryMs?: number;
}

const DEFAULT_RETRY_DELAYS = [5000, 15000, 30000];
const DEFAULT_FINAL_RETRY = 30000;

export const pendingStorageKey = (clientId: string, userId: string, countId: string): string =>
    `siwafood-stockcount|${clientId}|${userId}|${countId}`;

/** Detecta un código COUNT_* (con su sufijo :n) en el mensaje. */
export const countErrorCode = (message: string): string | null => {
    const match = message.match(/COUNT_[A-Z_]+(?::\d+)?/);
    return match ? match[0] : null;
};

const defaultSchedule = (callback: () => void, ms: number): (() => void) => {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
};

/** Une cambios quedándose con el último valor por producto. */
export const mergeQueue = (
    prev: readonly PendingChange[],
    next: readonly PendingChange[]
): PendingChange[] => {
    const map = new Map<string, PendingChange>();
    for (const change of prev) map.set(change.product_id, change);
    for (const change of next) map.set(change.product_id, change);
    return [...map.values()];
};

export class SaveQueue {
    private readonly options: Required<Pick<SaveQueueOptions, 'countId' | 'storageKey' | 'storage' | 'send' | 'isOnline'>>;
    private readonly schedule: (cb: () => void, ms: number) => () => void;
    private readonly retryDelays: number[];
    private readonly finalRetryMs: number;
    private readonly onStatus?: (status: SaveStatus) => void;
    private readonly onError?: (info: SaveQueueErrorInfo) => void;

    private queue: PendingChange[];
    private status: SaveStatus = 'saved';
    private runPromise: Promise<void> | null = null;
    private cancelTimer: (() => void) | null = null;
    private attempt = 0;
    private disposed = false;

    constructor(options: SaveQueueOptions) {
        this.options = {
            countId: options.countId,
            storageKey: options.storageKey,
            storage: options.storage,
            send: options.send,
            isOnline: options.isOnline ?? (() => true),
        };
        this.schedule = options.schedule ?? defaultSchedule;
        this.retryDelays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS;
        this.finalRetryMs = options.finalRetryMs ?? DEFAULT_FINAL_RETRY;
        this.onStatus = options.onStatus;
        this.onError = options.onError;
        this.queue = this.read();
    }

    private read(): PendingChange[] {
        try {
            const raw = this.options.storage.getItem(this.options.storageKey);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? (parsed as PendingChange[]) : [];
        } catch {
            return [];
        }
    }

    private persist(): void {
        try {
            if (this.queue.length === 0) this.options.storage.removeItem(this.options.storageKey);
            else this.options.storage.setItem(this.options.storageKey, JSON.stringify(this.queue));
        } catch {
            /* storage no disponible */
        }
    }

    private setStatus(status: SaveStatus): void {
        this.status = status;
        this.onStatus?.(status);
    }

    getStatus(): SaveStatus {
        return this.status;
    }

    pending(): PendingChange[] {
        return [...this.queue];
    }

    hasPending(): boolean {
        return this.queue.length > 0;
    }

    /** Guardado solo si la cola está vacía y no hay envío en curso. */
    isIdle(): boolean {
        return this.queue.length === 0 && this.runPromise === null;
    }

    /** Encola cambios y dispara el envío (o el reintento si estaba caído). */
    enqueue(changes: PendingChange[]): void {
        if (this.disposed || changes.length === 0) return;
        this.queue = mergeQueue(this.queue, changes);
        this.persist();
        this.attempt = 0;
        this.cancelRetry();
        this.setStatus('dirty');
        void this.startRun();
    }

    /** Reintenta ya (cancela el temporizador de reintento). */
    resume(): Promise<void> {
        this.cancelRetry();
        return this.startRun();
    }

    /** Envía y espera a que la cola quede vacía o haya un error real. */
    flush(): Promise<void> {
        return this.resume();
    }

    private cancelRetry(): void {
        if (this.cancelTimer) {
            this.cancelTimer();
            this.cancelTimer = null;
        }
    }

    private scheduleRetry(): void {
        if (this.disposed) return;
        const delay = this.retryDelays[Math.min(this.attempt, this.retryDelays.length - 1)] ?? this.finalRetryMs;
        this.attempt += 1;
        this.cancelRetry();
        this.cancelTimer = this.schedule(() => {
            this.cancelTimer = null;
            void this.startRun();
        }, delay);
    }

    private startRun(): Promise<void> {
        if (this.runPromise) return this.runPromise;
        this.runPromise = this.runLoop().finally(() => {
            this.runPromise = null;
        });
        return this.runPromise;
    }

    private async runLoop(): Promise<void> {
        for (;;) {
            if (this.queue.length === 0) {
                this.setStatus('saved');
                return;
            }
            if (!this.options.isOnline()) {
                this.setStatus('offline');
                this.scheduleRetry();
                return;
            }
            this.setStatus('saving');
            const batch = [...this.queue];
            try {
                await this.options.send(this.options.countId, batch);
            } catch (cause) {
                const message = cause instanceof Error ? cause.message : String(cause ?? '');
                const code = countErrorCode(message);
                if (code) {
                    // Error real del servidor: no es red, no se reintenta.
                    this.setStatus('error');
                    this.onError?.({ code, message, pending: [...this.queue] });
                    return;
                }
                this.setStatus('offline');
                this.scheduleRetry();
                return;
            }
            // Se quitan solo los que se enviaron con ese mismo valor.
            const sent = new Map(batch.map(change => [change.product_id, change.qty]));
            this.queue = this.queue.filter(change =>
                !(sent.has(change.product_id) && sent.get(change.product_id) === change.qty)
            );
            this.persist();
            this.attempt = 0;
            this.setStatus(this.queue.length > 0 ? 'saving' : 'saved');
            // Si entraron cambios durante el envío, el while los manda.
        }
    }

    /** Descarta los pendientes (solo cuando el usuario confirma). */
    discard(): void {
        this.queue = [];
        this.persist();
        this.attempt = 0;
        this.cancelRetry();
        this.setStatus('saved');
    }

    /** Cancela reintentos y, si queda algo, intenta un último envío. */
    dispose(): void {
        this.disposed = true;
        this.cancelRetry();
        if (this.queue.length > 0) void this.startRun();
    }
}
