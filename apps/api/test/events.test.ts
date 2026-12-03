import { crc32, deflateSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { IMAGE_QUOTA } from '../src/routes/events.js';
import { createUser, loginAs, resetDb } from './helpers.js';

describe('Events et campagnes (pôle Orga event)', () => {
  beforeEach(resetDb);

  const BASE = '/api/gestion/orga-event';
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );

  /** Chef du pôle Orga event, connecté (la connexion démo resynchronise les rôles, pas le chef de pôle). */
  let poles = 0;
  async function orga() {
    const u = await createUser('member');
    await prisma.responsibility.create({
      data: { name: `Orga event ${++poles}`, description: '', kind: 'pole', leaderId: u.id },
    });
    return loginAs(u.discordId);
  }
  type Client = Awaited<ReturnType<typeof loginAs>>;
  type LibraryImage = { id: string; url: string; name: string; usedBy: number };

  /** Envoie des images dans la bibliothèque. */
  const uploadImages = async (a: Client, ...names: string[]) => {
    let req = a.agent.post(`${BASE}/images`).set('X-XSRF-TOKEN', a.xsrf);
    for (const n of names) req = req.attach('files', png, n);
    const res = await req;
    expect(res.status).toBe(201);
    return res.body as LibraryImage[];
  };

  const createCampaign = async (a: Client, name: string, extra: object = {}) => {
    const res = await a.post(`${BASE}/campaigns`, { name, ...extra });
    expect(res.status).toBe(201);
    return res.body as { id: string; status: string; mapUrl: string | null };
  };
  const createEvent = async (a: Client, fields: object) => {
    const res = await a.post(`${BASE}/events`, { startsAt: '2026-12-05T20:30:00.000Z', ...fields });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  };

  it('accès à la gestion : pôle Orga event uniquement, lecture publique', async () => {
    const a = await orga();
    expect((await a.get(`${BASE}/events`)).status).toBe(200);
    expect((await a.get(`${BASE}/images`)).status).toBe(200);
    const other = await createUser('member');
    expect((await (await loginAs(other.discordId)).get(`${BASE}/images`)).status).toBe(403);
    const visitor = await loginAs();
    expect((await visitor.get(`${BASE}/events`)).status).toBe(401);
    expect((await visitor.get('/api/events')).status).toBe(200);
    expect((await visitor.get('/api/campaigns')).status).toBe(200);
  });

  it('enregistre chaque image envoyée dans la bibliothèque', async () => {
    const a = await orga();
    const imgs = await uploadImages(a, 'Visuel Overlord.png', 'scores.png');
    expect(imgs.map((i) => i.name)).toEqual(['Visuel Overlord', 'scores']);
    expect(imgs[0]!.url).toMatch(/^\/api\/files\/events\/.+\.webp$/);
    const list = (await a.get(`${BASE}/images`)).body as LibraryImage[];
    expect(list).toHaveLength(2);
    // Images publiques.
    expect((await (await loginAs()).get(imgs[0]!.url)).status).toBe(200);
  });

  /** PNG minuscule dont l'en-tête annonce une image géante (« bombe de décompression »). */
  function pngBomb(width: number, height: number) {
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(body));
      return Buffer.concat([len, body, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr.set([8, 2, 0, 0, 0], 8); // 8 bits, RVB
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(Buffer.alloc(1024))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  }

  it('refuse une image aux dimensions démesurées sans la décoder', async () => {
    const a = await orga();
    const res = await a.agent
      .post(`${BASE}/images`)
      .set('X-XSRF-TOKEN', a.xsrf)
      .attach('files', pngBomb(20_000, 20_000), 'bombe.png');
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/trop grande/);
    expect(await prisma.eventImage.count()).toBe(0);
  });

  it('refuse proprement un envoi mal formé (trop de fichiers, champ inattendu)', async () => {
    const a = await orga();
    let tooMany = a.agent.post(`${BASE}/images`).set('X-XSRF-TOKEN', a.xsrf);
    for (let i = 0; i < 11; i++) tooMany = tooMany.attach('files', png, `img${i}.png`);
    const r1 = await tooMany;
    expect(r1.status).toBe(400);
    expect(r1.body.error.code).toBe('UPLOAD_REJECTED');
    const r2 = await a.agent
      .post(`${BASE}/images`)
      .set('X-XSRF-TOKEN', a.xsrf)
      .attach('image', png, 'x.png');
    expect(r2.status).toBe(400);
    expect(r2.body.error.code).toBe('UPLOAD_REJECTED');
  });

  it('limite le nombre d’images envoyées par heure et par membre', async () => {
    const a = await orga();
    const batch = () => {
      let req = a.agent.post(`${BASE}/images`).set('X-XSRF-TOKEN', a.xsrf);
      for (let i = 0; i < 10; i++) req = req.attach('files', png, `img${i}.png`);
      return req;
    };
    for (let i = 0; i < IMAGE_QUOTA.imagesPerHour / 10; i++)
      expect((await batch()).status).toBe(201);
    const over = await a.agent
      .post(`${BASE}/images`)
      .set('X-XSRF-TOKEN', a.xsrf)
      .attach('files', png, 'de-trop.png');
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe('IMAGE_QUOTA');
    // Un autre membre du pôle n'est pas concerné.
    expect(await uploadImages(await orga(), 'autre.png')).toHaveLength(1);
  });

  it('limite le nombre de requêtes d’envoi par heure, même vides', async () => {
    const a = await orga();
    for (let i = 0; i < IMAGE_QUOTA.requestsPerHour; i++) {
      expect((await a.agent.post(`${BASE}/images`).set('X-XSRF-TOKEN', a.xsrf)).status).toBe(400);
    }
    const res = await a.agent
      .post(`${BASE}/images`)
      .set('X-XSRF-TOKEN', a.xsrf)
      .attach('files', png, 'x.png');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMIT');
  });

  it('journalise l’envoi et la suppression d’images', async () => {
    const a = await orga();
    const [img] = await uploadImages(a, 'carte.png');
    expect((await a.delete(`${BASE}/images/${img!.id}`)).status).toBe(204);
    const logs = await prisma.auditLog.findMany({
      where: { action: { startsWith: 'event_image.' } },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((l) => l.action)).toEqual(['event_image.uploaded', 'event_image.deleted']);
    expect(logs[1]!.metadata).toEqual({ name: 'carte' });
  });

  it('crée un event avec une image de la bibliothèque, participants, vidéos et documents', async () => {
    const a = await orga();
    const [visuel, scores] = await uploadImages(a, 'visuel.png', 'scores.png');
    const p1 = await createUser('member');
    const hidden = await createUser('member', { publicProfile: false });
    const res = await a.post(`${BASE}/events`, {
      name: 'Opération Market Garden',
      startsAt: '2026-12-05T20:30:00.000Z',
      description: 'Partie commune avec la 82e.',
      videos: [
        { title: 'POV de l’admin Rex', url: 'https://youtu.be/abc' },
        { url: 'https://www.twitch.tv/videos/123' },
      ],
      documents: [
        { title: 'Ordre d’opération', url: 'https://docs.example.com/oo', membersOnly: true },
        { title: 'Règlement', url: 'https://docs.example.com/regles', membersOnly: false },
      ],
      participantIds: [p1.id, hidden.id],
      imageId: visuel!.id,
      scoreboardId: scores!.id,
    });
    expect(res.status).toBe(201);
    expect(res.body.imageUrl).toBe(visuel!.url);
    expect(res.body.imageId).toBe(visuel!.id);
    expect(res.body.scoreboardId).toBe(scores!.id);
    expect(res.body.participants).toHaveLength(2);
    expect(res.body.videos).toMatchObject([
      { title: 'POV de l’admin Rex', url: 'https://youtu.be/abc' },
      { title: null, url: 'https://www.twitch.tv/videos/123' },
    ]);
    expect(res.body.documents.map((d: { title: string }) => d.title)).toEqual([
      'Ordre d’opération',
      'Règlement',
    ]);

    // La même image peut servir à plusieurs events et campagnes.
    await createEvent(a, { name: 'Autre event', imageId: visuel!.id });
    await createCampaign(a, 'Campagne', { mapId: visuel!.id });
    const usage = ((await a.get(`${BASE}/images`)).body as LibraryImage[]).find(
      (i) => i.id === visuel!.id,
    );
    expect(usage?.usedBy).toBe(3);

    // Public : document réservé masqué, vidéos visibles, participant au profil privé masqué.
    const visitor = await loginAs();
    const pub = await visitor.get(`/api/events/${res.body.id}`);
    expect(pub.status).toBe(200);
    expect(pub.body.videos).toHaveLength(2);
    expect(pub.body.documents.map((d: { title: string }) => d.title)).toEqual(['Règlement']);
    expect(pub.body.hiddenDocuments).toBe(1);
    expect(pub.body.participants.map((p: { id: string }) => p.id)).toEqual([p1.id]);
    expect(pub.body.scoreboardUrl).toBe(scores!.url);

    // Membre : tout est visible.
    const mem = await (await loginAs(p1.discordId)).get(`/api/events/${res.body.id}`);
    expect(mem.body.documents).toMatchObject([
      { title: 'Ordre d’opération', url: 'https://docs.example.com/oo', membersOnly: true },
      { title: 'Règlement', membersOnly: false },
    ]);
    expect(mem.body.hiddenDocuments).toBe(0);
    expect(mem.body.participants).toHaveLength(2);

    // Modification : la liste envoyée remplace les liens (ordre conservé).
    const updated = await a.patch(`${BASE}/events/${res.body.id}`, {
      name: 'Opération Market Garden',
      startsAt: '2026-12-05T20:30:00.000Z',
      videos: [{ url: 'https://www.twitch.tv/videos/123' }],
      documents: [],
    });
    expect(updated.status).toBe(200);
    expect(updated.body.videos.map((v: { url: string }) => v.url)).toEqual([
      'https://www.twitch.tv/videos/123',
    ]);
    expect(updated.body.documents).toEqual([]);
    const after = await visitor.get(`/api/events/${res.body.id}`);
    expect(after.body.hiddenDocuments).toBe(0);
    expect(await prisma.eventLink.count()).toBe(1);
  });

  it('refuse un lien non http(s), un participant non membre et une image inconnue', async () => {
    const a = await orga();
    const outsider = await createUser('none');
    const post = (body: object) =>
      a.post(`${BASE}/events`, { name: 'Event', startsAt: '2026-12-05', ...body });
    expect((await post({ videos: [{ url: 'javascript:alert(1)' }] })).status).toBe(400);
    expect(
      (await post({ documents: [{ title: 'Doc', url: 'javascript:alert(1)' }] })).status,
    ).toBe(400);
    expect((await post({ documents: [{ title: ' ', url: 'https://docs.example.com' }] })).status).toBe(
      400,
    );
    expect((await post({ participantIds: [outsider.id] })).status).toBe(400);
    expect((await post({ imageId: 'inconnue' })).status).toBe(400);
  });

  it('retirer une image la garde dans la bibliothèque ; suppression seulement si inutilisée', async () => {
    const a = await orga();
    const [img] = await uploadImages(a, 'carte.png');
    const c = await createCampaign(a, 'Campagne test', { mapId: img!.id });
    expect(c.mapUrl).toBe(img!.url);

    expect((await a.delete(`${BASE}/images/${img!.id}`)).status).toBe(409);

    const updated = await a.patch(`${BASE}/campaigns/${c.id}`, {
      name: 'Campagne test',
      mapId: null,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.mapUrl).toBeNull();
    expect((await a.get(img!.url)).status).toBe(200);

    expect((await a.delete(`${BASE}/images/${img!.id}`)).status).toBe(204);
    expect((await a.get(img!.url)).status).toBe(404);
  });

  it('enregistre, modifie et retire la conclusion d’un event', async () => {
    const a = await orga();
    const e = await createEvent(a, { name: 'Overlord', outcome: 'minor_victory' });
    expect((await a.get(`/api/events/${e.id}`)).body.outcome).toBe('minor_victory');
    expect((await a.get('/api/events')).body[0].outcome).toBe('minor_victory');

    const base = { name: 'Overlord', startsAt: '2026-12-05T20:30:00.000Z' };
    expect(
      (await a.patch(`${BASE}/events/${e.id}`, { ...base, outcome: 'major_defeat' })).body.outcome,
    ).toBe('major_defeat');
    expect(
      (await a.patch(`${BASE}/events/${e.id}`, { ...base, outcome: null })).body.outcome,
    ).toBeNull();
    expect((await a.patch(`${BASE}/events/${e.id}`, { ...base, outcome: 'victoire' })).status).toBe(
      400,
    );
  });

  it('la base refuse de supprimer une image encore utilisée (accès concurrents)', async () => {
    const a = await orga();
    const [img] = await uploadImages(a, 'visuel.png');
    const e = await createEvent(a, { name: 'Overlord' });
    // Attribution « concurrente » faite directement en base, après la vérification de l'API.
    await prisma.event.update({ where: { id: e.id }, data: { scoreboardId: img!.id } });
    await expect(prisma.eventImage.delete({ where: { id: img!.id } })).rejects.toMatchObject({ code: 'P2003' });
    const res = await a.delete(`${BASE}/images/${img!.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IMAGE_IN_USE');
    expect((await a.get(img!.url)).status).toBe(200);
  });

  it('refuse d’attribuer une image supprimée de la bibliothèque', async () => {
    const a = await orga();
    const [img] = await uploadImages(a, 'visuel.png');
    expect((await a.delete(`${BASE}/images/${img!.id}`)).status).toBe(204);
    const res = await a.post(`${BASE}/campaigns`, { name: 'Campagne', mapId: img!.id });
    expect(res.status).toBe(400);
    expect(await prisma.campaign.count()).toBe(0);
  });

  it('ordonne les events d’une campagne par date, puis par date de création', async () => {
    const a = await orga();
    const c = await createCampaign(a, 'Campagne de Normandie');
    const SAME_DAY = '2026-12-12T20:30:00.000Z';
    // Créés dans le désordre : la date fait foi, pas l'ordre de création.
    const late = await createEvent(a, { name: 'Dernier', startsAt: '2026-12-19T20:30:00.000Z', campaignId: c.id });
    const tieA = await createEvent(a, { name: 'Égalité A', startsAt: SAME_DAY, campaignId: c.id });
    await createEvent(a, { name: 'Égalité B', startsAt: SAME_DAY, campaignId: c.id });
    await createEvent(a, { name: 'Premier', startsAt: '2026-12-05T20:30:00.000Z', campaignId: c.id });
    await createEvent(a, { name: 'Standalone' });

    const names = async () =>
      (
        (await a.get(`/api/campaigns/${c.id}`)).body.events as {
          name: string;
          campaign: { position: number };
        }[]
      ).map((e) => `${e.campaign.position}:${e.name}`);
    // Même date : le premier créé passe devant.
    expect(await names()).toEqual(['1:Premier', '2:Égalité A', '3:Égalité B', '4:Dernier']);

    // Le réordonnancement manuel n'existe plus.
    expect(
      (await a.put(`${BASE}/campaigns/${c.id}/order`, { eventIds: [late.id, tieA.id] })).status,
    ).toBe(404);

    // Changer la date d'un event le déplace dans la campagne.
    const moved = await a.patch(`${BASE}/events/${late.id}`, {
      name: 'Dernier',
      startsAt: '2026-12-01T20:30:00.000Z',
      campaignId: c.id,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.campaign.position).toBe(1);
    expect(await names()).toEqual(['1:Dernier', '2:Premier', '3:Égalité A', '4:Égalité B']);

    // Event sorti de la campagne : les positions restent continues.
    const out = await a.patch(`${BASE}/events/${tieA.id}`, {
      name: 'Égalité A',
      startsAt: SAME_DAY,
      campaignId: null,
    });
    expect(out.status).toBe(200);
    expect(out.body.campaign).toBeNull();
    expect(await names()).toEqual(['1:Dernier', '2:Premier', '3:Égalité B']);

    // Suppression de la campagne : les events restent, en standalone.
    expect((await a.delete(`${BASE}/campaigns/${c.id}`)).status).toBe(204);
    const left = await prisma.event.findMany({ where: { name: { not: 'Standalone' } } });
    expect(left.every((e) => e.campaignId === null && e.campaignPosition === null)).toBe(true);
  });

  it('campagne sans dates : en cours par défaut, puis terminée ; en cours listées d’abord', async () => {
    const a = await orga();
    const done = await createCampaign(a, 'Alpha');
    expect(done.status).toBe('ongoing');
    expect(done).not.toHaveProperty('startsAt');
    const ongoing = await createCampaign(a, 'Bravo');

    const res = await a.patch(`${BASE}/campaigns/${done.id}`, { name: 'Alpha', status: 'finished' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('finished');
    expect((await a.patch(`${BASE}/campaigns/${done.id}`, { name: 'Alpha', status: 'x' })).status).toBe(400);

    const list = (await a.get('/api/campaigns')).body as { id: string; status: string }[];
    expect(list.map((c) => [c.id, c.status])).toEqual([
      [ongoing.id, 'ongoing'],
      [done.id, 'finished'],
    ]);
  });

  it('documents de campagne : réservés aux membres masqués au public', async () => {
    const a = await orga();
    const c = await createCampaign(a, 'Campagne des Ardennes', {
      documents: [
        {
          kind: 'report',
          title: 'CR semaine 1',
          url: 'https://example.com/cr1',
          membersOnly: false,
        },
        {
          kind: 'strategy',
          title: 'Plan d’attaque',
          url: 'https://example.com/plan',
          membersOnly: true,
        },
      ],
    });
    const pub = await (await loginAs()).get(`/api/campaigns/${c.id}`);
    expect(pub.body.reports).toHaveLength(1);
    expect(pub.body.strategies).toHaveLength(0);
    expect(pub.body.hiddenDocuments).toBe(1);

    const member = await createUser('member');
    const mem = await (await loginAs(member.discordId)).get(`/api/campaigns/${c.id}`);
    expect(mem.body.strategies).toEqual([
      expect.objectContaining({ title: 'Plan d’attaque', membersOnly: true }),
    ]);
    expect(mem.body.hiddenDocuments).toBe(0);

    // Nom déjà pris (casse ignorée).
    expect((await a.post(`${BASE}/campaigns`, { name: 'campagne des ardennes' })).status).toBe(409);
  });
});
