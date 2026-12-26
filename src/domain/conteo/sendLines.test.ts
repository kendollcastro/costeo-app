import { describe, it, expect, vi } from 'vitest';
import { sendLinesResilient } from './sendLines';
import type { PendingChange } from './saveQueue';

const changes: PendingChange[] = [
    { product_id: 'a', qty: 1 },
    { product_id: 'b', qty: 2 },
    { product_id: 'c', qty: 3 },
];

describe('send lines resilient', () => {
    it('returns nothing when the batch succeeds', async () => {
        const sendBatch = vi.fn(async () => undefined);
        const sendOne = vi.fn(async () => undefined);
        await expect(sendLinesResilient(changes, sendBatch, sendOne)).resolves.toBeUndefined();
        expect(sendOne).not.toHaveBeenCalled();
    });

    it('on COUNT_LINES keeps only the rejected lines', async () => {
        const sendBatch = vi.fn(async () => { throw new Error('COUNT_LINES'); });
        const sendOne = vi.fn(async (change: PendingChange) => {
            if (change.product_id === 'b') throw new Error('COUNT_LINES');
        });

        await expect(sendLinesResilient(changes, sendBatch, sendOne))
            .resolves.toEqual({ rejected: [{ product_id: 'b' }] });
        expect(sendOne).toHaveBeenCalledTimes(3);
    });

    it('rethrows a network error (the queue goes offline and retries)', async () => {
        const sendBatch = vi.fn(async () => { throw new Error('Failed to fetch'); });
        const sendOne = vi.fn(async () => undefined);
        await expect(sendLinesResilient(changes, sendBatch, sendOne)).rejects.toThrow('Failed to fetch');
    });

    it('rethrows COUNT_CLOSED (not a per-line rejection)', async () => {
        const sendBatch = vi.fn(async () => { throw new Error('COUNT_CLOSED'); });
        await expect(sendLinesResilient(changes, sendBatch, vi.fn()))
            .rejects.toThrow('COUNT_CLOSED');
    });

    it('rethrows a network cut mid-way through the per-line retry', async () => {
        const sendBatch = vi.fn(async () => { throw new Error('COUNT_LINES'); });
        const sendOne = vi.fn(async (change: PendingChange) => {
            if (change.product_id === 'b') throw new Error('Failed to fetch');
        });
        await expect(sendLinesResilient(changes, sendBatch, sendOne)).rejects.toThrow('Failed to fetch');
    });

    it('rethrows COUNT_CLOSED mid-way through the per-line retry', async () => {
        const sendBatch = vi.fn(async () => { throw new Error('COUNT_LINES'); });
        const sendOne = vi.fn(async (change: PendingChange) => {
            if (change.product_id === 'b') throw new Error('COUNT_CLOSED');
        });
        await expect(sendLinesResilient(changes, sendBatch, sendOne)).rejects.toThrow('COUNT_CLOSED');
    });
});
