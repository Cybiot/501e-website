import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { runRetention } from '../src/jobs/index.js';
import { deleteUserData } from '../src/lib/gdpr.js';
import { createMedal, createUser, loginAs, mockDiscord, resetDb } from './helpers.js';

const MP_API = '/api/gestion/police-militaire';

/** Membre présent sur le serveur Discord simulé, sans fiche sur le site. */
function guildOnly(discordId: string, displayName: string, roles: string[] = ['role-member']) {
  mockDiscord().guildOnlyMembers.set(discordId, { discordId, displayName, avatarUrl: null, roles, joinedAt: new Date('2025-01-01') });
}

describe('Mode dégradé : membres Discord jamais connectés', () => {
  beforeEach(resetDb);

  async function admin() {
    const u = await createUser('admin');
    return loginAs(u.discordId);
  }

  it('la recherche propose les membres Discord non inscrits seulement avec discord=1', async () => {
    guildOnly('g-1', 'Renard');
    guildOnly('g-2', 'Renardeau curieux', []); // sans rôle de membre : jamais proposé
    const client = await admin();
    expect((await client.get('/api/admin/members/search?q=ren')).body).toEqual([]);
    const res = await client.get('/api/admin/members/search?q=ren&discord=1');
    expect(res.body).toEqual([expect.objectContaining({ id: 'discord:g-1', displayName: 'Renard', unregistered: true, medalIds: [] })]);
    // Aucune fiche tant qu'aucune action n'est faite (minimisation).
    expect(await prisma.user.count({ where: { discordId: 'g-1' } })).toBe(0);
  });

  it('attribuer une médaille crée une fiche non réclamée, masquée au public', async () => {
    guildOnly('g-1', 'Renard');
    const medal = await createMedal();
    const client = await admin();
    const res = await client.post('/api/admin/awards', {
      userId: 'discord:g-1',
      medalId: medal.id,
      reason: 'Bravoure au combat',
      idempotencyKey: 'k-unregistered-1',
    });
    expect(res.status).toBe(201);
    const user = await prisma.user.findUniqueOrThrow({ where: { discordId: 'g-1' } });
    expect(user).toMatchObject({ unclaimed: true, publicProfileEnabled: false, status: 'member', consentAcceptedAt: null, lastLoginAt: null });
    expect(await prisma.medalAward.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'user.unclaimed_created', targetId: user.id } })).toBe(1);
    expect(await prisma.notification.count({ where: { type: 'new_member' } })).toBe(0);

    // Invisible des visiteurs, visible des membres connectés.
    expect((await (await loginAs()).get(`/api/members/${user.id}`)).status).toBe(404);
    expect((await client.get(`/api/members/${user.id}`)).status).toBe(200);

    // Il est désormais un membre du site : la recherche le renvoie une seule fois, avec son vrai identifiant.
    const search = await client.get('/api/admin/members/search?q=renard&discord=1');
    expect(search.body.map((m: { id: string }) => m.id)).toEqual([user.id]);
  });

  it('refuse une personne absente du serveur ou sans rôle de membre', async () => {
    guildOnly('g-3', 'Visiteur', []);
    const medal = await createMedal();
    const client = await admin();
    const body = { medalId: medal.id, reason: 'Bravoure au combat' };
    expect((await client.post('/api/admin/awards', { ...body, userId: 'discord:inconnu', idempotencyKey: 'key-test-a' })).status).toBe(404);
    const res = await client.post('/api/admin/awards', { ...body, userId: 'discord:g-3', idempotencyKey: 'key-test-b' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NOT_A_MEMBER');
    expect(await prisma.user.count({ where: { discordId: { in: ['inconnu', 'g-3'] } } })).toBe(0);
  });

  it('promouvoir un membre non inscrit change son rôle sur Discord et crée la promotion à annoncer', async () => {
    const [pvt, pfc] = await Promise.all([
      prisma.rank.create({ data: { name: 'Private', abbreviation: 'Pvt.', order: 10, discordRoleId: 'role-pvt' } }),
      prisma.rank.create({ data: { name: 'Private First Class', abbreviation: 'Pfc.', order: 20, discordRoleId: 'role-pfc' } }),
    ]);
    guildOnly('g-1', 'Renard', ['role-member', 'role-pvt']);
    const client = await admin();
    const res = await client.post('/api/admin/members/discord:g-1/rank', { rankId: pfc.id });
    expect(res.status).toBe(200);
    expect(res.body.direction).toBe('promotion');
    const user = await prisma.user.findUniqueOrThrow({ where: { discordId: 'g-1' } });
    expect(user.rankId).toBe(pfc.id);
    expect(user.discordRoleIds).toContain('role-pfc');
    expect(user.discordRoleIds).not.toContain('role-pvt');
    const promos = await prisma.rankPromotion.findMany({ where: { userId: user.id } });
    expect(promos.map((p) => [p.fromRankId, p.toRankId])).toEqual([[pvt.id, pfc.id]]);
  });

  it('la Police militaire peut ouvrir le dossier d’un membre non inscrit', async () => {
    await prisma.responsibility.create({ data: { name: 'Police militaire', description: '', kind: 'pole', discordRoleId: 'role-mp' } });
    const mp = await createUser('member');
    await prisma.user.update({ where: { id: mp.id }, data: { discordRoleIds: ['role-member', 'role-mp'] } });
    const client = await loginAs(mp.discordId);
    guildOnly('g-1', 'Renard');

    const search = await client.get(`${MP_API}/discord-members/search?q=ren`);
    expect(search.body).toEqual([expect.objectContaining({ discordId: 'g-1', displayName: 'Renard' })]);
    const created = await client.post(`${MP_API}/discord-members/g-1`);
    expect(created.status).toBe(201);
    // Deuxième appel : même fiche, pas de doublon.
    expect((await client.post(`${MP_API}/discord-members/g-1`)).body.id).toBe(created.body.id);

    const entry = await client.post(`${MP_API}/dossiers/${created.body.id}/entries`, {
      kind: 'warning',
      title: 'Comportement en vocal',
      occurredAt: '2026-11-01',
    });
    expect(entry.status).toBe(201);
    const dossier = await client.get(`${MP_API}/dossiers/${created.body.id}`);
    expect(dossier.body.member.unregistered).toBe(true);
    expect(dossier.body.entries).toHaveLength(1);
  });

  it('la première connexion rattache la fiche, sans consentement présumé', async () => {
    guildOnly('g-1', 'Renard');
    const medal = await createMedal();
    const client = await admin();
    await client.post('/api/admin/awards', { userId: 'discord:g-1', medalId: medal.id, reason: 'Bravoure au combat', idempotencyKey: 'key-test-c' });
    const before = await prisma.user.findUniqueOrThrow({ where: { discordId: 'g-1' } });

    const me = await loginAs('g-1');
    const res = await me.get('/api/auth/me');
    expect(res.body.consentRequired).toBe(true);
    const after = await prisma.user.findUniqueOrThrow({ where: { discordId: 'g-1' } });
    expect(after.id).toBe(before.id);
    expect(after).toMatchObject({ unclaimed: false, publicProfileEnabled: true, consentAcceptedAt: null });
    expect(after.lastLoginAt).not.toBeNull();
    expect(await prisma.medalAward.count({ where: { userId: after.id } })).toBe(1);
  });

  it('une fiche d’archive (dossier conservé) est réactivée, pas dupliquée', async () => {
    const old = await createUser('member');
    await prisma.militaryRecordEntry.create({ data: { userId: old.id, kind: 'note', title: 'Ancienne note', occurredAt: new Date() } });
    await deleteUserData(old.id, 'user_request');
    const archive = await prisma.user.findUniqueOrThrow({ where: { discordId: old.discordId } });
    expect(archive.deletedAt).not.toBeNull();

    guildOnly(old.discordId, 'Revenant');
    const medal = await createMedal();
    const client = await admin();
    const res = await client.post('/api/admin/awards', {
      userId: `discord:${old.discordId}`,
      medalId: medal.id,
      reason: 'Bon retour parmi nous',
      idempotencyKey: 'key-test-d',
    });
    expect(res.status).toBe(201);
    const revived = await prisma.user.findUniqueOrThrow({ where: { discordId: old.discordId } });
    expect(revived).toMatchObject({ id: archive.id, deletedAt: null, unclaimed: true, publicProfileEnabled: false });
    expect(await prisma.militaryRecordEntry.count({ where: { userId: archive.id } })).toBe(1);
  });

  it('rétention : une fiche non réclamée qui quitte le serveur est purgée comme les autres', async () => {
    guildOnly('g-1', 'Renard');
    const medal = await createMedal();
    const client = await admin();
    await client.post('/api/admin/awards', { userId: 'discord:g-1', medalId: medal.id, reason: 'Bravoure au combat', idempotencyKey: 'key-test-e' });
    const user = await prisma.user.findUniqueOrThrow({ where: { discordId: 'g-1' } });

    // Encore membre : conservée malgré l'absence de connexion.
    await runRetention();
    expect(await prisma.user.count({ where: { id: user.id } })).toBe(1);

    // Rôle de membre perdu sans départ daté, depuis longtemps : purgée.
    await prisma.user.update({ where: { id: user.id }, data: { status: 'none', createdAt: new Date('2020-01-01') } });
    await runRetention();
    expect(await prisma.user.count({ where: { id: user.id } })).toBe(0);
  });
});
