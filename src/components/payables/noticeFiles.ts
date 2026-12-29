/** Copia lista para pegar en el chat: el portapapeles solo acepta PNG. */
export const toPng = async (file: File): Promise<Blob | null> => {
    if (!file.type.startsWith('image/')) return null;
    if (file.type === 'image/png') return file;
    try {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
        bitmap.close();
        return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    } catch {
        return null;
    }
};

export const canCopyImages = (): boolean => typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';

/**
 * En iPad y celular, "Compartir" manda el archivo directo a WhatsApp. En
 * computadora ese menú casi nunca trae WhatsApp: ahí se copia y se pega.
 */
export const canShareFiles = (files: readonly File[]): boolean =>
    files.length > 0
    && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
    && typeof navigator.canShare === 'function' && navigator.canShare({ files: [...files] });
