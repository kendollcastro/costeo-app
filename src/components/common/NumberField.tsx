import React from 'react';
import { InputNumber as AntInputNumber, type InputNumberProps } from 'antd';
import { formatLocaleNumber, parseLocaleNumber } from '../../utils/localeNumber';

type NumberFieldProps = Omit<InputNumberProps<number>, 'parser' | 'formatter'> & {
    /**
     * ¿"1.500" son mil quinientos? Por defecto sí en plata (precision 0–2 o
     * step de 100 o más) y no en kilos, litros u horas.
     */
    thousands?: boolean;
};

/**
 * ÚNICO campo de número de Operación. El InputNumber de Ant Design borra la
 * coma y lee "56.000" como 56: no usarlo directo en pantallas de plata.
 */
export const InputNumber: React.FC<NumberFieldProps> = ({ thousands, ...props }) => {
    const grouped = thousands ?? (props.precision !== undefined ? props.precision <= 2 : Number(props.step ?? 1) >= 100);
    return (
        <AntInputNumber<number>
            inputMode="decimal"
            {...props}
            parser={text => parseLocaleNumber(text ?? '', grouped) as unknown as number}
            formatter={(value, info) => (info.userTyping ? info.input : formatLocaleNumber(value))}
        />
    );
};
