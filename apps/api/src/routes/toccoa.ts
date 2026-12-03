import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { audit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { avatarOf, presentRank } from '../lib/presenters.js';
import { stripRankPrefix } from '../lib/rank-prefix.js';
import { poleDocumentsRouter } from '../lib/pole-documents.js';
import { currentCycle, listAptitudes, listSteps, RECRUIT_DOCUMENTS, setCurrentStep } from '../lib/training.js';
import { parse } from '../lib/validate.js';

/**
 * Staff Toccoa (/api/gestion/toccoa, requireMember + requirePoleAccess dans management.ts) :
 * cycle de formation (entraînement en cours, liste des entraînements et leurs textes côté Pvt et Staff),
 * documents du pôle, liste des aptitudes (ordre, ajout, suppression) et évaluation des aptitudes de
 * chaque Pvt (« Acquise » ou « En cours d'acquisition »).
 */
export const toccoaRouter = Router();

const idParam = z.string().min(1).max(40);
const AptitudeName = z
  .string()
  .trim()
  .min(1, 'Le nom est obligatoire.')
  .max(80, '80 caractères maximum.');

// --- Cycle de formation ---------------------------------------------------------------------------

/** Entraînement en cours (null : « En commencement ») et liste des entraînements avec tous leurs textes. */
toccoaRouter.get('/cycle', async (_req, res) => {
  const [cycle, steps] = await Promise.all([currentCycle(), listSteps()]);
  res.json({ ...cycle, steps });
});

toccoaRouter.put('/cycle', async (req, res) => {
  const { currentStepId } = parse(z.object({ currentStepId: idParam.nullable() }), req.body);
  const step = currentStepId ? await findStep(currentStepId) : null;
  const cycle = await setCurrentStep(currentStepId, req.user!.id);
  await audit({ action: 'training_cycle.updated', req, targetType: 'training_cycle', metadata: { step: step?.name ?? 'En commencement' } });
  res.json(cycle);
});

// --- Entraînements du cycle -----------------------------------------------------------------------

const StepBody = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire.').max(80, '80 caractères maximum.'),
  recruitText: z.string().trim().max(1000, '1000 caractères maximum.').default(''),
  recruitPoints: z
    .array(z.string().trim().max(200, '200 caractères maximum par point.'))
    .max(20, '20 points maximum.')
    .default([])
    .transform((points) => points.filter(Boolean)),
  staffText: z.string().trim().max(4000, '4000 caractères maximum.').default(''),
});

const presentStep = (s: Prisma.TrainingStepGetPayload<object>) => ({
  id: s.id,
  name: s.name,
  recruitText: s.recruitText,
  recruitPoints: s.recruitPoints,
  staffText: s.staffText,
  updatedAt: s.updatedAt,
});

const duplicateStep = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
    ? conflict('Un entraînement porte déjà ce nom.', 'TRAINING_STEP_EXISTS')
    : err;

async function findStep(id: string) {
  const step = await prisma.trainingStep.findUnique({ where: { id } });
  if (!step) throw notFound('Entraînement introuvable.');
  return step;
}

/** Ajoute un entraînement en fin de cycle. */
toccoaRouter.post('/etapes', async (req, res) => {
  const body = parse(StepBody, req.body);
  const last = await prisma.trainingStep.aggregate({ _max: { position: true } });
  const step = await prisma.trainingStep
    .create({ data: { ...body, position: (last._max.position ?? -1) + 1 } })
    .catch((err: unknown) => {
      throw duplicateStep(err);
    });
  await audit({ action: 'training_step.created', req, targetType: 'training_step', targetId: step.id, metadata: { name: step.name } });
  res.status(201).json(presentStep(step));
});

/** Nouvel ordre des entraînements : la liste complète. */
toccoaRouter.put('/etapes/order', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(idParam).max(100) }), req.body);
  const existing = await prisma.trainingStep.findMany({ select: { id: true } });
  const known = new Set(existing.map((s) => s.id));
  if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
    throw badRequest('La liste doit contenir chaque entraînement une seule fois.');
  }
  await prisma.$transaction(ids.map((id, position) => prisma.trainingStep.update({ where: { id }, data: { position } })));
  await audit({ action: 'training_step.reordered', req, targetType: 'training_step' });
  res.status(204).end();
});

toccoaRouter.patch('/etapes/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const body = parse(StepBody.partial(), req.body);
  await findStep(id);
  const step = await prisma.trainingStep.update({ where: { id }, data: body }).catch((err: unknown) => {
    throw duplicateStep(err);
  });
  await audit({ action: 'training_step.updated', req, targetType: 'training_step', targetId: id, metadata: { name: step.name } });
  res.json(presentStep(step));
});

/** Supprime un entraînement ; s'il était en cours, le cycle repasse « En commencement ». */
toccoaRouter.delete('/etapes/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const step = await findStep(id);
  await prisma.trainingStep.delete({ where: { id } });
  await audit({ action: 'training_step.deleted', req, targetType: 'training_step', targetId: id, metadata: { name: step.name } });
  res.status(204).end();
});

// --- Documents du pôle ----------------------------------------------------------------------------

toccoaRouter.use('/documents', poleDocumentsRouter('toccoa'));

/** Documents mis à disposition des Pvt (onglet « Documents » de « Ma progression »). */
toccoaRouter.use('/documents-pvt', poleDocumentsRouter(RECRUIT_DOCUMENTS));

// --- Aptitudes ------------------------------------------------------------------------------------

toccoaRouter.get('/aptitudes', async (_req, res) => {
  res.json(await listAptitudes());
});

const duplicateName = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
    ? conflict('Une aptitude porte déjà ce nom.', 'APTITUDE_EXISTS')
    : err;

toccoaRouter.post('/aptitudes', async (req, res) => {
  const { name } = parse(z.object({ name: AptitudeName }), req.body);
  const last = await prisma.aptitude.aggregate({ _max: { position: true } });
  const aptitude = await prisma.aptitude
    .create({ data: { name, position: (last._max.position ?? -1) + 1 }, select: { id: true, name: true } })
    .catch((err: unknown) => {
      throw duplicateName(err);
    });
  await audit({ action: 'aptitude.created', req, targetType: 'aptitude', targetId: aptitude.id, metadata: { name } });
  res.status(201).json(aptitude);
});

async function findAptitude(id: string) {
  const aptitude = await prisma.aptitude.findUnique({ where: { id } });
  if (!aptitude) throw notFound('Aptitude introuvable.');
  return aptitude;
}

toccoaRouter.patch('/aptitudes/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const { name } = parse(z.object({ name: AptitudeName }), req.body);
  const before = await findAptitude(id);
  const aptitude = await prisma.aptitude
    .update({ where: { id }, data: { name }, select: { id: true, name: true } })
    .catch((err: unknown) => {
      throw duplicateName(err);
    });
  await audit({ action: 'aptitude.updated', req, targetType: 'aptitude', targetId: id, metadata: { from: before.name, name } });
  res.json(aptitude);
});

/** Supprime l'aptitude et les évaluations des Pvt qui s'y rapportent. */
toccoaRouter.delete('/aptitudes/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const aptitude = await findAptitude(id);
  await prisma.aptitude.delete({ where: { id } });
  await audit({ action: 'aptitude.deleted', req, targetType: 'aptitude', targetId: id, metadata: { name: aptitude.name } });
  res.status(204).end();
});

/** Nouvel ordre d'affichage : la liste complète des aptitudes. */
toccoaRouter.put('/aptitudes/order', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(idParam).max(200) }), req.body);
  const existing = await prisma.aptitude.findMany({ select: { id: true } });
  const known = new Set(existing.map((a) => a.id));
  if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
    throw badRequest('La liste doit contenir chaque aptitude une seule fois.');
  }
  await prisma.$transaction(ids.map((id, position) => prisma.aptitude.update({ where: { id }, data: { position } })));
  await audit({ action: 'aptitude.reordered', req, targetType: 'aptitude' });
  res.status(204).end();
});

// --- Évaluation des Pvt ---------------------------------------------------------------------------

/** Pvt évaluables : membres actuels dont le grade est dans la branche Toccoa Bootcamp. */
const recruitWhere = {
  status: { in: ['member', 'admin'] },
  deletedAt: null,
  rank: { branch: 'toccoa' },
} satisfies Prisma.UserWhereInput;

/** Pvt avec l'état de chaque aptitude (absente : « En cours d'acquisition »). */
toccoaRouter.get('/recrues', async (_req, res) => {
  const users = await prisma.user.findMany({
    where: recruitWhere,
    include: {
      rank: true,
      profile: { include: { customImage: true } },
      aptitudes: { select: { aptitudeId: true, status: true, updatedAt: true } },
    },
  });
  const recruits = users
    .map((u) => ({
      id: u.id,
      displayName: stripRankPrefix(u.displayName),
      avatarUrl: avatarOf(u),
      rank: presentRank(u.rank),
      joinedAt: u.joinedAt,
      aptitudes: Object.fromEntries(u.aptitudes.map((a) => [a.aptitudeId, a.status])),
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr', { sensitivity: 'base' }));
  res.json(recruits);
});

toccoaRouter.put('/recrues/:userId/aptitudes/:aptitudeId', async (req, res) => {
  const userId = parse(idParam, req.params.userId);
  const aptitudeId = parse(idParam, req.params.aptitudeId);
  const { status } = parse(z.object({ status: z.enum(['in_progress', 'acquired']) }), req.body);
  const user = await prisma.user.findFirst({ where: { id: userId, ...recruitWhere }, select: { id: true } });
  if (!user) throw notFound('Pvt introuvable.');
  const aptitude = await findAptitude(aptitudeId);
  const evaluation = await prisma.aptitudeEvaluation.upsert({
    where: { userId_aptitudeId: { userId, aptitudeId } },
    create: { userId, aptitudeId, status, evaluatedById: req.user!.id },
    update: { status, evaluatedById: req.user!.id },
  });
  await audit({
    action: 'aptitude.evaluated',
    req,
    targetType: 'user',
    targetId: userId,
    metadata: { aptitude: aptitude.name, status },
  });
  res.json({ aptitudeId, status: evaluation.status, updatedAt: evaluation.updatedAt });
});
