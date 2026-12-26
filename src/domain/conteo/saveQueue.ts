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

/** Resultado de un envío: si el servidor rechazó líneas puntuales. */
export interface SaveSendResult {
    rejected?: { product_id: string }[];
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
    send: (countId: string, changes: PendingChange[]) => Promise<SaveSendResult | void>;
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

/** Una cola vieja no puede pisar lo que otra cola guardó con la misma clave. */
const owners = new Map<string, SaveQueue>();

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
    private muted = false;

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
        owners.set(this.options.storageKey, this);
    }

    private isOwner(): boolean {
        return owners.get(this.options.storageKey) === this;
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
        // Una cola que ya no es dueña de la clave no borra ni pisa lo del dueño.
        if (!this.isOwner()) return;
        try {
            if (this.queue.length === 0) this.options.storage.removeItem(this.options.storageKey);
            else this.options.storage.setItem(this.options.storageKey, JSON.stringify(this.queue));
        } catch {
            /* storage no disponible */
        }
    }

    private setStatus(status: SaveStatus): void {
        this.status = status;
        if (!this.muted) this.onStatus?.(status);
    }

    private emitError(info: SaveQueueErrorInfo): void {
        if (!this.muted) this.onError?.(info);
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
            let result: SaveSendResult | void;
            try {
                result = await this.options.send(this.options.countId, batch);
            } catch (cause) {
                const message = cause instanceof Error ? cause.message : String(cause ?? '');
                const code = countErrorCode(message);
                if (code) {
                    // Error real del servidor: no es red, no se reintenta.
                    this.setStatus('error');
                    this.emitError({ code, message, pending: [...this.queue] });
                    return;
                }
                this.setStatus('offline');
                this.scheduleRetry();
                return;
            }
            const rejected = result && result.rejected && result.rejected.length > 0
                ? new Set(result.rejected.map(item => item.product_id))
                : null;
            const sent = new Map(batch.map(change => [change.product_id, change.qty]));
            // Quita de la cola lo enviado con ese mismo valor, salvo lo rechazado.
            this.queue = this.queue.filter(change => {
                const isInBatch = sent.has(change.product_id) && sent.get(change.product_id) === change.qty;
                if (!isInBatch) return true;
                return rejected ? rejected.has(change.product_id) : false;
            });
            this.persist();
            if (rejected) {
                this.setStatus('error');
                this.emitError({ code: 'COUNT_LINES', message: 'COUNT_LINES', pending: [...this.queue] });
                return;
            }
            this.attempt = 0;
            this.setStatus(this.queue.length > 0 ? 'saving' : 'saved');
            // Si entraron cambios durante el envío, el for los manda.
        }
    }

    /** Descarta los pendientes (solo cuando el usuario confirma) y se silencia. */
    discard(): void {
        this.queue = [];
        this.muted = true;
        this.persist();
        this.attempt = 0;
        this.cancelRetry();
        this.setStatus('saved');
    }

    /**
     * Cancela reintentos y, si queda algo, intenta un último envío a SU conteo.
     * Queda silenciada: no llama a onStatus ni onError (evita estados/errores
     * del área anterior en la nueva) y no pisa la clave de otra cola.
     */
    dispose(): void {
        this.disposed = true;
        this.muted = true;
        this.cancelRetry();
        // No se borra como dueña: si su último envío sale bien, limpia la clave.
        // La cola nueva (si existe) toma la clave en su constructor.
        if (this.queue.length > 0) void this.startRun();
    }
}
