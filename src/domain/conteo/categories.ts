import { countProgress, type CountProductLike, type ProductGroup } from './products';

export interface CategoryProgress {
    key: string;
    section: string;
    counted: number;
    total: number;
    percent: number;
    complete: boolean;
}

/** Progreso por categoría (contados / activos) y check al completarse. */
export const categoryProgress = <T extends CountProductLike>(
    groups: readonly ProductGroup<T>[],
    countedIds: ReadonlySet<string>
): CategoryProgress[] => groups.map(group => {
    const progress = countProgress(group.products, countedIds);
    return {
        key: group.key,
        section: group.section,
        counted: progress.counted,
        total: progress.total,
        percent: progress.percent,
        complete: progress.total > 0 && progress.counted === progress.total,
    };
});

/** Siguiente categoría en el orden de los grupos; en la última, null. */
export const nextCategoryKey = <T extends CountProductLike>(
    groups: readonly ProductGroup<T>[],
    currentKey: string | null
): string | null => {
    const index = groups.findIndex(group => group.key === currentKey);
    return index >= 0 && index + 1 < groups.length ? groups[index + 1].key : null;
};
