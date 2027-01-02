/**
 * Dónde queda la sesión: con "Recordarme" en localStorage (sigue abierta al cerrar
 * el navegador); sin marcar, en sessionStorage (se va al cerrar la pestaña).
 * La contraseña nunca se guarda aquí: eso lo hace el navegador si la persona quiere.
 */
const REMEMBER_KEY = 'siwafood.remember';
const EMAIL_KEY = 'siwafood.lastEmail';

const safe = <T,>(action: () => T, fallback: T): T => {
    try { return action(); } catch (cause) { console.error('[sessionStore]', cause); return fallback; }
};

export const isRemembered = (): boolean => safe(() => window.localStorage.getItem(REMEMBER_KEY) !== '0', true);

export const rememberedEmail = (): string => safe(() => (isRemembered() ? window.localStorage.getItem(EMAIL_KEY) ?? '' : ''), '');

/** Se llama antes de entrar: decide dónde guarda Supabase la sesión que sigue. */
export const setRemembered = (remember: boolean): void => safe(() => {
    window.localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
    if (!remember) window.localStorage.removeItem(EMAIL_KEY);
}, undefined);

/** Solo después de entrar bien, para no guardar un correo mal escrito. */
export const saveEmail = (email: string): void => safe(() => {
    if (isRemembered()) window.localStorage.setItem(EMAIL_KEY, email.trim());
}, undefined);

export const sessionStore = {
    getItem: (key: string): string | null => safe(() => window.sessionStorage.getItem(key) ?? window.localStorage.getItem(key), null),
    setItem: (key: string, value: string): void => safe(() => {
        const [target, other] = isRemembered() ? [window.localStorage, window.sessionStorage] : [window.sessionStorage, window.localStorage];
        target.setItem(key, value);
        other.removeItem(key);
    }, undefined),
    removeItem: (key: string): void => safe(() => {
        window.sessionStorage.removeItem(key);
        window.localStorage.removeItem(key);
    }, undefined),
};
