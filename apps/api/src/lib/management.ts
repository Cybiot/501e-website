import { prisma } from '../db.js';
import { isStaffRank } from './presenters.js';

/**
 * Pages de gestion des pôles (/gestion/:slug côté front).
 * Un pôle est reconnu par le nom de sa responsabilité (configurable dans les paramètres) :
 * on garde une correspondance tolérante plutôt qu'un identifiant figé.
 */
export const MANAGEMENT_POLES = [
  { slug: 'recrutement', match: /recrut/ },
  { slug: 'toccoa', match: /toccoa/ },
  { slug: 'komite-des-medailles', match: /medaille/ },
  { slug: 'police-militaire', match: /police militaire|^mp\b/ },
  { slug: 'orga-event', match: /event|evenement/ },
] as const;

export type ManagementPoleSlug = (typeof MANAGEMENT_POLES)[number]['slug'];

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

const isEtatMajorResponsibility = (name: string) => /etat-major|etat major|^em\b/.test(normalize(name));

export interface ManagementAccess {
  /** État-major : accès à toutes les pages de gestion. */
  etatMajor: boolean;
  /** Pôles dont le membre fait partie (ou dont il est responsable). */
  poles: ManagementPoleSlug[];
}

const NO_ACCESS: ManagementAccess = { etatMajor: false, poles: [] };

/**
 * Accès aux pages de gestion : membres du pôle (rôle du pôle ou chef du pôle) ;
 * l'état-major (responsabilité « EM », rôle de la compagnie état-major ou grade de la branche staff) voit tout.
 */
export async function managementAccess(userId: string): Promise<ManagementAccess> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      status: true,
      discordRoleIds: true,
      rank: { select: { branch: true } },
      responsibilities: { select: { responsibility: { select: { name: true, kind: true } } } },
      ledPoles: { select: { name: true, kind: true } },
    },
  });
  if (!user || (user.status !== 'member' && user.status !== 'admin')) return NO_ACCESS;

  const held = [...user.responsibilities.map((r) => r.responsibility), ...user.ledPoles];
  const hq = await prisma.company.findMany({ where: { headquarters: true, discordRoleId: { not: null } }, select: { discordRoleId: true } });
  const etatMajor =
    isStaffRank(user.rank) ||
    hq.some((c) => user.discordRoleIds.includes(c.discordRoleId!)) ||
    held.some((r) => r.kind === 'hierarchy' && isEtatMajorResponsibility(r.name));

  const poleNames = held.filter((r) => r.kind === 'pole').map((r) => normalize(r.name));
  const poles = MANAGEMENT_POLES.filter((p) => poleNames.some((n) => p.match.test(n))).map((p) => p.slug);
  return { etatMajor, poles };
}

export const canManagePole = (access: ManagementAccess, slug: string) =>
  access.etatMajor || access.poles.includes(slug as ManagementPoleSlug);
