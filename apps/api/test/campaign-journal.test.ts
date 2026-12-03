import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { createUser, loginAs, resetDb } from './helpers.js';

describe('Journal des campagnes', () => {
  beforeEach(resetDb);

  const BASE = '/api/gestion/orga-event';
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  type Client = Awaited<ReturnType<typeof loginAs>>;
  type Edition = { id: string; title: string; description: string | null; publishedOn: string; imageUrl: string };

  let poles = 0;
  async function orga() {
    const u = await createUser('member');
    await prisma.responsibility.create({
      data: { name: `Orga event ${++poles}`, description: '', kind: 'pole', leaderId: u.id },
    });
    return loginAs(u.discordId);
  }

  const createCampaign = async (a: Client, name: string) => {
    const res = await a.post(`${BASE}/campaigns`, { name });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  };

  const sendEdition = (
    a: Client,
    path: string,
    fields: Record<string, string>,
    { method = 'post', file = true }: { method?: 'post' | 'patch'; file?: boolean } = {},
  ) => {
    let req = a.agent[method](`${BASE}${path}`).set('X-XSRF-TOKEN', a.xsrf);
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    if (file) req = req.attach('files', png, 'journal.png');
    return req;
  };

  it('ajoute, modifie et supprime des éditions ; publiques et triées par date de parution', async () => {
    const a = await orga();
    const c = await createCampaign(a, 'Campagne de Normandie');

    const first = await sendEdition(a, `/campaigns/${c.id}/journal`, {
      title: 'Édition n°1',
      description: 'Le débarquement',
      publishedOn: '2026-11-05',
    });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ title: 'Édition n°1', publishedOn: '2026-11-05' });
    expect(first.body.imageUrl).toMatch(/^\/api\/files\/journal\/.+\.webp$/);

    const second = await sendEdition(a, `/campaigns/${c.id}/journal`, {
      title: 'Édition n°2',
      publishedOn: '2026-11-11',
    });
    expect(second.status).toBe(201);

    // Image obligatoire à la création, date validée.
    expect((await sendEdition(a, `/campaigns/${c.id}/journal`, { title: 'X', publishedOn: '2026-11-12' }, { file: false })).status).toBe(400);
    expect((await sendEdition(a, `/campaigns/${c.id}/journal`, { title: 'X', publishedOn: '11/11/2026' })).status).toBe(400);

    // Public : détail de la campagne (toutes les éditions) et liste (dernière édition).
    const visitor = await loginAs();
    const detail = await visitor.get(`/api/campaigns/${c.id}`);
    expect((detail.body.journal as Edition[]).map((j) => j.title)).toEqual(['Édition n°2', 'Édition n°1']);
    const list = await visitor.get('/api/campaigns');
    expect(list.body[0]).toMatchObject({
      journalCount: 2,
      latestJournal: { title: 'Édition n°2', publishedOn: '2026-11-11' },
    });
    const file = await visitor.get(first.body.imageUrl as string);
    expect(file.status).toBe(200);

    // Modification sans nouvelle image : l'image est conservée.
    const edited = await sendEdition(
      a,
      `/campaigns/${c.id}/journal/${first.body.id}`,
      { title: 'Édition spéciale', publishedOn: '2026-11-15' },
      { method: 'patch', file: false },
    );
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ title: 'Édition spéciale', description: null, imageUrl: first.body.imageUrl });
    expect((await visitor.get('/api/campaigns')).body[0].latestJournal.title).toBe('Édition spéciale');

    // Nouvelle image : l'ancien fichier disparaît.
    const replaced = await sendEdition(
      a,
      `/campaigns/${c.id}/journal/${first.body.id}`,
      { title: 'Édition spéciale', publishedOn: '2026-11-15' },
      { method: 'patch' },
    );
    expect(replaced.body.imageUrl).not.toBe(first.body.imageUrl);
    expect((await visitor.get(first.body.imageUrl as string)).status).toBe(404);

    // Suppression.
    expect((await a.delete(`${BASE}/campaigns/${c.id}/journal/${second.body.id}`)).status).toBe(204);
    expect((await visitor.get(second.body.imageUrl as string)).status).toBe(404);
    expect((await a.get(`${BASE}/campaigns/${c.id}/journal`)).body).toHaveLength(1);
  });

  it('réservé au pôle Orga event ; une édition reste liée à sa campagne', async () => {
    const a = await orga();
    const c1 = await createCampaign(a, 'Campagne A');
    const c2 = await createCampaign(a, 'Campagne B');
    const ed = await sendEdition(a, `/campaigns/${c1.id}/journal`, { title: 'A', publishedOn: '2026-11-01' });
    expect(ed.status).toBe(201);

    const other = await loginAs((await createUser('member')).discordId);
    expect((await sendEdition(other, `/campaigns/${c1.id}/journal`, { title: 'X', publishedOn: '2026-11-01' })).status).toBe(403);
    // Mauvaise campagne : introuvable.
    expect((await a.delete(`${BASE}/campaigns/${c2.id}/journal/${ed.body.id}`)).status).toBe(404);

    // Supprimer la campagne supprime son journal et ses fichiers.
    expect((await a.delete(`${BASE}/campaigns/${c1.id}`)).status).toBe(204);
    expect(await prisma.campaignJournal.count()).toBe(0);
    expect((await (await loginAs()).get(ed.body.imageUrl as string)).status).toBe(404);
  });
});
