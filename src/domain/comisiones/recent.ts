import type { Commission } from '../../types';

/** Proveedores por la última vez que se les registró algo, el más reciente primero. */
export const recentProviders = (commissions: readonly Commission[]): string[] =>
    [...new Set(
        commissions.filter(item => item.status !== 'anulada')
            .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
            .map(item => item.provider_id)
    )];
