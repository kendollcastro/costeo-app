/**
 * Parser de `attlog.dat` exportado por relojes ZKTeco.
 *
 * Formato típico (separado por tabuladores):
 *   id_usuario	YYYY-MM-DD HH:MM:SS	estado	verificación	trabajo	reservado
 *
 * También tolera espacios, fecha con `/`, segundos opcionales y BOM.
 */
export interface ParsedClockMark {
    clock_user_id: string;
    /** Fecha local YYYY-MM-DD, útil para agrupar por día. */
    date: string;
    /** Hora local HH:MM:SS. */
    time: string;
    /** Timestamp ISO (UTC) listo para guardar en timestamptz. */
    marked_at: string;
    raw_line: string;
}

export interface AttlogParseError {
    line: number;
    raw: string;
    message: string;
}

export interface AttlogParseResult {
    marks: ParsedClockMark[];
    errors: AttlogParseError[];
    totalLines: number;
}

const LINE_RE =
    /^(\S+)[\t ]+(\d{4})[-/](\d{2})[-/](\d{2})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?/;

const validDateParts = (year: number, month: number, day: number): boolean => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const check = new Date(year, month - 1, day);
    return (
        check.getFullYear() === year &&
        check.getMonth() === month - 1 &&
        check.getDate() === day
    );
};

export const parseAttlog = (content: string): AttlogParseResult => {
    const marks: ParsedClockMark[] = [];
    const errors: AttlogParseError[] = [];
    let totalLines = 0;

    const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);

    lines.forEach((rawLine, index) => {
        const lineNumber = index + 1;
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) return;

        totalLines += 1;
        const match = LINE_RE.exec(line);
        if (!match) {
            errors.push({
                line: lineNumber,
                raw: rawLine,
                message: 'Formato inválido: se esperaba id, fecha y hora',
            });
            return;
        }

        const clockUserId = match[1];
        const year = Number(match[2]);
        const month = Number(match[3]);
        const day = Number(match[4]);
        const hour = Number(match[5]);
        const minute = Number(match[6]);
        const second = match[7] ? Number(match[7]) : 0;

        if (!validDateParts(year, month, day)) {
            errors.push({ line: lineNumber, raw: rawLine, message: 'Fecha inválida' });
            return;
        }
        if (hour > 23 || minute > 59 || second > 59) {
            errors.push({ line: lineNumber, raw: rawLine, message: 'Hora inválida' });
            return;
        }

        const localDate = new Date(year, month - 1, day, hour, minute, second);
        const date = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;

        marks.push({
            clock_user_id: clockUserId,
            date,
            time,
            marked_at: localDate.toISOString(),
            raw_line: rawLine,
        });
    });

    return { marks, errors, totalLines };
};
