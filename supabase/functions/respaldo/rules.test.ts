import { describe, expect, it } from 'vitest';
import { cleanRun, sameSecret, validFile } from './rules';

describe('respaldo', () => {
    it('solo acepta la clave exacta y de 32 caracteres o más', async () => {
        const secret = 'x'.repeat(32);
        expect(await sameSecret(secret, secret)).toBe(true);
        expect(await sameSecret('y'.repeat(32), secret)).toBe(false);
        expect(await sameSecret('', '')).toBe(false);
        expect(await sameSecret('corta', 'corta')).toBe(false);
    });
    it('no deja pedir archivos fuera de su carpeta', () => {
        expect(validFile({ bucket: 'facturas', path: 'a/b.pdf' })).toEqual({ bucket: 'facturas', path: 'a/b.pdf' });
        for (const path of ['', '/a', 'a/../b', 5]) expect(validFile({ bucket: 'facturas', path })).toBeNull();
        expect(validFile({ bucket: '../x', path: 'a' })).toBeNull();
    });
    it('limpia lo que se anota', () => {
        expect(cleanRun({ made_at: 'ayer', tables: '78', rows: -4, bytes: 'x', error: 'e'.repeat(400) })).toEqual({ made_at: null, tables: 78, rows: 0, bytes: 0, files: 0, files_missing: 0, error: 'e'.repeat(300) });
        expect(cleanRun(null).error).toBe('');
    });
});
