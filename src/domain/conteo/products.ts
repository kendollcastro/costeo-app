/** Producto contable mínimo para agrupar y medir progreso. */
export interface CountProductLike {
    id: string;
    section: string;
    sort_order: number;
    name: string;
    count_unit: string;
    min_qty: number | null;
    max_qty: number | null;
    count_last: boolean;
    active: boolean;
}

export interface ProductGroup<T> {
    key: string;
    section: string;
    countLast: boolean;
    products: T[];
}

export const COUNT_LAST_GROUP_KEY = '__count_last__';

/**
 * Agrupa por sección y ordena por sort_order (luego nombre). Los productos
 * marcados count_last van en un grupo final ("Contar al final").
 * Solo incluye activos.
 */
export const groupCountProducts = <T extends CountProductLike>(
    products: readonly T[],
    countLastLabel: string
): ProductGroup<T>[] => {
    const active = products.filter(product => product.active);
    const normal = active.filter(product => !product.count_last);
    const last = active.filter(product => product.count_last);

    const bySection = new Map<string, T[]>();
    for (const product of normal) {
        const list = bySection.get(product.section) ?? [];
        list.push(product);
        bySection.set(product.section, list);
    }

    const sortProducts = (list: T[]): T[] =>
        [...list].sort((a, b) =>
            a.sort_order - b.sort_order || a.name.localeCompare(b.name)
        );

    const groups: ProductGroup<T>[] = [...bySection.entries()]
        .map(([section, list]) => ({
            key: section,
            section,
            countLast: false,
            products: sortProducts(list),
        }))
        .sort((a, b) => {
            const minA = Math.min(...a.products.map(product => product.sort_order));
            const minB = Math.min(...b.products.map(product => product.sort_order));
            return minA - minB || a.section.localeCompare(b.section);
        });

    if (last.length > 0) {
        groups.push({
            key: COUNT_LAST_GROUP_KEY,
            section: countLastLabel,
            countLast: true,
            products: sortProducts(last),
        });
    }
    return groups;
};

/**
 * ¿Mostrar la fila con "Solo sin contar"? Un producto que se está contando
 * sigue visible hasta que el usuario cambie el filtro o la búsqueda.
 */
export const showUncountedRow = (input: {
    counted: boolean;
    keptVisible: boolean;
}): boolean => !input.counted || input.keptVisible;

export interface CountProgress {
    counted: number;
    total: number;
    percent: number;
}

/**
 * Progreso: contados / activos. Una línea presente (qty >= 0) cuenta como
 * contada; sin contar NO es cero y no se cuenta.
 */
export const countProgress = (
    products: readonly CountProductLike[],
    countedProductIds: ReadonlySet<string>
): CountProgress => {
    const active = products.filter(product => product.active);
    const counted = active.filter(product => countedProductIds.has(product.id)).length;
    const total = active.length;
    return {
        counted,
        total,
        percent: total > 0 ? Math.round((counted / total) * 100) : 0,
    };
};
