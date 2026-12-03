import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMedal, createUser, loginAs, mockDiscord, resetDb } from './helpers.js';
import { prisma } from '../src/db.js';
import { deleteUserData, exportUserData } from '../src/lib/gdpr.js';
import { runRetention } from '../src/jobs/index.js';

const API = '/api/gestion/police-militaire';

describe('Police militaire', () => {
  beforeEach(resetDb);

  /**
   * Membre du pôle Police militaire, connecté. L'accès passe par le rôle Discord du pôle :
   * la synchronisation à la connexion recalcule les responsabilités depuis les rôles.
   */
  async function mpMember() {
    await prisma.responsibility.upsert({
      where: { name: 'Police militaire' },
      update: {},
      create: { name: 'Police militaire', description: '', kind: 'pole', discordRoleId: 'role-mp' },
    });
    const u = await createUser('member');
    await prisma.user.update({ where: { id: u.id }, data: { discordRoleIds: ['role-member', 'role-mp'] } });
    return { user: u, client: await loginAs(u.discordId) };
  }

  it('réservé aux membres du pôle et à l’état-major', async () => {
    const { client } = await mpMember();
    expect((await client.get(`${API}/dossiers`)).status).toBe(200);

    await prisma.responsibility.create({ data: { name: 'EM - État-major', description: '', kind: 'hierarchy', discordRoleId: 'role-em' } });
    const emMember = await createUser('member');
    await prisma.user.update({ where: { id: emMember.id }, data: { discordRoleIds: ['role-member', 'role-em'] } });
    expect((await (await loginAs(emMember.discordId)).get(`${API}/documents`)).status).toBe(200);

    const other = await createUser('admin');
    expect((await (await loginAs(other.discordId)).get(`${API}/dossiers`)).status).toBe(403);
    expect((await (await loginAs()).get(`${API}/dossiers`)).status).toBe(401);
  });

  it('documents : ajout, modification, ordre et suppression', async () => {
    const { client } = await mpMember();
    const a = await client.post(`${API}/documents`, { category: 'Procédures', title: 'Code de conduite', url: 'https://docs.example.com/a' });
    expect(a.status).toBe(201);
    const b = await client.post(`${API}/documents`, { category: 'Modèles', title: 'Rapport type', description: 'À copier', url: 'https://docs.example.com/b' });
    expect(b.body.position).toBe(1);
    expect((await client.post(`${API}/documents`, { category: 'X', title: 'Y', url: 'javascript:alert(1)' })).status).toBe(400);

    expect((await client.patch(`${API}/documents/${a.body.id}`, { title: 'Code de conduite v2' })).body.title).toBe('Code de conduite v2');
    expect((await client.put(`${API}/documents/order`, { ids: [b.body.id] })).status).toBe(400);
    expect((await client.put(`${API}/documents/order`, { ids: [b.body.id, a.body.id] })).status).toBe(204);
    expect((await client.get(`${API}/documents`)).body.map((d: { id: string }) => d.id)).toEqual([b.body.id, a.body.id]);

    expect((await client.delete(`${API}/documents/${a.body.id}`)).status).toBe(204);
    expect((await client.get(`${API}/documents`)).body).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { action: { startsWith: 'pole_document.' } } })).toBe(4);
  });

  it('dossier : entrées, compteurs, médailles et rôles Discord', async () => {
    const { user: mp, client } = await mpMember();
    const soldier = await createUser('member');
    const medal = await createMedal();
    await prisma.medalAward.create({
      data: { userId: soldier.id, medalId: medal.id, reason: 'Bravoure', announcedAt: new Date(), awardedById: mp.id },
    });

    const created = await client.post(`${API}/dossiers/${soldier.id}/entries`, {
      kind: 'warning',
      status: 'closed',
      title: 'Retard répété aux opérations',
      body: 'Troisième retard ce mois-ci.',
      occurredAt: '2026-11-10T20:00:00.000Z',
    });
    expect(created.status).toBe(201);
    expect(created.body.author).toEqual({ id: mp.id, displayName: mp.displayName });
    await client.post(`${API}/dossiers/${soldier.id}/entries`, { kind: 'note', status: 'closed', title: 'Excellent briefing', occurredAt: '2026-11-12' });
    expect((await client.post(`${API}/dossiers/${soldier.id}/entries`, { kind: 'blame', title: 'Inconnu', occurredAt: '2026-11-12' })).status).toBe(400);

    const list = await client.get(`${API}/dossiers`);
    const row = list.body.find((d: { id: string }) => d.id === soldier.id);
    expect(row.counts).toEqual({ note: 1, warning: 1, sanction: 0 });
    expect(row.total).toBe(2);
    expect(row.open).toBe(0);

    const detail = await client.get(`${API}/dossiers/${soldier.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.entries.map((e: { kind: string }) => e.kind)).toEqual(['note', 'warning']);
    expect(detail.body.member.awards).toHaveLength(1);
    expect(detail.body.member.awards[0].awardedBy.id).toBe(mp.id);
    expect(detail.body.discord).toMatchObject({ live: true, onServer: true, nickname: soldier.displayName });
    expect(detail.body.discord.roles.map((r: { id: string }) => r.id)).toEqual(['role-member']);
    expect(detail.body.member.responsibilities).toEqual([]);
    expect(await prisma.auditLog.count({ where: { action: 'military_record.viewed', targetId: soldier.id } })).toBe(1);

    const patched = await client.patch(`${API}/entries/${created.body.id}`, { kind: 'sanction' });
    expect(patched.body.kind).toBe('sanction');
    expect((await client.delete(`${API}/entries/${created.body.id}`)).status).toBe(204);
    expect(await prisma.militaryRecordEntry.count({ where: { userId: soldier.id } })).toBe(1);
  });

  it('Discord indisponible : repli sur la copie locale des rôles', async () => {
    const { client } = await mpMember();
    const soldier = await createUser('member');
    mockDiscord().failNext = 2;
    const detail = await client.get(`${API}/dossiers/${soldier.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.discord).toMatchObject({ live: false, onServer: null });
    expect(detail.body.discord.roles).toEqual([{ id: 'role-member', name: null, color: 0 }]);
  });

  it('personne ne modifie son propre dossier', async () => {
    const { user: mp, client } = await mpMember();
    const own = await client.post(`${API}/dossiers/${mp.id}/entries`, { kind: 'note', title: 'Auto-note', occurredAt: '2026-11-12' });
    expect(own.status).toBe(403);

    const entry = await prisma.militaryRecordEntry.create({
      data: { userId: mp.id, kind: 'sanction', title: 'Sanction', occurredAt: new Date() },
    });
    expect((await client.delete(`${API}/entries/${entry.id}`)).status).toBe(403);
    expect((await client.patch(`${API}/entries/${entry.id}`, { title: 'Effacée' })).status).toBe(403);
  });

  it('un ancien membre garde son dossier s’il contient des entrées ; l’export RGPD l’inclut', async () => {
    const { client } = await mpMember();
    const former = await createUser('none');
    const empty = await createUser('none');
    await prisma.militaryRecordEntry.create({
      data: { userId: former.id, kind: 'note', title: 'Départ volontaire', occurredAt: new Date() },
    });
    const ids = (await client.get(`${API}/dossiers`)).body.map((d: { id: string; active: boolean }) => d.id);
    expect(ids).toContain(former.id);
    expect(ids).not.toContain(empty.id);
    expect((await client.get(`${API}/dossiers/${empty.id}`)).status).toBe(404);

    const exported = await exportUserData(former.id);
    expect(exported.militaryRecord.closedCases).toEqual([expect.objectContaining({ kind: 'note', title: 'Départ volontaire' })]);
  });

  // --- Affaires : fil de messages et captures --------------------------------------------------------

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  type Client = Awaited<ReturnType<typeof loginAs>>;
  type Message = { id: string; body: string | null; source: string; authorName: string | null; attachments: { url: string; name: string }[] };

  const openCase = async (client: Client, soldierId: string) => {
    const res = await client.post(`${API}/dossiers/${soldierId}/entries`, { kind: 'warning', title: 'Tir allié en opération', occurredAt: '2026-11-12' });
    expect(res.status).toBe(201);
    return res.body as { id: string; status: string; messages: Message[] };
  };
  const postMessage = (client: Client, entryId: string, body: string, files: string[] = []) => {
    let req = client.agent.post(`${API}/entries/${entryId}/messages`).set('X-XSRF-TOKEN', client.xsrf).field('body', body);
    for (const f of files) req = req.attach('files', png, f);
    return req;
  };
  const storagePath = (url: string) => resolve('./storage-test', url.replace('/api/files/', ''));

  it('affaire : ouverte par défaut, fil de messages avec captures, clôture comptée au bilan', async () => {
    const { user: mp, client } = await mpMember();
    const soldier = await createUser('member');
    const entry = await openCase(client, soldier.id);
    expect(entry.status).toBe('open');
    expect(entry.messages).toEqual([]);

    const first = await postMessage(client, entry.id, 'Signalement de CT-5555, voir captures.', ['capture 1.png', 'capture-2.png']);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ body: 'Signalement de CT-5555, voir captures.', source: 'site', authorName: mp.displayName });
    expect(first.body.attachments.map((a: { name: string }) => a.name)).toEqual(['capture 1', 'capture-2']);
    expect(first.body.attachments[0].url).toMatch(/^\/api\/files\/mp\/[A-Za-z0-9_-]+\.webp$/);
    expect((await postMessage(client, entry.id, '', ['seule.png'])).status).toBe(201);
    expect((await postMessage(client, entry.id, '   ')).status).toBe(400);

    let row = (await client.get(`${API}/dossiers`)).body.find((d: { id: string }) => d.id === soldier.id);
    expect(row).toMatchObject({ open: 1, total: 1, counts: { note: 0, warning: 0, sanction: 0 } });

    const closed = await client.patch(`${API}/entries/${entry.id}`, { status: 'closed', kind: 'sanction' });
    expect(closed.body.status).toBe('closed');
    expect(closed.body.messages).toHaveLength(2);
    expect(await prisma.auditLog.count({ where: { action: 'military_record.closed' } })).toBe(1);
    row = (await client.get(`${API}/dossiers`)).body.find((d: { id: string }) => d.id === soldier.id);
    expect(row).toMatchObject({ open: 0, counts: { sanction: 1 } });

    const detail = await client.get(`${API}/dossiers/${soldier.id}`);
    expect(detail.body.entries[0].messages.map((m: Message) => m.body)).toEqual(['Signalement de CT-5555, voir captures.', null]);

    // Suppression de l'affaire : les fichiers des captures disparaissent aussi.
    const file = storagePath(first.body.attachments[0].url);
    expect(existsSync(file)).toBe(true);
    expect((await client.delete(`${API}/entries/${entry.id}`)).status).toBe(204);
    expect(existsSync(file)).toBe(false);
    expect(await prisma.militaryRecordAttachment.count()).toBe(0);
  });

  it('export RGPD : résumé du dossier seulement, jamais l’exposé ni le fil de la PM', async () => {
    const { client } = await mpMember();
    const soldier = await createUser('member');
    const pending = await openCase(client, soldier.id);
    await postMessage(client, pending.id, 'Témoin : CT-7777 a tout vu.');
    const done = await client.post(`${API}/dossiers/${soldier.id}/entries`, {
      kind: 'sanction',
      title: 'Insubordination',
      body: 'Exposé confidentiel de la PM.',
      url: 'https://example.com/rapport',
      occurredAt: '2026-11-10',
    });
    expect(done.status).toBe(201);
    await postMessage(client, done.body.id, 'Délibération interne.');
    await client.patch(`${API}/entries/${done.body.id}`, { status: 'closed' });

    const exported = await exportUserData(soldier.id);
    expect(exported.militaryRecord).toMatchObject({
      openCases: 1,
      closedCases: [{ kind: 'sanction', title: 'Insubordination', occurredAt: new Date('2026-11-10') }],
    });
    expect(exported.militaryRecord.notice).toContain('@');
    const raw = JSON.stringify(exported);
    for (const secret of ['Tir allié', 'CT-7777', 'Exposé confidentiel', 'example.com/rapport', 'Délibération']) {
      expect(raw).not.toContain(secret);
    }
  });

  it('captures : servies à la PM et à l’état-major uniquement, sans cache', async () => {
    const { client } = await mpMember();
    const soldier = await createUser('member');
    const entry = await openCase(client, soldier.id);
    const url = (await postMessage(client, entry.id, 'Preuve', ['preuve.png'])).body.attachments[0].url as string;

    const ok = await client.get(url);
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toBe('image/webp');
    expect(ok.headers['cache-control']).toBe('private, no-store');

    expect((await (await loginAs(soldier.discordId)).get(url)).status).toBe(404);
    expect((await (await loginAs((await createUser('admin')).discordId)).get(url)).status).toBe(404);
    expect((await (await loginAs()).get(url)).status).toBe(404);
  });

  it('messages : seul l’auteur modifie ou supprime le sien ; jamais dans son propre dossier', async () => {
    const { client } = await mpMember();
    const { user: mp2, client: client2 } = await mpMember();
    const soldier = await createUser('member');
    const entry = await openCase(client, soldier.id);
    const msg = (await postMessage(client, entry.id, 'Première version')).body as Message;

    expect((await client.patch(`${API}/messages/${msg.id}`, { body: 'Version corrigée' })).body.body).toBe('Version corrigée');
    expect((await client2.patch(`${API}/messages/${msg.id}`, { body: 'Réécrit' })).status).toBe(403);
    expect((await client2.delete(`${API}/messages/${msg.id}`)).status).toBe(403);
    expect((await client.delete(`${API}/messages/${msg.id}`)).status).toBe(204);

    // Affaire ouverte sur le dossier de mp2 : il ne peut ni y écrire ni importer.
    const own = await openCase(client, mp2.id);
    expect((await postMessage(client2, own.id, 'Ma défense')).status).toBe(403);
    expect((await client2.post(`${API}/entries/${own.id}/import-discord`, { url: 'https://discord.com/channels/123456/222222/333333' })).status).toBe(403);
  });

  it('import Discord : fil complet, pièces jointes rapatriées, ré-import sans doublon', async () => {
    const { client } = await mpMember();
    const soldier = await createUser('member');
    const witness = await createUser('member');
    const entry = await openCase(client, soldier.id);
    const at = (min: number) => new Date(Date.UTC(2026, 10, 12, 21, min));
    const cdn = (name: string) => `https://cdn.discordapp.com/attachments/111/222/${name}`;
    const channelId = '900000000000000001';
    const msg = (id: string, content: string, min: number, authorId = '424242', authorName = 'Invité') => ({
      id,
      channelId,
      authorId,
      authorName,
      content,
      postedAt: at(min),
      attachments: [] as { url: string; name: string; contentType: string | null; size: number }[],
    });
    mockDiscord().attachmentFiles.set(cdn('replay.png'), png);
    mockDiscord().channelMessages.set(channelId, [
      {
        ...msg('910000000000000001', 'Il m’a tiré dessus deux fois.', 4, witness.discordId, 'pseudo-discord'),
        attachments: [
          { url: cdn('replay.png'), name: 'replay.png', contentType: 'image/png', size: png.length },
          { url: cdn('log.txt'), name: 'log.txt', contentType: 'text/plain', size: 20 },
        ],
      },
      msg('910000000000000002', 'Je confirme.', 9),
      msg('910000000000000003', '', 10),
    ]);
    const thread = `https://discord.com/channels/123456/${channelId}`;

    const res = await client.post(`${API}/entries/${entry.id}/import-discord`, { url: thread });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ imported: 2, alreadyImported: 0, skippedEmpty: 1, skippedAttachments: 1 });
    const [first, second] = res.body.messages as Message[];
    expect(first).toMatchObject({ source: 'discord', authorName: witness.displayName });
    expect(first!.body).toBe('Il m’a tiré dessus deux fois.\n[Pièce jointe non importée : log.txt]');
    expect(first!.attachments).toEqual([expect.objectContaining({ name: 'replay' })]);
    expect(second).toMatchObject({ authorName: 'Invité', body: 'Je confirme.', attachments: [] });
    const stored = await prisma.militaryRecordMessage.findFirstOrThrow({ where: { discordMessageId: '910000000000000001' } });
    expect(stored.postedAt.toISOString()).toBe(at(4).toISOString());
    expect(stored.authorId).toBe(witness.id);

    // Nouveau message dans le fil : seul celui-ci est ajouté.
    mockDiscord().channelMessages.get(channelId)!.push(msg('910000000000000004', 'Ajout.', 30));
    const again = await client.post(`${API}/entries/${entry.id}/import-discord`, { url: `${thread}/` });
    expect(again.body).toMatchObject({ imported: 1, alreadyImported: 2 });

    // Lien d'un seul message déjà importé : rien de nouveau.
    const single = await client.post(`${API}/entries/${entry.id}/import-discord`, { url: `${thread}/910000000000000002` });
    expect(single.status).toBe(200);
    expect(single.body).toMatchObject({ imported: 0, alreadyImported: 1 });

    // Un message importé ne se réécrit pas, mais tout membre du pôle peut l'écarter.
    expect((await client.patch(`${API}/messages/${second!.id}`, { body: 'Modifié' })).status).toBe(403);
    expect((await client.delete(`${API}/messages/${second!.id}`)).status).toBe(204);
    expect(await prisma.auditLog.count({ where: { action: 'military_record.discord_imported' } })).toBe(3);
  });

  it('import Discord : liens invalides, salon inconnu et panne Discord', async () => {
    const { client } = await mpMember();
    const soldier = await createUser('member');
    const entry = await openCase(client, soldier.id);
    const importLink = (url: string) => client.post(`${API}/entries/${entry.id}/import-discord`, { url });

    expect((await importLink('https://example.com/channels/123456/222222')).status).toBe(400);
    expect((await importLink('https://discord.com/channels/@me/123456789')).status).toBe(400);
    const unknown = await importLink('https://discord.com/channels/123456/999999999');
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.message).toMatch(/inaccessible au bot/);

    mockDiscord().channelMessages.set('900000000000000001', []);
    mockDiscord().failNext = 1;
    expect((await importLink('https://discord.com/channels/123456/900000000000000001')).status).toBe(502);
  });

  it('effacement RGPD : le dossier survit à la suppression du compte et revient à la reconnexion', async () => {
    const { client } = await mpMember();
    const { user: author, client: authorClient } = await mpMember();
    const soldier = await createUser('member');
    const entry = await openCase(client, soldier.id);
    const url = (await postMessage(client, entry.id, 'Preuve', ['preuve.png'])).body.attachments[0].url as string;
    const other = await createUser('member');
    const otherCase = await openCase(client, other.id);
    const written = (await postMessage(authorClient, otherCase.id, 'Témoignage')).body as Message;

    await deleteUserData(soldier.id, 'user_request');
    // Compte supprimé (profil compris), dossier conservé sur une fiche d'archive au même identifiant Discord.
    expect(await prisma.user.findUnique({ where: { id: soldier.id } })).toBeNull();
    expect(await prisma.profile.count({ where: { userId: soldier.id } })).toBe(0);
    const archive = await prisma.user.findUniqueOrThrow({ where: { discordId: soldier.discordId } });
    expect(archive).toMatchObject({ displayName: soldier.displayName, status: 'none', discordRoleIds: [], consentAcceptedAt: null });
    expect(archive.deletedAt).not.toBeNull();
    expect(await prisma.militaryRecordEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({ userId: archive.id });
    expect(existsSync(storagePath(url))).toBe(true);

    // Visible de la PM, marqué « compte supprimé », et toujours complétable.
    const row = (await client.get(`${API}/dossiers`)).body.find((d: { id: string }) => d.id === archive.id);
    expect(row).toMatchObject({ active: false, accountDeleted: true, total: 1 });
    const detail = await client.get(`${API}/dossiers/${archive.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.entries[0].messages[0].body).toBe('Preuve');
    expect((await client.post(`${API}/dossiers/${archive.id}/entries`, { kind: 'note', title: 'Compte supprimé', occurredAt: '2026-11-18' })).status).toBe(201);

    // Ni la purge automatique ni un second effacement ne font disparaître le dossier.
    await runRetention();
    await deleteUserData(archive.id, 'retention');
    const kept = await prisma.user.findUniqueOrThrow({ where: { discordId: soldier.discordId } });
    expect(await prisma.militaryRecordEntry.count({ where: { userId: kept.id } })).toBe(2);

    // Retour sur le site : la fiche d'archive redevient le compte de la personne, avec son dossier.
    await loginAs(soldier.discordId);
    const back = await prisma.user.findUniqueOrThrow({ where: { discordId: soldier.discordId } });
    expect(back).toMatchObject({ id: kept.id, deletedAt: null });

    await deleteUserData(author.id, 'user_request');
    expect(await prisma.militaryRecordMessage.findUniqueOrThrow({ where: { id: written.id } })).toMatchObject({
      authorId: null,
      authorName: null,
      body: 'Témoignage',
    });
  });
});
