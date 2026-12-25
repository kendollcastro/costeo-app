/** Validación de contraseñas nuevas (cambio y recuperación). Mínimo 10 caracteres. */
export const MIN_PASSWORD_LENGTH = 10;

export type PasswordValidationError =
    | 'tooShort'
    | 'mismatch'
    | 'emptyCurrent';

export interface PasswordValidationInput {
    current?: string;
    next: string;
    repeat: string;
}

/**
 * Devuelve el primer problema (en este orden) o null si está todo bien.
 * La contraseña actual se verifica contra Supabase en la pantalla; acá solo
 * se exige que no esté vacía cuando se pide cambiarla.
 */
export const validateNewPassword = ({
    current,
    next,
    repeat,
}: PasswordValidationInput): PasswordValidationError | null => {
    if (current !== undefined && current.trim() === '') return 'emptyCurrent';
    if (!next || next.length < MIN_PASSWORD_LENGTH) return 'tooShort';
    if (next !== repeat) return 'mismatch';
    return null;
};

/** El hash trae un enlace de recuperación (`type=recovery`). */
export const isRecoveryHash = (hash: string): boolean => /type=recovery/i.test(hash);

/** El hash trae un error de enlace vencido o inválido. */
export const hasRecoveryError = (hash: string): boolean =>
    /error_code=/i.test(hash) || /otp_expired/i.test(hash);

/**
 * Qué mostrar en /nueva-contrasena:
 * - 'form': se llegó por un enlace de recuperación con sesión válida.
 * - 'redirectChange': hay sesión normal (no de recuperación): mandar a
 *   "Cambiar mi contraseña", que pide la actual.
 * - 'expired': sin sesión o enlace vencido.
 */
export type NewPasswordMode = 'form' | 'redirectChange' | 'expired';

export const resolveNewPasswordMode = (input: {
    hasSession: boolean;
    recovery: boolean;
    expired: boolean;
}): NewPasswordMode => {
    if (!input.hasSession) return 'expired';
    if (input.expired && !input.recovery) return 'expired';
    if (input.recovery) return 'form';
    return 'redirectChange';
};
