export interface OrderRow {
    section: string;
    name: string;
    qty: number;
    count_unit: string;
    to_order: number;
}

export interface OrderListLabels {
    title?: string;
    orderVerb: string;
}

/**
 * Texto de la "lista de pedido" para copiar (WhatsApp). Agrupa por sección.
 * Ej.: "• Tomate: contado 1 kg · Pedir 3 kg".
 */
export const formatOrderListText = (
    rows: readonly OrderRow[],
    labels: OrderListLabels
): string => {
    const lines: string[] = [];
    if (labels.title) lines.push(labels.title);

    const bySection = new Map<string, OrderRow[]>();
    for (const row of rows) {
        const list = bySection.get(row.section) ?? [];
        list.push(row);
        bySection.set(row.section, list);
    }

    for (const [section, list] of bySection) {
        if (section) lines.push(section);
        for (const row of list) {
            lines.push(`• ${row.name}: ${row.qty} ${row.count_unit} · ${labels.orderVerb} ${row.to_order} ${row.count_unit}`);
        }
    }
    return lines.join('\n');
};
