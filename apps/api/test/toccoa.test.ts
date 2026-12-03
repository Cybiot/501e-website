import { beforeEach, describe, expect, it } from 'vitest';
import { createUser, loginAs, resetDb } from './helpers.js';
import { prisma } from '../src/db.js';
import { exportUserData } from '../src/lib/gdpr.js';

const API = '/api/gestion/toccoa';

describe('Camp Toccoa : cycle de formation et aptitudes', () => {
  beforeEach(resetDb);

  /** Membre du pôle Staff Toccoa (rôle Discord du pôle, conservé par la synchronisation à la connexion). */
  async function staffMember() {
    await prisma.responsibility.upsert({
      where: { name: 'Staff Toccoa' },
      update: {},
      create: { name: 'Staff Toccoa', description: '', kind: 'pole', discordRoleId: 'role-toccoa' },
    });
    const u = await createUser('member');
    await prisma.user.update({ where: { id: u.id }, data: { discordRoleIds: ['role-member', 'role-toccoa'] } });
    return { user: u, client: await loginAs(u.discordId) };
  }

  /** Pvt (grade de la branche Toccoa Bootcamp, attribué par son rôle Discord). */
  async function recruit() {
    const rank = await prisma.rank.upsert({
      where: { name: 'Private' },
      update: {},
      create: { name: 'Private', abbreviation: 'Pvt.', branch: 'toccoa', order: 10, discordRoleId: 'role-pvt' },
    });
    const u = await createUser('member');
    await prisma.user.update({ where: { id: u.id }, data: { rankId: rank.id, discordRoleIds: ['role-member', 'role-pvt'] } });
    return { user: u, client: await loginAs(u.discordId) };
  }

  it('réservé au Staff Toccoa et à l’état-major', async () => {
    const { client } = await staffMember();
    expect((await client.get(`${API}/cycle`)).status).toBe(200);
    const { client: pvt } = await recruit();
    expect((await pvt.get(`${API}/cycle`)).status).toBe(403);
    expect((await pvt.put(`${API}/cycle`, { currentStepId: null })).status).toBe(403);
    expect((await pvt.get(`${API}/documents`)).status).toBe(403);
    expect((await (await loginAs()).get(`${API}/aptitudes`)).status).toBe(401);
  });

  it('cycle : « En commencement » par défaut, puis entraînement en cours', async () => {
    const { client } = await staffMember();
    const kit = (await client.post(`${API}/etapes`, { name: 'MS Kit', recruitText: 'Des ateliers', recruitPoints: ['Medic', ' ', 'MG'] })).body;
    expect(kit.recruitPoints).toEqual(['Medic', 'MG']);
    expect((await client.get(`${API}/cycle`)).body).toMatchObject({ currentStepId: null, steps: [{ name: 'MS Kit' }] });
    expect((await client.put(`${API}/cycle`, { currentStepId: 'inconnu' })).status).toBe(404);
    expect((await client.put(`${API}/cycle`, { currentStepId: kit.id })).body.currentStepId).toBe(kit.id);
    expect((await client.put(`${API}/cycle`, { currentStepId: null })).body.currentStepId).toBeNull();
  });

  it('entraînements : ajout, textes, ordre et suppression', async () => {
    const { client } = await staffMember();
    const a = (await client.post(`${API}/etapes`, { name: 'Entraînement du combattant' })).body;
    const b = (await client.post(`${API}/etapes`, { name: 'Bleusaille', staffText: 'Parachutage obligatoire.' })).body;
    expect((await client.post(`${API}/etapes`, { name: 'Bleusaille' })).status).toBe(409);
    expect((await client.post(`${API}/etapes`, { name: ' ' })).status).toBe(400);

    const patched = await client.patch(`${API}/etapes/${a.id}`, { recruitText: 'Ton baptême du feu', staffText: 'Deux phases.' });
    expect(patched.body).toMatchObject({ name: 'Entraînement du combattant', recruitText: 'Ton baptême du feu', staffText: 'Deux phases.' });

    expect((await client.put(`${API}/etapes/order`, { ids: [b.id] })).status).toBe(400);
    expect((await client.put(`${API}/etapes/order`, { ids: [b.id, a.id] })).status).toBe(204);
    expect((await client.get(`${API}/cycle`)).body.steps.map((s: { name: string }) => s.name)).toEqual(['Bleusaille', 'Entraînement du combattant']);

    // Supprimer l'entraînement en cours ramène le cycle « En commencement ».
    await client.put(`${API}/cycle`, { currentStepId: b.id });
    expect((await client.delete(`${API}/etapes/${b.id}`)).status).toBe(204);
    expect((await client.get(`${API}/cycle`)).body).toMatchObject({ currentStepId: null, steps: [{ id: a.id }] });
  });

  it('documents du pôle, séparés de ceux de la Police militaire', async () => {
    const { client } = await staffMember();
    const doc = await client.post(`${API}/documents`, { category: 'Trames', title: 'Trame MS Kit', url: 'https://docs.example.com/kit' });
    expect(doc.status).toBe(201);
    expect((await client.get(`${API}/documents`)).body.map((d: { title: string }) => d.title)).toEqual(['Trame MS Kit']);
    expect(await prisma.poleDocument.count({ where: { pole: 'toccoa' } })).toBe(1);
    expect((await client.patch(`${API}/documents/${doc.body.id}`, { title: 'Trame MS Kit v2' })).body.title).toBe('Trame MS Kit v2');
    // Un document de la PM n'est pas accessible par les routes du Staff Toccoa.
    const mp = await prisma.poleDocument.create({ data: { pole: 'police-militaire', category: 'X', title: 'Y', url: 'https://x.example.com' } });
    expect((await client.delete(`${API}/documents/${mp.id}`)).status).toBe(404);
    expect((await client.delete(`${API}/documents/${doc.body.id}`)).status).toBe(204);
  });

  it('documents pour les Pvt : gérés par le Staff, consultables par les Pvt', async () => {
    const { client } = await staffMember();
    const { client: pvt } = await recruit();
    await client.post(`${API}/documents`, { category: 'Staff', title: 'Trame interne', url: 'https://docs.example.com/staff' });
    const doc = await client.post(`${API}/documents-pvt`, { category: 'Guides', title: 'Guide de la recrue', url: 'https://docs.example.com/guide' });
    expect(doc.status).toBe(201);

    // Le Pvt ne voit que les documents qui lui sont destinés, sans pouvoir les modifier.
    const list = await pvt.get('/api/me/progression/documents');
    expect(list.status).toBe(200);
    expect(list.body.map((d: { title: string }) => d.title)).toEqual(['Guide de la recrue']);
    expect((await pvt.post(`${API}/documents-pvt`, { category: 'X', title: 'Y', url: 'https://x.example.com' })).status).toBe(403);
    // Réservé aux Pvt.
    expect((await client.get('/api/me/progression/documents')).status).toBe(403);
  });

  it('aptitudes : ajout, renommage, ordre et suppression', async () => {
    const { client } = await staffMember();
    const a = await client.post(`${API}/aptitudes`, { name: 'Aptitude au tir' });
    expect(a.status).toBe(201);
    const b = await client.post(`${API}/aptitudes`, { name: 'Aptitude à la discrétion' });
    expect((await client.post(`${API}/aptitudes`, { name: 'Aptitude au tir' })).status).toBe(409);
    expect((await client.post(`${API}/aptitudes`, { name: '  ' })).status).toBe(400);

    expect((await client.patch(`${API}/aptitudes/${a.body.id}`, { name: 'Tir' })).body.name).toBe('Tir');
    expect((await client.put(`${API}/aptitudes/order`, { ids: [b.body.id] })).status).toBe(400);
    expect((await client.put(`${API}/aptitudes/order`, { ids: [b.body.id, a.body.id] })).status).toBe(204);
    expect((await client.get(`${API}/aptitudes`)).body.map((x: { name: string }) => x.name)).toEqual(['Aptitude à la discrétion', 'Tir']);

    expect((await client.delete(`${API}/aptitudes/${b.body.id}`)).status).toBe(204);
    expect((await client.get(`${API}/aptitudes`)).body).toHaveLength(1);
  });

  it('évaluation des Pvt et page « Ma progression »', async () => {
    const { client } = await staffMember();
    const { user: pvt, client: pvtClient } = await recruit();
    const tir = (await client.post(`${API}/aptitudes`, { name: 'Tir' })).body;
    const comm = (await client.post(`${API}/aptitudes`, { name: 'Communication' })).body;

    const list = await client.get(`${API}/recrues`);
    expect(list.body.map((r: { id: string }) => r.id)).toEqual([pvt.id]);
    expect(list.body[0].aptitudes).toEqual({});

    expect((await client.put(`${API}/recrues/${pvt.id}/aptitudes/${tir.id}`, { status: 'oui' })).status).toBe(400);
    expect((await client.put(`${API}/recrues/${pvt.id}/aptitudes/${tir.id}`, { status: 'acquired' })).body.status).toBe('acquired');
    // Un membre qui n'est pas Pvt ne peut pas être évalué.
    const other = await createUser('member');
    expect((await client.put(`${API}/recrues/${other.id}/aptitudes/${tir.id}`, { status: 'acquired' })).status).toBe(404);

    expect((await pvtClient.get('/api/auth/me')).body.recruit).toBe(true);
    const kit = (await client.post(`${API}/etapes`, { name: 'MS Kit', recruitText: 'Ateliers', staffText: 'Réservé au Staff' })).body;
    await client.put(`${API}/cycle`, { currentStepId: kit.id });
    const me = await pvtClient.get('/api/me/progression');
    expect(me.status).toBe(200);
    expect(me.body.cycle.currentStepId).toBe(kit.id);
    // Les Pvt ne voient pas la fiche du Staff.
    expect(me.body.cycle.steps).toEqual([{ id: kit.id, name: 'MS Kit', recruitText: 'Ateliers', recruitPoints: [] }]);
    expect(me.body.aptitudes).toEqual([
      { id: tir.id, name: 'Tir', status: 'acquired' },
      { id: comm.id, name: 'Communication', status: 'in_progress' },
    ]);

    // Le Staff n'est pas Pvt : pas de page « Ma progression ».
    expect((await client.get('/api/me/progression')).status).toBe(403);
    expect((await client.get('/api/auth/me')).body.recruit).toBe(false);

    const exported = await exportUserData(pvt.id);
    expect(exported.aptitudes).toEqual([expect.objectContaining({ aptitude: 'Tir', status: 'acquired' })]);

    // Supprimer une aptitude supprime ses évaluations.
    await client.delete(`${API}/aptitudes/${tir.id}`);
    expect(await prisma.aptitudeEvaluation.count()).toBe(0);
  });
});
