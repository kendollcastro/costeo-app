import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { InputNumber } from './NumberField';

const setup = (props: { precision?: number; step?: number; max?: number }) => {
    const onChange = vi.fn();
    const Field = () => {
        const [value, setValue] = useState<number | null>(null);
        return <InputNumber {...props} min={0} value={value} onChange={next => { setValue(next); onChange(next); }} />;
    };
    render(<Field />);
    const input = screen.getByRole('spinbutton') as HTMLInputElement;
    const type = (text: string) => {
        fireEvent.focus(input);
        // Tecla por tecla, como en el teclado de la tableta.
        for (let i = 1; i <= text.length; i += 1) fireEvent.change(input, { target: { value: text.slice(0, i) } });
        fireEvent.blur(input);
        return { value: onChange.mock.calls.at(-1)?.[0], shown: input.value };
    };
    return { type };
};

describe('campo de números', () => {
    it.each([['56.000', 56000, '56 000'], ['56,000', 56000, '56 000'], ['2500,50', 2500.5, '2 500,5'], ['1.500.000', 1500000, '1 500 000']])(
        'plata: %s', (text, value, shown) => {
            expect(setup({ precision: 2 }).type(text)).toEqual({ value, shown });
        });

    it.each([['1,5', 1.5, '1,5'], ['1.250', 1.25, '1,25'], ['0,75', 0.75, '0,75']])(
        'kilos: %s', (text, value, shown) => {
            expect(setup({ step: 0.1 }).type(text)).toEqual({ value, shown });
        });
});
