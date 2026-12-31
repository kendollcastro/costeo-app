import React, { useCallback } from 'react';
import PdfFileButton from '../common/PdfFileButton';
import { buildCommissionFile } from '../../services/commissions';

interface CommissionFileProps {
    clientId: string;
    commissionIds: readonly string[];
    /** Fecha o mes con que empieza el nombre, para que en la carpeta queden en orden. */
    prefix: string;
    name: string;
    label: string;
    /** Lo genera al aparecer, sin tocar nada. */
    auto?: boolean;
    primary?: boolean;
    /** Lista por pagar en vez del comprobante de lo pagado. */
    pending?: boolean;
}

/** El PDF de un pago, de un mes o de lo que falta pagar. */
const CommissionFile: React.FC<CommissionFileProps> = ({ clientId, commissionIds, prefix, name, label, auto, primary, pending }) => {
    const ids = commissionIds.join(',');
    const build = useCallback(() => buildCommissionFile(clientId, ids.split(','), name, pending), [clientId, ids, name, pending]);
    return <PdfFileButton build={build} prefix={prefix} name={name} label={label} auto={auto} primary={primary} />;
};

export default CommissionFile;
