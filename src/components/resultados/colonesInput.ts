/** Montos a la tica: el punto separa miles y la coma, decimales. */
export const parseAmount = (text: string | undefined): number => {
    const clean = (text ?? '').replace(/[^\d.,]/g, '');
    // El punto solo separa miles cuando lleva tres cifras detrás.
    const plain = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean.replace(/\.(?=\d{3}(\D|$))/g, '');
    return (plain === '' ? '' : Number(plain)) as number;
};
export const formatAmount = (next: number | string | undefined, info: { userTyping: boolean; input: string }): string =>
    info.userTyping ? info.input : next === undefined || next === '' ? '' : new Intl.NumberFormat('es-CR', { maximumFractionDigits: 2 }).format(Number(next));
