/**
 * Resumen por orden para cierres de caja y comisiones.
 * Función pura. No guarda datos del cliente (nombre, cédula, teléfono).
 * Las notas de crédito van en negativo.
 */
import { isRecord, orderCloseDay, orderNumCita, originalCreditNumCita, type JsonRecord } from './parse.ts';
import { SalesAccumulator, label } from './sales.ts';

export interface OrderSummary {
    order_id: string;
    num_cita: string;
    original_num_cita: string;
    kind: 'closed' | 'credit';
    day: string;
    closed_time: string;
    invoice: string;
    table_name: string;
    waiter: string;
    cashier: string;
    guests: number;
    total: number;
    net: number;
    payments: { name: string; amount: number }[];
}

export const summarizeOrder = (order: JsonRecord, kind: 'closed' | 'credit'): OrderSummary | null => {
    const day = orderCloseDay(order);
    const orderId = order.id == null ? '' : String(order.id).trim();
    if (!day || !orderId) return null;

    // Mismo cálculo que las ventas del día, con una sola orden.
    const sales = new SalesAccumulator([day]);
    sales.add([order], kind);
    const [totals] = sales.result();
    // Órdenes en 0 (mesas divididas) sin pagos: no aportan nada.
    if (Math.abs(totals.total) < 0.005 && totals.payments.every(row => row.amount === 0)) return null;

    const numCita = orderNumCita(order);
    const time = String(order.fecha_cierre_date ?? '').match(/[ T](\d{2}:\d{2})/);
    return {
        order_id: orderId,
        num_cita: numCita,
        original_num_cita: kind === 'credit' ? originalCreditNumCita(numCita) : '',
        kind,
        day,
        closed_time: time ? time[1] : '',
        invoice: label(order.numero_factura),
        table_name: isRecord(order.mesa) ? label(order.mesa.nombre) : '',
        waiter: label(order.nombre_empleado_apertura),
        cashier: label(order.nombre_empleado_cierre),
        guests: totals.guests,
        total: totals.total,
        net: totals.net,
        payments: totals.payments
            .filter(row => row.amount !== 0)
            .map(row => ({ name: row.name, amount: row.amount })),
    };
};
