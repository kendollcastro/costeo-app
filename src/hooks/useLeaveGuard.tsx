import { useCallback, useEffect, useId } from 'react';
import { Modal } from 'antd';
import { useLanguage } from '../contexts/LanguageContext';

const unsaved = new Set<string>();

/** Marca que la pantalla tiene cambios sin guardar mientras `dirty` sea true. */
export const useUnsavedChanges = (dirty: boolean): void => {
    const id = useId();
    useEffect(() => {
        if (!dirty) return;
        unsaved.add(id);
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => {
            unsaved.delete(id);
            window.removeEventListener('beforeunload', warn);
        };
    }, [dirty, id]);
};

/**
 * Antes de cambiar de sección o de periodo: si hay cambios sin guardar
 * pregunta; si no, sigue de una vez. Hay que pintar `leaveHolder`.
 */
export const useLeaveGuard = () => {
    const { t } = useLanguage();
    const [modal, leaveHolder] = Modal.useModal();
    const guardLeave = useCallback((go: () => void) => {
        if (unsaved.size === 0) {
            go();
            return;
        }
        modal.confirm({
            title: t('schedules.dirtyTitle'),
            content: t('common.unsavedLeave'),
            okText: t('schedules.dirtyLeave'),
            cancelText: t('personal.cancel'),
            onOk: go,
        });
    }, [modal, t]);
    return { guardLeave, leaveHolder };
};
