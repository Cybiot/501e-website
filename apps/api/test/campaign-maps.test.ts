import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { createUser, loginAs, resetDb } from './helpers.js';

describe('Cartes des opérations des campagnes', () => {
  beforeEach(resetDb);

  const BASE = '/api/gestion/orga-event';
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  type Client = Awaited<ReturnType<typeof loginAs>>;
  type LibraryImage = { id: string; url: string; name: string; usedBy: number };

  /** Chef du pôle Orga event, connecté. */
  async function orga() {
    const u = await createUser('member');
    await prisma.responsibility.create({
      data: { name: 'Orga event', description: '', kind: 'pole', leaderId: u.id },
    });
    return loginAs(u.discordId);
  }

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
    return res.body as { id: string };
  };

  it('carte publique visible de tous, carte confidentielle réservée aux membres', async () => {
    const a = await orga();
    const [pub, secret] = await uploadImages(a, 'carte-publique.png', 'carte-secrete.png');
    const c = await createCampaign(a, 'Campagne des Ardennes', {
      mapId: pub!.id,
      confidentialMapId: secret!.id,
    });
    const managed = await a.get(`${BASE}/campaigns/${c.id}`);
    expect(managed.body).toMatchObject({
      mapId: pub!.id,
      confidentialMapId: secret!.id,
      confidentialMapUrl: secret!.url,
    });
    const usage = ((await a.get(`${BASE}/images`)).body as LibraryImage[]).find(
      (i) => i.id === secret!.id,
    );
    expect(usage?.usedBy).toBe(1);
    expect((await a.delete(`${BASE}/images/${secret!.id}`)).status).toBe(409);

    // Visiteur : carte publique seulement, la carte confidentielle est signalée mais inaccessible.
    const visitor = await loginAs();
    const seen = await visitor.get(`/api/campaigns/${c.id}`);
    expect(seen.body).toMatchObject({
      mapUrl: pub!.url,
      confidentialMapUrl: null,
      confidentialMapHidden: true,
    });
    expect((await visitor.get(pub!.url)).status).toBe(200);
    expect((await visitor.get(secret!.url)).status).toBe(404);

    // Membre : les deux cartes.
    const member = await loginAs((await createUser('member')).discordId);
    const full = await member.get(`/api/campaigns/${c.id}`);
    expect(full.body).toMatchObject({
      mapUrl: pub!.url,
      confidentialMapUrl: secret!.url,
      confidentialMapHidden: false,
    });
    const file = await member.get(secret!.url);
    expect(file.status).toBe(200);
    expect(file.headers['cache-control']).toBe('private, no-store');

    // Retirée de la campagne : l'image redevient une image ordinaire de la bibliothèque.
    const updated = await a.patch(`${BASE}/campaigns/${c.id}`, {
      name: 'Campagne des Ardennes',
      mapId: pub!.id,
      confidentialMapId: null,
    });
    expect(updated.body.confidentialMapUrl).toBeNull();
    expect((await visitor.get(`/api/campaigns/${c.id}`)).body.confidentialMapHidden).toBe(false);
  });
});
