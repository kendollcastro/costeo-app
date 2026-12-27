import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CountProduct } from '../../types';
import type { Heard, VoiceIO } from '../../services/voice';

const lang = vi.hoisted(() => ({ t: (key: string) => key, language: 'es' as const }));
vi.mock('../../contexts/LanguageContext', () => ({ useLanguage: () => lang }));

import VoiceCount from './VoiceCount';

const product = (id: string, name: string, max: number | null = 20): CountProduct => ({
    id, client_id: 'demo', ref: null, area: 'Cocina', section: 'Mariscos', sort_order: 1, name, count_unit: 'paquete', invu_code: '', invu_name: '',
    invu_unit: 'Unidad', factor: 1, step: 1, min_qty: null, max_qty: max, shared: false, count_last: false, active: true, note: '', parts: null,
});
const text = (value: string): Heard => ({ type: 'text', text: value, alternatives: [value] });

const fakeIO = (script: Heard[]) => {
    const said: string[] = [];
    const io: VoiceIO = {
        supported: true,
        speak: async value => { said.push(value); },
        listen: () => (script.length > 0 ? Promise.resolve(script.shift() as Heard) : new Promise(() => undefined)),
        cancel: () => undefined,
    };
    return { io, said };
};
const open = async (script: Heard[], products = [product('a', 'Pinky (camarón pelado)'), product('b', 'Jumbo')], button = 'stock.voice.start') => {
    const { io, said } = fakeIO(script);
    const onSet = vi.fn();
    render(<VoiceCount products={products} onSet={onSet} onClose={() => undefined} io={io} />);
    await act(async () => { fireEvent.click(screen.getByText(button)); });
    return { onSet, said };
};

describe('contar hablando', () => {
    it('pregunta, anota, repite la cantidad y pasa al siguiente', async () => {
        const { onSet, said } = await open([text('dieciocho'), text('no hay')]);
        await waitFor(() => expect(onSet.mock.calls).toEqual([['a', 18], ['b', 0]]));
        expect(said[0]).toBe('Mariscos. Pinky. ¿paquetes?');
        expect(said[1]).toBe('18. Jumbo. ¿paquetes?');
        await screen.findByText('stock.voice.done');
    });

    it('si no entiende, no anota nada', async () => {
        const { onSet, said } = await open([text('pasame dos platos')]);
        await waitFor(() => expect(said).toContain('stock.voice.saidUnknown'));
        expect(onSet).not.toHaveBeenCalled();
    });

    it('una cantidad rara se confirma antes de anotar', async () => {
        const { onSet } = await open([text('ochenta'), text('no'), text('dieciocho')], [product('a', 'Pinky', 20)]);
        await waitFor(() => expect(onSet.mock.calls).toEqual([['a', 18]]));
    });

    it('atrás corrige el anterior', async () => {
        const { onSet } = await open([text('ocho'), text('atrás'), text('nueve')]);
        await waitFor(() => expect(onSet.mock.calls).toEqual([['a', 8], ['a', 9]]));
    });

    it('si el micrófono se muere después de hablar, apaga la voz y avisa', async () => {
        const { onSet } = await open([{ type: 'dead' }, { type: 'dead' }]);
        await screen.findByText('stock.voice.err.dead');
        expect(screen.getByRole('switch')).not.toBeChecked();
        expect(onSet).not.toHaveBeenCalled();
    });

    it('la prueba no guarda', async () => {
        const { onSet } = await open([text('uno'), text('dos')], undefined, 'stock.voice.practice');
        await screen.findByText('stock.voice.practiceDone');
        expect(onSet).not.toHaveBeenCalled();
    });
});
