import { fromScale, isBulkUnit } from './qty';

/** Entiende lo que se dice al contar: "dieciocho", "doce y medio", "no hay", "siguiente". */
export type SpokenAnswer =
    | { kind: 'qty'; value: number }
    | { kind: 'skip' | 'back' | 'repeat' | 'stop' | 'yes' | 'no' }
    | { kind: 'unknown' };

const NUMBERS: Record<string, number> = {
    cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
    once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
    veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26,
    veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70,
    ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300,
    cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600,
    setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900,
};

const COMMANDS: Record<string, Exclude<SpokenAnswer['kind'], 'qty' | 'unknown'>> = {
    siguiente: 'skip', saltar: 'skip', salta: 'skip', saltalo: 'skip', despues: 'skip', 'no se': 'skip', pasar: 'skip', paso: 'skip',
    atras: 'back', anterior: 'back', corregir: 'back', corrige: 'back', 'me equivoque': 'back',
    repetir: 'repeat', repeti: 'repeat', repite: 'repeat', 'otra vez': 'repeat', como: 'repeat', que: 'repeat',
    parar: 'stop', para: 'stop', pausa: 'stop', alto: 'stop', terminar: 'stop', listo: 'stop',
    si: 'yes', correcto: 'yes', exacto: 'yes', 'asi es': 'yes', no: 'no', incorrecto: 'no',
};

const NOTHING = ['no hay', 'no queda', 'no quedan', 'no hay nada', 'nada', 'ninguno', 'ninguna', 'se acabo', 'no tenemos'];
const FILLERS = new Set(['hay', 'son', 'quedan', 'queda', 'tenemos', 'tengo', 'como', 'unos', 'unas', 'de', 'en', 'total', 'eh', 'este', 'ahi', 'solo', 'ok', 'bueno']);
const UNIT_WORDS = new Set([
    'paquete', 'paquetes', 'unidad', 'unidades', 'porcion', 'porciones', 'botella', 'botellas', 'lata', 'latas', 'caja', 'cajas', 'cajita', 'cajitas',
    'bandeja', 'bandejas', 'rollo', 'rollos', 'orden', 'ordenes', 'bolsa', 'bolsas', 'carton', 'cartones', 'tarro', 'tarros', 'galon', 'galones',
]);
const KILO = new Set(['kg', 'kilo', 'kilos', 'kilogramo', 'kilogramos', 'litro', 'litros', 'l']);
const GRAM = new Set(['g', 'gramo', 'gramos', 'mililitro', 'mililitros', 'ml']);

const normalize = (raw: string): string => raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/½/g, ' y medio').replace(/¼/g, ' y cuarto').replace(/¾/g, ' y tres cuartos')
    .replace(/(\d)\s*[.,]\s*(\d)/g, '$1.$2').replace(/\+/g, ' mas ')
    .replace(/[^a-z0-9./ ]/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();

const words = (raw: string): string[] => normalize(raw).split(' ').filter(Boolean);

/** Un sumando: "dos kilos y medio", "treinta y cinco", "3.5", "500 gramos". */
const parsePart = (tokens: string[], bulk: boolean, extra: ReadonlySet<string>): number | null => {
    let total = 0;
    let seen = false;
    let grams = false;
    let last = Infinity;
    for (let index = 0; index < tokens.length; index += 1) {
        const token = tokens[index];
        const next = tokens[index + 1];
        if (token === 'tres' && next === 'cuartos') { total += 0.75; seen = true; index += 1; continue; }
        if (token === '3/4' || token === '1/2' || token === '1/4') { total += token === '3/4' ? 0.75 : token === '1/2' ? 0.5 : 0.25; seen = true; continue; }
        if (token === 'medio' || token === 'media') { total += 0.5; seen = true; continue; }
        if (token === 'cuarto') { total += 0.25; seen = true; continue; }
        if ((token === 'coma' || token === 'punto') && seen && next !== undefined) {
            const decimals = /^\d+$/.test(next) ? next : NUMBERS[next] === undefined ? null : String(NUMBERS[next]);
            if (decimals === null) return null;
            total += Number(`0.${decimals}`);
            index += 1;
            continue;
        }
        if (token === 'mil') { total = (total || 1) * 1000; seen = true; last = 1000; continue; }
        const value = /^\d+(\.\d+)?$/.test(token) ? Number(token) : NUMBERS[token];
        if (value !== undefined) {
            // "diez ocho" o "18 20" son dos números sueltos: mejor volver a preguntar.
            const joins = last === Infinity || (last === 1000 && value < 1000) || (last >= 100 && last < 1000 && value < 100) || (last >= 30 && last < 100 && value < 10);
            if (!joins) return null;
            total += value;
            last = value;
            seen = true;
            continue;
        }
        if (GRAM.has(token)) { grams = true; continue; }
        if (KILO.has(token)) {
            if (!bulk) return null;
            // "kilo y medio" es uno y medio.
            if (!seen) { total += 1; seen = true; last = 1; }
            continue;
        }
        if (token === 'y' || FILLERS.has(token) || UNIT_WORDS.has(token) || extra.has(token)) continue;
        return null;
    }
    if (!seen) return null;
    if (grams) return bulk ? total / 1000 : null;
    return total;
};

/**
 * unit: en qué se cuenta. name: palabras del producto, que se pueden repetir
 * ("pinky dieciocho"). Con cualquier otra palabra NO adivina: es mejor volver a
 * preguntar que anotar una conversación de la cocina.
 */
export const parseSpokenAnswer = (raw: string, unit: string, name = ''): SpokenAnswer => {
    const text = normalize(raw);
    if (!text) return { kind: 'unknown' };
    if (NOTHING.includes(text)) return { kind: 'qty', value: 0 };
    const command = COMMANDS[text];
    if (command) return { kind: command };
    const bulk = isBulkUnit(unit);
    const extra = new Set([...words(unit), ...words(name)].filter(word => NUMBERS[word] === undefined && !/\d/.test(word)));
    let total = 0;
    for (const part of text.split(' mas ')) {
        const value = parsePart(part.split(' '), bulk, extra);
        if (value === null) return { kind: 'unknown' };
        total += fromScale(value, unit);
    }
    return { kind: 'qty', value: Math.round(total * 1000) / 1000 };
};

/** Cantidad que se sale de lo normal: conviene confirmarla ("80" en vez de "18"). */
export const isOddQty = (value: number, max: number | null): boolean =>
    max !== null && max > 0 ? value > max * 3 : value > 100;
