import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';

/**
 * Cycle de formation du camp Toccoa : liste ordonnée d'entraînements gérée par le Staff Toccoa,
 * et entraînement en cours (aucun : « En commencement », avant le premier entraînement).
 */
const CYCLE_ID = 'current';

/** Espace des documents mis à disposition des Pvt par le Staff Toccoa (PoleDocument.pole). */
export const RECRUIT_DOCUMENTS = 'toccoa-pvt';

export async function currentCycle() {
  const cycle = await prisma.trainingCycle.findUnique({ where: { id: CYCLE_ID } });
  return { currentStepId: cycle?.currentStepId ?? null, updatedAt: cycle?.updatedAt ?? null };
}

export async function setCurrentStep(currentStepId: string | null, updatedById: string) {
  const cycle = await prisma.trainingCycle.upsert({
    where: { id: CYCLE_ID },
    create: { id: CYCLE_ID, currentStepId, updatedById },
    update: { currentStepId, updatedById },
  });
  return { currentStepId: cycle.currentStepId, updatedAt: cycle.updatedAt };
}

const stepOrder = [{ position: 'asc' }, { createdAt: 'asc' }] satisfies Prisma.TrainingStepOrderByWithRelationInput[];

/** Entraînements avec tous leurs textes (Staff Toccoa). */
export const listSteps = () =>
  prisma.trainingStep.findMany({
    orderBy: stepOrder,
    select: { id: true, name: true, recruitText: true, recruitPoints: true, staffText: true, updatedAt: true },
  });

/** Entraînements tels que les voient les Pvt (sans la fiche du Staff). */
export const listRecruitSteps = () =>
  prisma.trainingStep.findMany({
    orderBy: stepOrder,
    select: { id: true, name: true, recruitText: true, recruitPoints: true },
  });

/** Recrue du camp Toccoa : membre dont le grade est dans la branche « Toccoa Bootcamp » (Pvt.). */
export const isRecruitRank = (rank: { branch: string } | null | undefined) => rank?.branch === 'toccoa';

export async function isRecruit(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { rank: { select: { branch: true } } } });
  return isRecruitRank(user?.rank);
}

/** Aptitudes dans l'ordre d'affichage choisi par le Staff Toccoa. */
export const listAptitudes = () =>
  prisma.aptitude.findMany({ orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { id: true, name: true } });
