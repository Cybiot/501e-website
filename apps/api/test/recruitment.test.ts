import { beforeEach, describe, expect, it } from 'vitest';
import { createUser, loginAs, resetDb } from './helpers.js';
import { prisma } from '../src/db.js';
import { deleteUserData, exportUserData } from '../src/lib/gdpr.js';

const API = '/api/gestion/recrutement';

describe('Pôle Recrutement : inscription des recrues', () => {
  beforeEach(resetDb);

  /** Recruteur connecté (rôle Discord du pôle, conservé par la synchronisation à la connexion). */
  async function recruiter() {
    await prisma.responsibility.upsert({
      where: { name: 'Recruteur' },
      update: {},
      create: { name: 'Recruteur', description: '', kind: 'pole', discordRoleId: 'role-recr' },
    });
    const u = await createUser('member');
    await prisma.user.update({ where: { id: u.id }, data: { discordRoleIds: ['role-member', 'role-recr'] } });
    return { user: u, client: await loginAs(u.discordId) };
  }

  const recruit = { rpName: 'Pvt. Hoobler', playHours: 120, discordId: '123456789012345678', age: 22 };

  it('réservé au pôle Recrutement et à l’état-major', async () => {
    const { client } = await recruiter();
    expect((await client.get(`${API}/recrues`)).status).toBe(200);
    const other = await createUser('member');
    expect((await (await loginAs(other.discordId)).get(`${API}/recrues`)).status).toBe(403);
    expect((await (await loginAs()).get(`${API}/recrues`)).status).toBe(401);
  });

  it('inscription, modification et suppression', async () => {
    const { user, client } = await recruiter();
    const created = await client.post(`${API}/recrues`, recruit);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ ...recruit, recruitedBy: { id: user.id }, member: null });

    // Nom d'utilisateur Discord accepté (mis en minuscules), doublon refusé.
    expect((await client.post(`${API}/recrues`, { ...recruit, discordId: 'Joe.Toye' })).body.discordId).toBe('joe.toye');
    expect((await client.post(`${API}/recrues`, recruit)).status).toBe(409);

    for (const bad of [{ age: 12 }, { playHours: -1 }, { discordId: 'pas valide !' }, { rpName: ' ' }, { age: 'vingt' }]) {
      expect((await client.post(`${API}/recrues`, { ...recruit, discordId: '223456789012345678', ...bad })).status).toBe(400);
    }

    const patched = await client.patch(`${API}/recrues/${created.body.id}`, { playHours: 150 });
    expect(patched.body.playHours).toBe(150);
    expect((await client.get(`${API}/recrues`)).body).toHaveLength(2);
    expect((await client.delete(`${API}/recrues/${created.body.id}`)).status).toBe(204);
    expect((await client.get(`${API}/recrues`)).body).toHaveLength(1);
  });

  it('rapprochement avec le compte du site, export et suppression RGPD', async () => {
    const { client } = await recruiter();
    const member = await prisma.user.update({ where: { id: (await createUser('member')).id }, data: { discordId: '987654321098765432' } });
    expect((await client.post(`${API}/recrues`, { ...recruit, discordId: member.discordId })).status).toBe(201);
    expect((await client.get(`${API}/recrues`)).body[0].member).toMatchObject({ id: member.id });

    expect((await exportUserData(member.id)).recruitment).toMatchObject({ rpName: 'Pvt. Hoobler', age: 22 });
    await deleteUserData(member.id, 'user_request');
    expect(await prisma.recruitRegistration.count()).toBe(0);
  });
});
