import { describe, it, expect } from 'vitest';
import { parseAttlog } from './attlog';

describe('parseAttlog', () => {
    it('parses ZKTeco tab separated lines', () => {
        const content = [
            '101\t2026-12-21 08:03:11\t0\t1\t0\t0',
            '102\t2026-12-21 17:45:00\t1\t0\t0\t0',
        ].join('\r\n');

        const result = parseAttlog(content);

        expect(result.errors).toEqual([]);
        expect(result.totalLines).toBe(2);
        expect(result.marks).toHaveLength(2);
        expect(result.marks[0]).toMatchObject({
            clock_user_id: '101',
            date: '2026-12-21',
            time: '08:03:11',
            raw_line: '101\t2026-12-21 08:03:11\t0\t1\t0\t0',
        });
        expect(result.marks[1]).toMatchObject({
            clock_user_id: '102',
            date: '2026-12-21',
            time: '17:45:00',
        });
        expect(result.marks[0].marked_at).toBe(new Date(2026, 11, 21, 8, 3, 11).toISOString());
    });

    it('tolerates BOM, blank lines, comments and space separated lines', () => {
        const content = [
            '\uFEFF# export reloj',
            '',
            '205 2026-01-05 07:30 0 1',
            '206 2026/01/05 18:00:45',
        ].join('\n');

        const result = parseAttlog(content);

        expect(result.errors).toEqual([]);
        expect(result.totalLines).toBe(2);
        expect(result.marks).toHaveLength(2);
        expect(result.marks[0]).toMatchObject({
            clock_user_id: '205',
            date: '2026-01-05',
            time: '07:30:00',
        });
        expect(result.marks[1]).toMatchObject({
            clock_user_id: '206',
            date: '2026-01-05',
            time: '18:00:45',
        });
    });

    it('reports malformed lines without dropping valid marks', () => {
        const content = [
            'not-a-mark',
            '101\t2026-02-30 08:00:00\t0',
            '102\t2026-03-01 25:10:00\t0',
            '103\t2026-03-01 09:15:00\t0',
        ].join('\n');

        const result = parseAttlog(content);

        expect(result.marks).toHaveLength(1);
        expect(result.marks[0].clock_user_id).toBe('103');
        expect(result.errors).toHaveLength(3);
        expect(result.errors.map(e => e.line)).toEqual([1, 2, 3]);
    });

    it('returns an empty result for empty content', () => {
        expect(parseAttlog('')).toEqual({ marks: [], errors: [], totalLines: 0 });
    });
});
