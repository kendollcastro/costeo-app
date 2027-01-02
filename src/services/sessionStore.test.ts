import { beforeEach, describe, expect, it } from 'vitest';
import { isRemembered, rememberedEmail, saveEmail, sessionStore, setRemembered } from './sessionStore';

describe('sessionStore', () => {
    beforeEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });

    it('remembers by default and keeps sessions that already existed', () => {
        window.localStorage.setItem('sb', 'old');
        expect(isRemembered()).toBe(true);
        expect(sessionStore.getItem('sb')).toBe('old');
    });

    it('keeps the session only in the tab when it is not remembered', () => {
        window.localStorage.setItem('sb', 'old');
        setRemembered(false);
        sessionStore.setItem('sb', 'new');
        expect(window.localStorage.getItem('sb')).toBeNull();
        expect(sessionStore.getItem('sb')).toBe('new');
    });

    it('moves the session back when it is remembered again', () => {
        setRemembered(false);
        sessionStore.setItem('sb', 'tab');
        setRemembered(true);
        sessionStore.setItem('sb', 'kept');
        expect(window.sessionStorage.getItem('sb')).toBeNull();
        expect(window.localStorage.getItem('sb')).toBe('kept');
    });

    it('removes the session from both places', () => {
        window.localStorage.setItem('sb', 'a');
        window.sessionStorage.setItem('sb', 'b');
        sessionStore.removeItem('sb');
        expect(sessionStore.getItem('sb')).toBeNull();
    });

    it('remembers the email only when asked to', () => {
        setRemembered(true);
        saveEmail(' ana@example.test ');
        expect(rememberedEmail()).toBe('ana@example.test');
        setRemembered(false);
        saveEmail('luis@example.test');
        expect(rememberedEmail()).toBe('');
        setRemembered(true);
        expect(rememberedEmail()).toBe('');
    });
});
