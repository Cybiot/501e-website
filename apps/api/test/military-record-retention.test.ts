import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createUser, loginAs, resetDb } from './helpers.js';
import { prisma } from '../src/db.js';
import { deleteUserData } from '../src/lib/gdpr.js';
import { runRetention } from '../src/jobs/index.js';

/**
 * Conservation des dossiers militaires (MILITARY_RECORD_RETENTION_YEARS, 5 ans par défaut) : le dossier
 * d'un compte supprimé survit sur une fiche d'archive, puis est effacé 5 ans après la suppression.
 * Fichier séparé de military-police.test.ts : la limite de 20 connexions par minute y est déjà atteinte.
 */
const API = '/api/gestion/police-militaire';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const storagePath = (url: string) => resolve('./storage-test', url.replace('/api/files/', ''));

/** Date située `years` ans dans le passé, décalée de `days` jours (positif : plus récent). */
const ago = (years: number, days = 0) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  d.setDate(d.getDate() + days);
  return d;
};

describe('Conservation des dossiers militaires', () => {
  beforeEach(resetDb);

  async function mpClient() {
    await prisma.responsibility.create({ data: { name: 'Police militaire', description: '', kind: 'pole', discordRoleId: 'role-mp' } });
    const u = await createUser('member');
    await prisma.user.update({ where: { id: u.id }, data: { discordRoleIds: ['role-member', 'role-mp'] } });
    return loginAs(u.discordId);
  }

  it('efface le dossier d’un compte supprimé 5 ans après la suppression, captures comprises', async () => {
    const client = await mpClient();
    const soldier = await createUser('member');
    const entry = (
      await client.post(`${API}/dossiers/${soldier.id}/entries`, { kind: 'warning', title: 'Tir allié', occurredAt: '2026-11-12' })
    ).body as { id: string };
    const posted = await client.agent
      .post(`${API}/entries/${entry.id}/messages`)
      .set('X-XSRF-TOKEN', client.xsrf)
      .field('body', 'Preuve')
      .attach('files', png, 'preuve.png');
    expect(posted.status).toBe(201);
    const file = storagePath(posted.body.attachments[0].url as string);

    await deleteUserData(soldier.id, 'user_request');
    const archive = await prisma.user.findUniqueOrThrow({ where: { discordId: soldier.discordId } });
    const deletedAt = archive.deletedAt!;

    // Un second effacement ne remet pas le délai à zéro.
    await deleteUserData(archive.id, 'retention');
    const rearchived = await prisma.user.findUniqueOrThrow({ where: { discordId: soldier.discordId } });
    expect(rearchived.deletedAt).toEqual(deletedAt);

    // Juste avant 5 ans : conservé.
    await prisma.user.update({ where: { id: rearchived.id }, data: { deletedAt: ago(5, 1) } });
    expect((await runRetention()).militaryRecordsPurged).toBe(0);
    expect(await prisma.militaryRecordEntry.count({ where: { userId: rearchived.id } })).toBe(1);
    expect(existsSync(file)).toBe(true);

    // Au-delà : fiche d'archive, affaires, messages et captures effacés.
    await prisma.user.update({ where: { id: rearchived.id }, data: { deletedAt: ago(5, -1) } });
    expect((await runRetention()).militaryRecordsPurged).toBe(1);
    expect(await prisma.user.findUnique({ where: { discordId: soldier.discordId } })).toBeNull();
    expect(await prisma.militaryRecordEntry.count({ where: { id: entry.id } })).toBe(0);
    expect(await prisma.militaryRecordMessage.count({ where: { entryId: entry.id } })).toBe(0);
    expect(existsSync(file)).toBe(false);
  });

  it('ne touche jamais au dossier d’un membre présent, même ancien', async () => {
    const client = await mpClient();
    const active = await createUser('member');
    const res = await client.post(`${API}/dossiers/${active.id}/entries`, { kind: 'sanction', title: 'Ancienne affaire', occurredAt: '2015-01-01' });
    expect(res.status).toBe(201);
    await prisma.militaryRecordEntry.update({ where: { id: res.body.id }, data: { createdAt: ago(10) } });

    expect((await runRetention()).militaryRecordsPurged).toBe(0);
    expect(await prisma.militaryRecordEntry.count({ where: { userId: active.id } })).toBe(1);
  });
});
