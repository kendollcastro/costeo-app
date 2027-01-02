/** Valor de la dirección (?clave=valor) si cumple el formato; sirve para abrir una pantalla en el lugar exacto. */
export const queryParam = (name: string, format: RegExp): string | null => {
    const value = new URLSearchParams(window.location.search).get(name);
    return value !== null && format.test(value) ? value : null;
};
