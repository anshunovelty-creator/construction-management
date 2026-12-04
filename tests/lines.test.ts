import { describe, expect, it } from 'vitest';
import { canRemoveLine } from '@/lib/lines';

const me = { user_id: 'u1', is_superadmin: false };
const now = new Date().toISOString();
const yesterday = new Date(Date.now() - 86_400_000).toISOString();

describe('canRemoveLine', () => {
  it('lets whoever typed an unpaid line remove it the same day', () => {
    expect(canRemoveLine(me, { created_by: 'u1', created_at: now })).toBe(true);
  });
  it('refuses another person, an earlier day, a paid line or a line it knows nothing about', () => {
    expect(canRemoveLine(me, { created_by: 'u2', created_at: now })).toBe(false);
    expect(canRemoveLine(me, { created_by: 'u1', created_at: yesterday })).toBe(false);
    expect(canRemoveLine(me, { created_by: 'u1', created_at: now, entry_id: 'e1' })).toBe(false);
    expect(canRemoveLine(me, {})).toBe(false);
  });
  it('lets the super-admin remove any line', () => {
    expect(canRemoveLine({ user_id: 'x', is_superadmin: true }, { created_by: 'u2', created_at: yesterday, entry_id: 'e1' })).toBe(true);
  });
});
