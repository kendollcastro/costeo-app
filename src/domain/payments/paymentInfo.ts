/**
 * Estado de carga de los datos de pago de un proveedor.
 * Guarda SIEMPRE a qué proveedor pertenece lo cargado: nunca se muestran los
 * datos de otro proveedor, ni cuando la respuesta anterior llega tarde.
 */
export interface PaymentInfoState<T> {
    vendorId: string;
    status: 'idle' | 'loading' | 'ready' | 'error';
    data: T | null;
}

export const idlePaymentInfo = <T>(): PaymentInfoState<T> => ({
    vendorId: '',
    status: 'idle',
    data: null,
});

/** Al cambiar de proveedor se empieza de cero (borra lo anterior). */
export const startPaymentInfo = <T>(vendorId: string): PaymentInfoState<T> => ({
    vendorId,
    status: 'loading',
    data: null,
});

export const receivePaymentInfo = <T>(
    vendorId: string,
    data: T | null
): PaymentInfoState<T> => ({
    vendorId,
    status: 'ready',
    data,
});

export const failPaymentInfo = <T>(vendorId: string): PaymentInfoState<T> => ({
    vendorId,
    status: 'error',
    data: null,
});

/** Datos solo si son del proveedor pedido (y ya cargaron). */
export const paymentInfoFor = <T>(
    state: PaymentInfoState<T>,
    vendorId: string
): T | null =>
    state.status === 'ready' && state.vendorId === vendorId ? state.data : null;

export const isPaymentInfoLoading = <T>(
    state: PaymentInfoState<T>,
    vendorId: string
): boolean => state.status === 'loading' && state.vendorId === vendorId;

export const isPaymentInfoError = <T>(
    state: PaymentInfoState<T>,
    vendorId: string
): boolean => state.status === 'error' && state.vendorId === vendorId;

/**
 * ¿Se puede mostrar/usar el formulario bancario y guardarlo?
 * Solo con datos cargados correctamente del proveedor elegido: ni en carga ni
 * tras un error.
 */
export const canUsePaymentForm = <T>(
    state: PaymentInfoState<T>,
    vendorId: string
): boolean => state.status === 'ready' && state.vendorId === vendorId;

/**
 * ¿Aplicar la respuesta que llegó? Solo si es del proveedor que se está
 * mostrando AHORA. Una respuesta tardía de un proveedor anterior se ignora:
 * no cambia el estado ni la forma de pago preseleccionada del actual.
 */
export const shouldApplyPaymentInfo = (
    responseVendorId: string,
    currentVendorId: string
): boolean => responseVendorId === currentVendorId;
