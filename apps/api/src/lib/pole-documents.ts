import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { audit } from './audit.js';
import { badRequest, notFound } from './errors.js';
import { parse } from './validate.js';

const idParam = z.string().min(1).max(40);

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `${max} caractères maximum.`)
    .nullish()
    .transform((v) => v || null);

export const httpUrl = z
  .string()
  .trim()
  .max(500, '500 caractères maximum.')
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'Lien invalide (adresse http ou https attendue).');

export const optionalUrl = z
  .union([z.literal(''), httpUrl])
  .nullish()
  .transform((v) => v || null);

const presentDocument = (d: Prisma.PoleDocumentGetPayload<object>) => ({
  id: d.id,
  category: d.category,
  title: d.title,
  description: d.description,
  url: d.url,
  position: d.position,
  updatedAt: d.updatedAt,
});

const DocumentBody = z.object({
  category: z.string().trim().min(1, 'La catégorie est obligatoire.').max(60, '60 caractères maximum.'),
  title: z.string().trim().min(1, 'Le titre est obligatoire.').max(120, '120 caractères maximum.'),
  description: optionalText(300),
  url: httpUrl,
});

/** Documents d'un espace, dans l'ordre d'affichage (lecture seule, ex. documents mis à disposition des Pvt). */
export async function listPoleDocuments(pole: string) {
  const docs = await prisma.poleDocument.findMany({ where: { pole }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] });
  return docs.map(presentDocument);
}

/**
 * Documents d'organisation d'un pôle (liens externes rangés par catégorie), à monter sur `/documents`
 * dans le routeur de gestion du pôle (accès déjà vérifié par requirePoleAccess).
 */
export function poleDocumentsRouter(pole: string) {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json(await listPoleDocuments(pole));
  });

  router.post('/', async (req, res) => {
    const body = parse(DocumentBody, req.body);
    const last = await prisma.poleDocument.aggregate({ where: { pole }, _max: { position: true } });
    const doc = await prisma.poleDocument.create({
      data: { ...body, pole, position: (last._max.position ?? -1) + 1 },
    });
    await audit({ action: 'pole_document.created', req, targetType: 'pole_document', targetId: doc.id, metadata: { pole, title: doc.title } });
    res.status(201).json(presentDocument(doc));
  });

  /** Nouvel ordre d'affichage : la liste complète des documents du pôle. */
  router.put('/order', async (req, res) => {
    const { ids } = parse(z.object({ ids: z.array(idParam).max(500) }), req.body);
    const existing = await prisma.poleDocument.findMany({ where: { pole }, select: { id: true } });
    const known = new Set(existing.map((d) => d.id));
    if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
      throw badRequest('La liste doit contenir chaque document du pôle une seule fois.');
    }
    await prisma.$transaction(ids.map((id, position) => prisma.poleDocument.update({ where: { id }, data: { position } })));
    res.status(204).end();
  });

  async function findDocument(id: string) {
    const doc = await prisma.poleDocument.findFirst({ where: { id, pole } });
    if (!doc) throw notFound('Document introuvable.');
    return doc;
  }

  router.patch('/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const body = parse(DocumentBody.partial(), req.body);
    await findDocument(id);
    const doc = await prisma.poleDocument.update({ where: { id }, data: body });
    await audit({ action: 'pole_document.updated', req, targetType: 'pole_document', targetId: id, metadata: { pole, title: doc.title } });
    res.json(presentDocument(doc));
  });

  router.delete('/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const doc = await findDocument(id);
    await prisma.poleDocument.delete({ where: { id } });
    await audit({ action: 'pole_document.deleted', req, targetType: 'pole_document', targetId: id, metadata: { pole, title: doc.title } });
    res.status(204).end();
  });

  return router;
}
