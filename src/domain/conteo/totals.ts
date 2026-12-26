export interface TotalRowKeyInput {
    invu_code: string;
    invu_name: string;
}

/** rowKey único del total: varias filas pueden no tener código de Invu. */
export const totalRowKey = (row: TotalRowKeyInput, index: number): string =>
    row.invu_code !== '' ? `code:${row.invu_code}` : `sin:${index}:${row.invu_name}`;

export interface MissingInput {
    incomplete: boolean;
    missing_presentations: number;
}

/** El aviso de "otra área" solo cuando las presentaciones faltantes no lo causan. */
export const showMissingArea = (row: MissingInput): boolean =>
    row.incomplete && row.missing_presentations === 0;
