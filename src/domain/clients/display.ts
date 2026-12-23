import type { Client } from '../../types';
import type { Language } from '../../i18n/translations';
import { formatMoney } from '../../utils/personal';

/** Restaurantes con Invu como POS no usan recetas, inventario ni costo de comida propios. */
export const isInvuClient = (client: Pick<Client, 'pos_provider'>): boolean =>
    client.pos_provider === 'invu';

/** Oculta métricas de costo de comida e inventario en tarjetas y diagnóstico. */
export const showsCostDiagnostics = (client: Pick<Client, 'pos_provider'>): boolean =>
    !isInvuClient(client);

/** Formatea un monto con la moneda del restaurante de la tarjeta, no con la del restaurante activo. */
export const formatClientMoney = (
    client: Pick<Client, 'currency'>,
    value: number,
    language: Language
): string => formatMoney(value, client.currency, language);
