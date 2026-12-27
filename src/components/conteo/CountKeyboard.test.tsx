import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../../contexts/LanguageContext', () => ({
    useLanguage: () => ({ t: (key: string) => key, language: 'es' as const }),
}));

import CountKeyboard from './CountKeyboard';

const setup = (current: number | null = null, unit = 'kg') => {
    const onChange = vi.fn();
    const onCancel = vi.fn();
    render(
        <CountKeyboard title="Tomate" unit={unit} current={current} onChange={onChange} onCancel={onCancel} />
    );
    return { onChange, onCancel };
};

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('CountKeyboard', () => {
    it('cancelar no guarda nada', () => {
        const { onChange, onCancel } = setup();
        press('7');
        fireEvent.click(screen.getAllByLabelText('Close')[0]);
        expect(onCancel).toHaveBeenCalled();
        expect(onChange).not.toHaveBeenCalled();
    });

    it('"Borrar" y Listo dejan la casilla sin contar (null)', () => {
        const { onChange } = setup();
        press('stock.pad.clear');
        press('stock.pad.done');
        expect(onChange).toHaveBeenCalledWith(null);
    });

    it('"Listo" sin escribir nada conserva la cantidad que había', () => {
        const { onChange, onCancel } = setup(12);
        press('stock.pad.done');
        expect(onChange).not.toHaveBeenCalled();
        expect(onCancel).toHaveBeenCalled();
    });

    it('"Borrar" una cantidad ya contada la deja sin contar', () => {
        const { onChange } = setup(12);
        press('stock.pad.clear');
        expect(screen.getByText('stock.uncounted')).toBeTruthy();
        press('stock.pad.done');
        expect(onChange).toHaveBeenCalledWith(null);
    });

    it('suma con el "+" ("12 + 4" = 16)', () => {
        const { onChange } = setup();
        press('1');
        press('2');
        press('+');
        press('4');
        press('stock.pad.done');
        expect(onChange).toHaveBeenCalledWith(16);
    });

    it('en un producto por kilo, 3000 se guarda como 3 kg y se ve antes', () => {
        const { onChange } = setup();
        ['3', '0', '00'].forEach(press);
        expect(screen.getByText('= 3 kg')).toBeInTheDocument();
        press('stock.pad.done');
        expect(onChange).toHaveBeenCalledWith(3);
    });

    it('1400 unidades pide confirmar', () => {
        const { onChange } = setup(null, 'unidad');
        ['1', '4', '00'].forEach(press);
        press('stock.pad.done');
        expect(onChange).not.toHaveBeenCalled();
        press('stock.pad.done');
        expect(onChange).toHaveBeenCalledWith(1400);
    });
});
