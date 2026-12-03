import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyMemberInfo, computeStatus } from '../src/auth/sync.js';
import { prisma } from '../src/db.js';
import { app, createUser, loginAs, resetDb } from './helpers.js';

describe('Prison militaire', () => {
  beforeEach(resetDb);

  /** Simule un événement Discord : l'utilisateur a désormais ces rôles. */
  const sync = (u: { discordId: string; displayName: string }, ...roles: string[]) =>
    applyMemberInfo(u.discordId, { discordId: u.discordId, displayName: u.displayName, avatarUrl: null, roles, joinedAt: null });

  it('le rôle « Prison militaire » donne le statut jailed, prioritaire sur 501e et État-major', () => {
    expect(computeStatus(['role-prison'])).toBe('jailed');
    expect(computeStatus(['role-prison', 'role-member', 'role-admin'])).toBe('jailed');
    expect(computeStatus(['role-member'])).toBe('member');
  });

  it("l'incarcération n'est pas un départ : pas de date de départ, grade conservé", async () => {
    const rank = await prisma.rank.create({
      data: { name: 'Private', abbreviation: 'Pvt.', order: 10, discordRoleId: 'role-pvt', branch: 'toccoa' },
    });
    const member = await createUser('member');
    await sync(member, 'role-member', 'role-pvt');
    const jailed = await sync(member, 'role-prison', 'role-pvt');
    expect(jailed!.status).toBe('jailed');
    expect(jailed!.leftAt).toBeNull();
    expect(jailed!.rankId).toBe(rank.id);
    // Libération : retour au statut membre.
    expect((await sync(member, 'role-member', 'role-pvt'))!.status).toBe('member');
  });

  it('le membre incarcéré reste affiché comme un membre normal', async () => {
    const jailed = await createUser('jailed');
    const list = await request(app).get('/api/members');
    expect(list.body.items.map((m: { id: string }) => m.id)).toContain(jailed.id);
    const detail = await request(app).get(`/api/members/${jailed.id}`);
    expect(detail.status).toBe(200);

    const viewer = await loginAs((await createUser('member')).discordId);
    expect((await viewer.get(`/api/members/${jailed.id}`)).status).toBe(200);
  });

  it("le membre incarcéré n'a que les accès d'un visiteur", async () => {
    const jailed = await createUser('jailed');
    const s = await loginAs(jailed.discordId);
    const me = await s.get('/api/auth/me');
    expect(me.body.status).toBe('jailed');
    expect(me.body.consentRequired).toBe(false);
    expect(me.body.management).toEqual({ etatMajor: false, poles: [] });

    const profile = await s.get('/api/me/profile');
    expect(profile.status).toBe(403);
    expect(profile.body.error.code).toBe('NOT_A_MEMBER');
  });

  it('un profil masqué au public reste masqué aux visiteurs, y compris au membre incarcéré', async () => {
    const hidden = await createUser('member', { publicProfile: false });
    const jailed = await createUser('jailed');
    const s = await loginAs(jailed.discordId);
    expect((await s.get(`/api/members/${hidden.id}`)).status).toBe(404);
  });
});
