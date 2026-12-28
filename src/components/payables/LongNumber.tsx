import React, { useState } from 'react';
import { Typography } from 'antd';
import { shortBillNumber } from '../../domain/cxp/statement';

const { Text } = Typography;

/** Números largos (20+ dígitos): últimos 10 y el completo al tocarlo. */
const LongNumber: React.FC<{ value: string }> = ({ value }) => {
    const [open, setOpen] = useState(false);
    const short = shortBillNumber(value);
    if (short === value) {
        return <Text style={{ fontSize: 13 }}>{value}</Text>;
    }
    return (
        <Text
            style={{ fontSize: 13, cursor: 'pointer', fontVariantNumeric: 'tabular-nums' }}
            title={value}
            onClick={() => setOpen(prev => !prev)}
        >
            {open ? value : short}
        </Text>
    );
};

export default LongNumber;
