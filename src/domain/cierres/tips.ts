import type { CashDayTip } from '../../types';
import { round2 } from '../../utils/currency';

/** Propinas que entraron por el datáfono de una moneda. Las de dólares vienen en colones, como en Invu. */
export const cardTips = (tips: readonly CashDayTip[], currency: 'crc' | 'usd'): number =>
    round2(tips.filter(tip => tip.bucket === `card_${currency}`).reduce((sum, tip) => sum + tip.amount, 0));

export const tipsTotal = (tips: readonly CashDayTip[]): number => round2(tips.reduce((sum, tip) => sum + tip.amount, 0));
