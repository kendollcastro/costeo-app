import { describe, expect, it } from 'vitest';
import type { CashDayTip } from '../../types';
import { cardTips, tipsTotal } from './tips';

const tip = (bucket: CashDayTip['bucket'], amount: number): CashDayTip => ({ order_id: '1', table_name: 'Mesa 1', waiter: 'Ana', closed_time: '20:00', bucket, amount });

describe('propinas del cierre', () => {
    it('separa las de tarjeta por moneda y suma todas', () => {
        const tips = [tip('card_crc', 1000), tip('card_crc', 500.5), tip('cash', 300), tip('card_usd', 200), tip('unknown', 50)];
        expect(cardTips(tips, 'crc')).toBe(1500.5);
        expect(cardTips(tips, 'usd')).toBe(200);
        expect(tipsTotal(tips)).toBe(2050.5);
        expect(tipsTotal([])).toBe(0);
    });
});
