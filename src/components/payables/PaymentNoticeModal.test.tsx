import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../contexts/LanguageContext';
import PaymentNoticeModal from './PaymentNoticeModal';

const png = new File(['x'], 'comprobante.png', { type: 'image/png' });
const pdf = new File(['x'], 'comprobante.pdf', { type: 'application/pdf' });
const one = [png];
const two = [png, pdf];

const show = (files: readonly File[]) => render(
    <LanguageProvider>
        <PaymentNoticeModal open title="Aviso" messageText="Hola" phone="80000000" files={files} onChange={() => undefined} onClose={() => undefined} />
    </LanguageProvider>,
);

const calls: string[] = [];
const write = vi.fn(async () => { calls.push('copy'); });
const share = vi.fn(async () => undefined);
let touch = false;

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    localStorage.setItem('language', 'es');
    calls.length = 0;
    touch = false;
    vi.stubGlobal('ClipboardItem', class { data: unknown; constructor(data: unknown) { this.data = data; } });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write, writeText: vi.fn(async () => undefined) } });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    URL.createObjectURL = vi.fn(() => `blob:${Math.random()}`);
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(window, 'open').mockImplementation(() => { calls.push('open'); return null; });
    const original = window.matchMedia;
    vi.spyOn(window, 'matchMedia').mockImplementation(query => (query === '(pointer: coarse)' ? { matches: touch } as MediaQueryList : original?.(query) ?? { matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('PaymentNoticeModal', () => {
    it('copies the only image before opening WhatsApp on a computer', async () => {
        show(one);
        await screen.findByRole('link', { name: /1$/ });
        fireEvent.click(screen.getByRole('button', { name: /WhatsApp/ }));
        await waitFor(() => expect(calls).toEqual(['copy', 'open']));
    });

    it('shares every file with the text on a touch device', async () => {
        touch = true;
        show(two);
        await screen.findByRole('link', { name: /2$/ });
        fireEvent.click(screen.getByRole('button', { name: /share-alt/ }));
        await waitFor(() => expect(share).toHaveBeenCalledWith({ files: two, text: 'Hola' }));
    });

    it('opens WhatsApp without touching the clipboard when there is no receipt', async () => {
        show([]);
        fireEvent.click(screen.getByRole('button', { name: /WhatsApp/ }));
        await waitFor(() => expect(calls).toEqual(['open']));
    });
});
