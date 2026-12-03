import { beforeEach, describe, expect, it } from 'vitest';
import { createUser, loginAs, resetDb } from './helpers.js';
import { prisma } from '../src/db.js';
import { canManagePole, managementAccess } from '../src/lib/management.js';

describe('Accès aux pages de gestion des pôles', () => {
  beforeEach(resetDb);

  const grant = (userId: string, responsibilityId: string) =>
    prisma.userResponsibility.create({ data: { userId, responsibilityId } });

  /**
   * Responsabilité liée à un rôle Discord, et ce rôle donné au membre : contrairement à `grant`,
   * l'accès survit à la resynchronisation des rôles faite à la connexion (loginAs).
   */
  let roles = 0;
  async function withRole(userId: string, responsibilityId: string) {
    const roleId = `role-resp-${++roles}`;
    await prisma.responsibility.update({ where: { id: responsibilityId }, data: { discordRoleId: roleId } });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { discordRoleIds: true } });
    await prisma.user.update({ where: { id: userId }, data: { discordRoleIds: [...u.discordRoleIds, roleId] } });
  }

  it('un membre ne voit que son pôle', async () => {
    const recr = await prisma.responsibility.create({ data: { name: 'Recruteur', description: '', kind: 'pole' } });
    await prisma.responsibility.create({ data: { name: 'Police militaire', description: '', kind: 'pole' } });
    const u = await createUser('member');
    await grant(u.id, recr.id);
    const access = await managementAccess(u.id);
    expect(access).toEqual({ etatMajor: false, poles: ['recrutement'] });
    expect(canManagePole(access, 'recrutement')).toBe(true);
    expect(canManagePole(access, 'police-militaire')).toBe(false);
  });

  it('le chef d’un pôle y a accès sans le rôle du pôle', async () => {
    const u = await createUser('member');
    await prisma.responsibility.create({ data: { name: 'Komité des médailles', description: '', kind: 'pole', leaderId: u.id } });
    expect((await managementAccess(u.id)).poles).toEqual(['komite-des-medailles']);
  });

  it('l’état-major a accès à tout (responsabilité EM, compagnie état-major ou grade staff)', async () => {
    const em = await prisma.responsibility.create({ data: { name: 'EM - État-major', description: '', kind: 'hierarchy' } });
    const viaResp = await createUser('member');
    await grant(viaResp.id, em.id);

    await prisma.company.create({ data: { slug: 'em', name: 'État-major', headquarters: true, discordRoleId: 'role-hq' } });
    const viaCompany = await createUser('member');
    await prisma.user.update({ where: { id: viaCompany.id }, data: { discordRoleIds: ['role-member', 'role-hq'] } });

    const col = await prisma.rank.create({ data: { name: 'Colonel', abbreviation: 'Col.', branch: 'staff', order: 200 } });
    const viaRank = await createUser('member');
    await prisma.user.update({ where: { id: viaRank.id }, data: { rankId: col.id } });

    for (const u of [viaResp, viaCompany, viaRank]) {
      const access = await managementAccess(u.id);
      expect(access.etatMajor).toBe(true);
      expect(canManagePole(access, 'orga-event')).toBe(true);
    }
  });

  it('un admin sans pôle ni état-major n’a pas accès, un non-membre non plus', async () => {
    const admin = await createUser('admin');
    expect(await managementAccess(admin.id)).toEqual({ etatMajor: false, poles: [] });
    const recr = await prisma.responsibility.create({ data: { name: 'Recruteur', description: '', kind: 'pole' } });
    const outsider = await createUser('none');
    await grant(outsider.id, recr.id);
    expect(await managementAccess(outsider.id)).toEqual({ etatMajor: false, poles: [] });
  });

  it('/auth/me expose les accès', async () => {
    const recr = await prisma.responsibility.create({ data: { name: 'Staff Toccoa', description: '', kind: 'pole' } });
    const u = await createUser('member');
    await withRole(u.id, recr.id);
    const client = await loginAs(u.discordId);
    const me = await client.get('/api/auth/me');
    expect(me.body.management).toEqual({ etatMajor: false, poles: ['toccoa'] });
  });

  it('API du Komité : membres du Komité et état-major, pas les autres pôles', async () => {
    const komite = await prisma.responsibility.create({ data: { name: 'Komité des médailles', description: '', kind: 'pole' } });
    const recr = await prisma.responsibility.create({ data: { name: 'Recruteur', description: '', kind: 'pole' } });
    const em = await prisma.responsibility.create({ data: { name: 'EM - État-major', description: '', kind: 'hierarchy' } });
    const [kMember, rMember, emMember] = await Promise.all([createUser('member'), createUser('member'), createUser('member')]);
    await withRole(kMember.id, komite.id);
    await withRole(rMember.id, recr.id);
    await withRole(emMember.id, em.id);

    const status = async (discordId: string, url: string) => (await (await loginAs(discordId)).get(url)).status;
    for (const url of ['/api/gestion/komite-des-medailles/medals', '/api/gestion/komite-des-medailles/ranks']) {
      expect(await status(kMember.discordId, url)).toBe(200);
      expect(await status(emMember.discordId, url)).toBe(200);
      expect(await status(rMember.discordId, url)).toBe(403);
    }
    // Le reste de l'administration reste réservé aux admins.
    expect(await status(kMember.discordId, '/api/admin/medals')).toBe(403);
    expect((await (await loginAs()).get('/api/gestion/komite-des-medailles/medals')).status).toBe(401);
  });
});
