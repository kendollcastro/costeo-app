import { describe, expect, it } from 'vitest';
import { InvuPacer } from './pacer.ts';

const setup = (minGapMs: number, waitBudgetMs?: number) => {
    let clock = 0;
    const sleep = async (ms: number) => { clock += ms; };
    return { pacer: new InvuPacer({ minGapMs, waitBudgetMs, sleep, now: () => clock }), time: () => clock };
};

describe('ritmo de consultas a Invu', () => {
    it('no pasa de 30 consultas en ningún minuto', async () => {
        const { pacer, time } = setup(2200);
        const sent: number[] = [];
        for (let i = 0; i < 48; i += 1) {
            await pacer.beforeRequest();
            sent.push(time());
        }
        for (const start of sent) {
            expect(sent.filter(at => at >= start && at < start + 60_000).length).toBeLessThanOrEqual(30);
        }
    });

    it('respeta Retry-After y usa 20 segundos si no viene', async () => {
        const { pacer, time } = setup(0);
        expect(await pacer.afterRateLimit('10')).toBe(true);
        expect(time()).toBe(11_000);
        expect(await pacer.afterRateLimit(null)).toBe(true);
        expect(time()).toBe(31_000);
    });

    it('deja de esperar cuando se acaba el tiempo', async () => {
        const { pacer, time } = setup(0, 30_000);
        expect(await pacer.afterRateLimit(null)).toBe(true);
        expect(await pacer.afterRateLimit(null)).toBe(false);
        expect(time()).toBe(20_000);
    });
});
