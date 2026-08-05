export const MIN_PROFIT_MARGIN_PCT = 40;

export const isProfitable = (margin: number, price: number): boolean =>
    price > 0 ? (margin / price) * 100 >= MIN_PROFIT_MARGIN_PCT : false;
