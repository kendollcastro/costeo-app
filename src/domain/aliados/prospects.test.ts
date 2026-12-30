import { describe, expect, it } from 'vitest';
import { byUrgency, canMessage, fillTemplate, isDue, mailUrl, pickTemplate, replyRate, stepFor, webUrl, whatsappNumber, type Prospect, type ProspectTemplate } from './prospects';

const make = (over: Partial<Prospect> = {}): Prospect => ({
    id: 'a', name: 'Hotel Demo', kind: 'hotel', zone: 'Z', priority: 'media', contact_name: '', whatsapp: '', phone: '', email: '', web: '', source: '', notes: '', lang: 'es',
    next_step: '', next_step_date: null, status: 'nuevo', steps_sent: 0, last_contact_at: null, replied_at: null, ally_at: null, created_at: '', provider_id: null, maybe_name: null, code: null, ...over,
});

describe('prospects', () => {
    it('finds a WhatsApp number, never a landline', () => {
        expect(whatsappNumber({ whatsapp: '+506 8000-0001', phone: '' })).toBe('50680000001');
        expect(whatsappNumber({ whatsapp: '', phone: '8000 0001' })).toBe('50680000001');
        expect(whatsappNumber({ whatsapp: '', phone: '+506 2643-0000' })).toBeNull();
        expect(whatsappNumber({ whatsapp: '+506 2479-0000', phone: '' })).toBe('50624790000');
        expect(whatsappNumber({ whatsapp: '+1 305-555-0100', phone: '' })).toBe('13055550100');
        expect(whatsappNumber({ whatsapp: '', phone: '+1 800-555-0100' })).toBeNull();
    });

    it('says who is due today and in which order', () => {
        const today = '2026-02-10';
        expect(isDue(make(), today)).toBe(false);
        expect(isDue(make({ email: 'a@demo.test' }), today)).toBe(true);
        expect(isDue(make({ status: 'contactado', next_step_date: '2026-02-10' }), today)).toBe(true);
        expect(isDue(make({ status: 'contactado', next_step_date: '2026-02-11' }), today)).toBe(false);
        expect(isDue(make({ status: 'no_contactar', next_step_date: '2026-02-01' }), today)).toBe(false);
        const list = [make({ id: 'n', priority: 'alta' }), make({ id: 'c', status: 'contactado', next_step_date: today }), make({ id: 'r', status: 'respondio', next_step_date: today })];
        expect(list.sort(byUrgency).map(item => item.id)).toEqual(['r', 'c', 'n']);
    });

    it('stops after three messages and never writes to opted-out businesses', () => {
        expect([0, 1, 2, 3].map(steps_sent => stepFor(make({ steps_sent })))).toEqual(['p1', 's2', 's3', null]);
        expect(stepFor(make({ status: 'aliado' }))).toBe('bienvenida');
        expect(canMessage('no_contactar')).toBe(false);
    });

    it('falls back to the closest template and fills it', () => {
        const templates: ProspectTemplate[] = [
            { step: 'p1', channel: 'correo', lang: 'en', subject: 'Hi', body: 'x' }, { step: 'p1', channel: 'whatsapp', lang: 'es', subject: '', body: 'y' },
        ];
        expect(pickTemplate(templates, 'p1', 'whatsapp', 'en')?.body).toBe('x');
        expect(pickTemplate(templates, 's2', 'whatsapp', 'es')).toBeNull();
        expect(fillTemplate('Hola {{nombre}}, {{ negocio }} {{codigo}}', make({ code: 'ORG-1' }))).toBe('Hola equipo de Hotel Demo, Hotel Demo ORG-1');
        expect(fillTemplate('{{negocio}}', make({ name: '$& Demo' }))).toBe('$& Demo');
    });

    it('builds safe links and a reply rate', () => {
        expect(webUrl('demo.test/x')).toBe('https://demo.test/x');
        expect(webUrl('javascript:alert(1)')).toBeNull();
        expect(mailUrl('a@demo.test', 'Uno & dos', 'l1\nl2')).toBe('mailto:a@demo.test?subject=Uno%20%26%20dos&body=l1%0D%0Al2');
        expect(replyRate([make()])).toBeNull();
        expect(replyRate([make({ last_contact_at: 'x' }), make({ last_contact_at: 'x', replied_at: 'y' })])).toBe(50);
    });
});
