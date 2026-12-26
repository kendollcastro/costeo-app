import { describe, it, expect, vi } from 'vitest';
import { SaveQueue, countErrorCode, type PendingChange } from './saveQueue';

const memoryStorage = (initial: Record<string, string> = {}) => {
    const data = new Map<string, string>(Object.entries(initial));
    return {
        data,
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => void data.set(key, value),
        removeItem: (key: string) => void data.delete(key),
    };
};

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
};

const tick = () => Promise.resolve();

describe('save queue', () => {
    it('resends the persisted queue immediately on reopen', async () => {
        const storage = memoryStorage({ k: JSON.stringify([{ product_id: 'a', qty: 3 }]) });
        const send = vi.fn(async () => undefined);
        const queue = new SaveQueue({ countId: 'c-1', storageKey: 'k', storage, send });

        expect(queue.hasPending()).toBe(true);
        await queue.flush();

        expect(send).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith('c-1', [{ product_id: 'a', qty: 3 }]);
        expect(queue.isIdle()).toBe(true);
        expect(storage.getItem('k')).toBeNull();
    });

    it('sends what is left when a change arrives during a send', async () => {
        const sends: Array<ReturnType<typeof deferred<void>>> = [];
        const send = vi.fn(() => {
            const d = deferred<void>();
            sends.push(d);
            return d.promise;
        });
        const queue = new SaveQueue({ countId: 'c-1', storageKey: 'k', storage: memoryStorage(), send });

        queue.enqueue([{ product_id: 'a', qty: 1 }]);
        await tick();
        expect(sends).toHaveLength(1);

        // Entra un cambio mientras el primero está en vuelo.
        queue.enqueue([{ product_id: 'b', qty: 2 }]);
        sends[0].resolve();
        await tick();
        await tick();

        expect(sends).toHaveLength(2);
        expect(sends[1]).toBeDefined();
        expect(send).toHaveBeenLastCalledWith('c-1', [{ product_id: 'b', qty: 2 }]);
        sends[1].resolve();
        await queue.flush();
        expect(queue.isIdle()).toBe(true);
    });

    it('keeps the last value per product', async () => {
        const send = vi.fn(async () => undefined);
        const queue = new SaveQueue({ countId: 'c-1', storageKey: 'k', storage: memoryStorage(), send });
        queue.enqueue([{ product_id: 'a', qty: 1 }]);
        queue.enqueue([{ product_id: 'a', qty: 9 }, { product_id: 'b', qty: null }]);
        await queue.flush();
        expect(send).toHaveBeenCalledWith('c-1', [{ product_id: 'a', qty: 9 }, { product_id: 'b', qty: null }]);
    });

    it('goes offline on a network failure and retries on the scheduled delay', async () => {
        const scheduled: Array<() => void> = [];
        const send = vi.fn()
            .mockRejectedValueOnce(new Error('Failed to fetch'))
            .mockResolvedValueOnce(undefined);
        const statuses: string[] = [];
        const queue = new SaveQueue({
            countId: 'c-1',
            storageKey: 'k',
            storage: memoryStorage(),
            send,
            schedule: cb => { scheduled.push(cb); return () => undefined; },
            onStatus: status => statuses.push(status),
        });

        queue.enqueue([{ product_id: 'a', qty: 1 }]);
        await tick();
        await tick();
        expect(queue.getStatus()).toBe('offline');
        expect(scheduled).toHaveLength(1);

        scheduled[0]();
        await queue.flush();
        expect(send).toHaveBeenCalledTimes(2);
        expect(queue.isIdle()).toBe(true);
        // Un guardado posterior que sale bien deja el estado en "Guardado".
        expect(queue.getStatus()).toBe('saved');
    });

    it('keeps only the rejected lines of a batch (COUNT_LINES)', async () => {
        const errors: Array<{ code: string | null; pending: PendingChange[] }> = [];
        const send = vi.fn(async () => ({ rejected: [{ product_id: 'b' }] }));
        const queue = new SaveQueue({
            countId: 'c-1',
            storageKey: 'k',
            storage: memoryStorage(),
            send,
            onError: info => errors.push({ code: info.code, pending: info.pending }),
        });

        queue.enqueue([{ product_id: 'a', qty: 1 }, { product_id: 'b', qty: 2 }]);
        await queue.flush();

        expect(queue.getStatus()).toBe('error');
        expect(queue.pending()).toEqual([{ product_id: 'b', qty: 2 }]);
        expect(errors).toEqual([{ code: 'COUNT_LINES', pending: [{ product_id: 'b', qty: 2 }] }]);
    });

    it('a discarded queue stops notifying the screen', async () => {
        const d = deferred<void>();
        const statuses: string[] = [];
        const onError = vi.fn();
        const send = vi.fn(() => d.promise);
        const queue = new SaveQueue({
            countId: 'c-1',
            storageKey: 'k',
            storage: memoryStorage(),
            send,
            onStatus: status => statuses.push(status),
            onError,
        });

        queue.enqueue([{ product_id: 'a', qty: 1 }]);
        await tick();
        const before = statuses.length;
        queue.discard();
        d.resolve();
        await tick();
        await tick();

        // Después de descartar, el estado se silencia: nada nuevo a la pantalla.
        expect(statuses.length).toBe(before);
        expect(onError).not.toHaveBeenCalled();
        expect(queue.hasPending()).toBe(false);
    });

    it('a disposed queue clears its key when its last send succeeds', async () => {
        const storage = memoryStorage();
        const d = deferred<void>();
        const send = vi.fn(() => d.promise);
        const queue = new SaveQueue({ countId: 'c-1', storageKey: 'k', storage, send });

        queue.enqueue([{ product_id: 'a', qty: 1 }]);
        await tick();
        expect(storage.getItem('k')).not.toBeNull();

        queue.dispose();
        d.resolve();
        await tick();
        await tick();

        // Sigue siendo dueña hasta que otra cola tome la clave: limpia al confirmar.
        expect(storage.getItem('k')).toBeNull();
    });

    it('an old queue with the same storage key cannot clobber the new one', async () => {
        const storage = memoryStorage();
        const queueA = new SaveQueue({ countId: 'c-1', storageKey: 'k', storage, send: async () => undefined });
        queueA.enqueue([{ product_id: 'a', qty: 1 }]);
        expect(storage.getItem('k')).not.toBeNull();

        // La nueva cola con la misma clave pasa a ser dueña.
        const queueB = new SaveQueue({ countId: 'c-1', storageKey: 'k', storage, send: async () => undefined });
        queueB.discard();
        expect(storage.getItem('k')).toBeNull();

        // La vieja, al disponerse, no reintroduce ni borra nada.
        queueA.dispose();
        await tick();
        await tick();
        expect(storage.getItem('k')).toBeNull();
    });

    it('treats COUNT_CLOSED as a real error: no retry and keeps the pending changes', async () => {
        const scheduled: Array<() => void> = [];
        const errors: Array<{ code: string | null; pending: PendingChange[] }> = [];
        const send = vi.fn().mockRejectedValue(new Error('COUNT_CLOSED'));
        const queue = new SaveQueue({
            countId: 'c-1',
            storageKey: 'k',
            storage: memoryStorage(),
            send,
            schedule: cb => { scheduled.push(cb); return () => undefined; },
            onError: info => errors.push({ code: info.code, pending: info.pending }),
        });

        queue.enqueue([{ product_id: 'a', qty: 1 }]);
        await tick();
        await tick();

        expect(queue.getStatus()).toBe('error');
        expect(scheduled).toHaveLength(0);
        expect(errors).toEqual([{ code: 'COUNT_CLOSED', pending: [{ product_id: 'a', qty: 1 }] }]);
        expect(queue.hasPending()).toBe(true);

        queue.discard();
        expect(queue.hasPending()).toBe(false);
    });

    it('keeps independent queues per count (area change with a send in flight)', async () => {
        const sendA = vi.fn(async () => undefined);
        const sendB = vi.fn(async () => undefined);
        const queueA = new SaveQueue({ countId: 'cocina', storageKey: 'kA', storage: memoryStorage(), send: sendA });
        const queueB = new SaveQueue({ countId: 'bar', storageKey: 'kB', storage: memoryStorage(), send: sendB });

        queueA.enqueue([{ product_id: 'x', qty: 1 }]);
        queueB.enqueue([{ product_id: 'y', qty: 2 }]);
        await Promise.all([queueA.flush(), queueB.flush()]);

        expect(sendA).toHaveBeenCalledWith('cocina', [{ product_id: 'x', qty: 1 }]);
        expect(sendB).toHaveBeenCalledWith('bar', [{ product_id: 'y', qty: 2 }]);
    });
});

describe('count error code', () => {
    it('extracts COUNT_* codes', () => {
        expect(countErrorCode('COUNT_CLOSED')).toBe('COUNT_CLOSED');
        expect(countErrorCode('boom COUNT_MISSING:3 x')).toBe('COUNT_MISSING:3');
        expect(countErrorCode('Failed to fetch')).toBeNull();
    });

    it('recognizes a Vitest spy call shape defensively', () => {
        expect(countErrorCode(String(new Error('COUNT_OWN')))).toBe('COUNT_OWN');
    });
});
