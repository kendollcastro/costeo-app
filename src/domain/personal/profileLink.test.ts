import { describe, it, expect } from 'vitest';
import {
    USER_ALREADY_LINKED_MESSAGE,
    canManageProfileLinks,
    getLinkableProfiles,
    isUserAlreadyLinkedError,
    mapUserDuplicateError,
    profileOptionLabel,
} from './profileLink';
import type { UserRole } from '../auth/roles';

const profiles = [
    { id: 'p-owner', email: 'owner@example.test', full_name: 'Ana Ficticia', role: 'owner' as UserRole, client_id: 'origen' },
    { id: 'p-staff', email: 'staff@example.test', full_name: 'Luis Ficticio', role: 'staff' as UserRole, client_id: 'origen' },
    { id: 'p-manager', email: 'manager@example.test', full_name: '', role: 'manager' as UserRole, client_id: 'origen' },
    { id: 'p-consultant', email: 'consultant@example.test', full_name: 'Consultor Ficticio', role: 'consultant' as UserRole, client_id: null },
    { id: 'p-linked', email: 'linked@example.test', full_name: 'María Ficticia', role: 'floor_lead' as UserRole, client_id: 'origen' },
];

const employees = [
    { id: 'emp-1', user_id: 'p-linked' },
    { id: 'emp-2', user_id: null },
    { id: 'emp-3', user_id: 'p-manager' },
];

describe('profile linking rules', () => {
    it('allows only consultant and owner to manage links', () => {
        expect(canManageProfileLinks('consultant')).toBe(true);
        expect(canManageProfileLinks('owner')).toBe(true);
        expect(canManageProfileLinks('manager')).toBe(false);
        expect(canManageProfileLinks('staff')).toBe(false);
        expect(canManageProfileLinks(null)).toBe(false);
    });

    it('excludes consultants and profiles linked to another employee', () => {
        const linkable = getLinkableProfiles(profiles, employees, 'emp-2');
        expect(linkable.map(profile => profile.id)).toEqual(['p-owner', 'p-staff']);
    });

    it('keeps the profile already linked to the current employee', () => {
        const linkable = getLinkableProfiles(profiles, employees, 'emp-1');
        expect(linkable.map(profile => profile.id)).toEqual(['p-owner', 'p-staff', 'p-linked']);
    });

    it('shows name and email in option labels', () => {
        expect(profileOptionLabel(profiles[0])).toBe('Ana Ficticia — owner@example.test');
        expect(profileOptionLabel(profiles[2])).toBe('manager@example.test');
    });

    it('maps duplicate user_id errors to the exact message', () => {
        expect(mapUserDuplicateError({
            code: '23505',
            message: 'duplicate key value violates unique constraint "employees_client_id_user_id_key"',
        })).toBe('Ese usuario ya está vinculado a otra persona');
        expect(USER_ALREADY_LINKED_MESSAGE).toBe('Ese usuario ya está vinculado a otra persona');

        expect(mapUserDuplicateError({
            code: '23505',
            message: 'duplicate key value violates unique constraint "employees_client_invu_customer_uidx"',
        })).toBeNull();
        expect(mapUserDuplicateError({ code: '23505', message: 'other constraint' })).toBeNull();
        expect(mapUserDuplicateError({ code: '23503', message: 'user_id' })).toBeNull();
    });

    it('recognizes the duplicate error by exact message', () => {
        expect(isUserAlreadyLinkedError(new Error(USER_ALREADY_LINKED_MESSAGE))).toBe(true);
        expect(isUserAlreadyLinkedError(new Error('otro error'))).toBe(false);
    });
});
