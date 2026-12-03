import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { audit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import { stripRankPrefix } from '../lib/rank-prefix.js';
import { parse } from '../lib/validate.js';

/**
 * Pôle Recrutement (/api/gestion/recrutement, requireMember + requirePoleAccess dans management.ts) :
 * inscription des personnes recrutées (nom RP, heures de jeu, identifiant Discord, âge).
 */
export const recruitmentRouter = Router();

const idParam = z.string().min(1).max(40);

/** Identifiant numérique Discord (17 à 20 chiffres) ou nom d'utilisateur Discord (2 à 32 caractères). */
const DISCORD_ID = /^(\d{17,20}|[a-z0-9_.]{2,32})$/;

const RegistrationBody = z.object({
  rpName: z.string().trim().min(1, 'Le nom RP est obligatoire.').max(60, '60 caractères maximum.'),
  playHours: z.coerce
    .number({ error: 'Nombre d’heures invalide.' })
    .int('Nombre d’heures entier attendu.')
    .min(0, 'Nombre d’heures invalide.')
    .max(100_000, 'Nombre d’heures invalide.'),
  discordId: z
    .string()
    .trim()
    .toLowerCase()
    .regex(DISCORD_ID, 'Identifiant Discord invalide (identifiant numérique ou nom d’utilisateur).'),
  age: z.coerce
    .number({ error: 'Âge invalide.' })
    .int('Âge entier attendu.')
    .min(13, 'Âge minimum : 13 ans (conditions de Discord).')
    .max(99, 'Âge invalide.'),
});

const include = { recruitedBy: { select: { id: true, displayName: true } } } satisfies Prisma.RecruitRegistrationInclude;
type Registration = Prisma.RecruitRegistrationGetPayload<{ include: typeof include }>;

/** Inscriptions avec le compte du site correspondant à l'identifiant Discord, s'il existe. */
async function present(rows: Registration[]) {
  const users = await prisma.user.findMany({
    where: { discordId: { in: rows.map((r) => r.discordId) }, deletedAt: null, unclaimed: false },
    select: { id: true, discordId: true, displayName: true },
  });
  const byDiscord = new Map(users.map((u) => [u.discordId, u]));
  return rows.map((r) => {
    const member = byDiscord.get(r.discordId);
    return {
      id: r.id,
      rpName: r.rpName,
      playHours: r.playHours,
      discordId: r.discordId,
      age: r.age,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      recruitedBy: r.recruitedBy ? { id: r.recruitedBy.id, displayName: stripRankPrefix(r.recruitedBy.displayName) } : null,
      member: member ? { id: member.id, displayName: stripRankPrefix(member.displayName) } : null,
    };
  });
}

const duplicate = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
    ? conflict('Cette personne est déjà inscrite (même identifiant Discord).', 'RECRUIT_EXISTS')
    : err;

recruitmentRouter.get('/recrues', async (_req, res) => {
  const rows = await prisma.recruitRegistration.findMany({ include, orderBy: { createdAt: 'desc' } });
  res.json(await present(rows));
});

recruitmentRouter.post('/recrues', async (req, res) => {
  const body = parse(RegistrationBody, req.body);
  const row = await prisma.recruitRegistration
    .create({ data: { ...body, recruitedById: req.user!.id }, include })
    .catch((err: unknown) => {
      throw duplicate(err);
    });
  await audit({ action: 'recruit.registered', req, targetType: 'recruit_registration', targetId: row.id, metadata: { rpName: row.rpName } });
  res.status(201).json((await present([row]))[0]);
});

async function findRegistration(id: string) {
  const row = await prisma.recruitRegistration.findUnique({ where: { id } });
  if (!row) throw notFound('Inscription introuvable.');
  return row;
}

recruitmentRouter.patch('/recrues/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const body = parse(RegistrationBody.partial(), req.body);
  await findRegistration(id);
  const row = await prisma.recruitRegistration.update({ where: { id }, data: body, include }).catch((err: unknown) => {
    throw duplicate(err);
  });
  await audit({ action: 'recruit.updated', req, targetType: 'recruit_registration', targetId: id, metadata: { rpName: row.rpName } });
  res.json((await present([row]))[0]);
});

recruitmentRouter.delete('/recrues/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const row = await findRegistration(id);
  await prisma.recruitRegistration.delete({ where: { id } });
  await audit({ action: 'recruit.deleted', req, targetType: 'recruit_registration', targetId: id, metadata: { rpName: row.rpName } });
  res.status(204).end();
});
