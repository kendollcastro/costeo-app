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
