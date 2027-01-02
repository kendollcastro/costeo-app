import { expect, it, vi } from 'vitest';

const signOutMock = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock('./supabase', () => ({ isSupabaseConfigured: true, initialUrlHash: '', supabase: { auth: { signOut: signOutMock } } }));

import { signOut } from './auth';

it('signs out of this device only', async () => {
    await signOut();
    expect(signOutMock).toHaveBeenCalledWith({ scope: 'local' });
});
