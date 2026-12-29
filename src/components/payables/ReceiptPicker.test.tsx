import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../contexts/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'es' }) }));
vi.mock('../../services/supabase', () => ({ supabase: null, isSupabaseConfigured: false }));

import ReceiptPicker from './ReceiptPicker';

const pdf = (name: string) => new File(['%PDF-'], name, { type: 'application/pdf' });
const onPick = vi.fn();
const drop = (files: File[], types = ['Files']) => {
    const event = { dataTransfer: { files, types } };
    fireEvent.dragEnter(screen.getByTestId('receipt-drop'), event);
    fireEvent.drop(screen.getByTestId('receipt-drop'), event);
};

describe('ReceiptPicker', () => {
    beforeEach(() => onPick.mockReset());

    it('recibe varios archivos arrastrados', async () => {
        render(<ReceiptPicker label="Adjuntar" max={5} onPick={onPick} />);
        drop([pdf('a.pdf'), pdf('b.pdf')]);
        await waitFor(() => expect(onPick).toHaveBeenCalled());
        expect(onPick.mock.calls[0][0].map((file: File) => file.name)).toEqual(['a.pdf', 'b.pdf']);
    });

    it('respeta el máximo y descarta lo que no sirve', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        render(<ReceiptPicker label="Adjuntar" max={2} onPick={onPick} />);
        drop([new File(['x'], 'nota.txt', { type: 'text/plain' }), pdf('b.pdf'), pdf('c.pdf')]);
        await waitFor(() => expect(onPick).toHaveBeenCalled());
        expect(onPick.mock.calls[0][0].map((file: File) => file.name)).toEqual(['b.pdf']);
    });

    it('ignora texto arrastrado y no recibe nada si está deshabilitado', async () => {
        const { rerender } = render(<ReceiptPicker label="Adjuntar" max={2} onPick={onPick} />);
        drop([], ['text/plain']);
        rerender(<ReceiptPicker label="Adjuntar" max={2} disabled onPick={onPick} />);
        drop([pdf('b.pdf')]);
        await new Promise(resolve => { setTimeout(resolve, 20); });
        expect(onPick).not.toHaveBeenCalled();
    });

    it('soltar fuera del cuadro no abre el archivo en el navegador', () => {
        render(<ReceiptPicker label="Adjuntar" max={2} onPick={onPick} />);
        const event = new Event('drop', { bubbles: true, cancelable: true });
        Object.assign(event, { dataTransfer: { types: ['Files'] } });
        document.body.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
    });
});
