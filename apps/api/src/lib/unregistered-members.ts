import { Prisma, type Rank, type User } from '@prisma/client';
import type { Request } from 'express';
import { z } from 'zod';
import { applyMemberInfo, computeStatus } from '../auth/sync.js';
import { prisma } from '../db.js';
import { discord } from '../discord/index.js';
import type { GuildMemberInfo } from '../discord/types.js';
import { audit } from './audit.js';
import { discordFailure } from './discord-failure.js';
import { conflict, notFound } from './errors.js';
import { logger } from './logger.js';
import { isVeteranRank, presentRank } from './presenters.js';
import { statusRoles } from './settings.js';

/**
 * Membres du serveur Discord qui ne se sont jamais connectés au site (mode dégradé).
 *
 * L'état-major, le Komité des médailles et la Police militaire peuvent leur attribuer une médaille,
 * changer leur grade ou ouvrir leur dossier militaire. Il faut pour cela une fiche `User` : elle est
 * créée à la demande, au moment de l'action, avec le strict minimum lu sur Discord (identifiant,
 * pseudo, avatar, rôles, date d'arrivée). RGPD : intérêt légitime, aucun consentement présumé, fiche
 * masquée au public (`publicProfileEnabled = false`) et marquée `unclaimed` jusqu'à la première
 * connexion, qui la rattache au compte sans fusion (même identifiant Discord).
 */

/** Préfixe des identifiants proposés à l'autocomplétion pour un membre sans fiche (`discord:<id>`). */
export const UNREGISTERED_PREFIX = 'discord:';

export const discordIdParam = z.string().regex(/^[\w-]{1,32}$/, 'Identifiant Discord invalide.');

const CACHE_MS = 60_000;
let cache: { at: number; members: GuildMemberInfo[] } | null = null;

/** Liste des membres du serveur, gardée une minute (la pagination Discord coûte une requête par 1000 membres). */
async function guildMembers() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.members;
  const members = await discord().listMembers();
  cache = { at: Date.now(), members };
  return members;
}

export const invalidateGuildMembersCache = () => {
  cache = null;
};

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Grade et statut d'après les rôles Discord : même règle que la synchronisation (`applyMemberInfo`). */
function standing(roles: string[], ranks: Rank[]) {
  const held = ranks.filter((r) => r.discordRoleId && roles.includes(r.discordRoleId)).sort((a, b) => b.order - a.order);
  const veteran = held.find(isVeteranRank);
  const status = computeStatus(roles, statusRoles(), veteran ? [veteran.discordRoleId!] : []);
  return { status, rank: veteran ?? held[0] ?? null };
}

/**
 * Tous les membres du serveur (rôle 501e ou État-major, vétérans compris) sans fiche active sur le
 * site, avec leurs rôles et leur grade : placement anonyme dans l'organigramme. Discord indisponible :
 * l'erreur remonte, l'appelant décide.
 */
export async function listUnregisteredGuildMembers(): Promise<{ discordId: string; roles: string[]; rank: Rank | null }[]> {
  const members = await guildMembers();
  const [ranks, registered] = await Promise.all([
    prisma.rank.findMany({ where: { discordRoleId: { not: null } } }),
    prisma.user.findMany({ where: { deletedAt: null }, select: { discordId: true } }),
  ]);
  const known = new Set(registered.map((u) => u.discordId));
  return members
    .filter((m) => !known.has(m.discordId))
    .map((m) => ({ discordId: m.discordId, roles: m.roles, ...standing(m.roles, ranks) }))
    .filter((m) => m.status !== 'none')
    .map(({ discordId, roles, rank }) => ({ discordId, roles, rank }));
}

export interface UnregisteredMember {
  discordId: string;
  displayName: string;
  avatarUrl: string | null;
  rank: ReturnType<typeof presentRank>;
}

/**
 * Membres du serveur (rôle 501e, État-major ou vétéran) sans fiche active sur le site, dont le pseudo
 * contient `q` (2 caractères minimum). Discord indisponible : liste vide, la recherche locale suffit.
 */
export async function searchUnregisteredMembers(q: string, take = 10): Promise<UnregisteredMember[]> {
  const needle = normalize(q.trim());
  if (needle.length < 2) return [];
  let members: GuildMemberInfo[];
  try {
    members = await guildMembers();
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Liste des membres Discord indisponible');
    return [];
  }
  const matches = members.filter((m) => normalize(m.displayName).includes(needle));
  if (!matches.length) return [];
  const [ranks, registered] = await Promise.all([
    prisma.rank.findMany({ where: { discordRoleId: { not: null } } }),
    prisma.user.findMany({
      where: { discordId: { in: matches.map((m) => m.discordId) }, deletedAt: null },
      select: { discordId: true },
    }),
  ]);
  const known = new Set(registered.map((u) => u.discordId));
  const out: UnregisteredMember[] = [];
  for (const m of matches.sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr'))) {
    if (known.has(m.discordId)) continue;
    const { status, rank } = standing(m.roles, ranks);
    if (status === 'none') continue;
    out.push({ discordId: m.discordId, displayName: m.displayName, avatarUrl: m.avatarUrl, rank: presentRank(rank) });
    if (out.length >= take) break;
  }
  return out;
}

/**
 * Fiche du membre Discord `discordId`, créée si besoin (fiche non réclamée). Une fiche d'archive
 * (compte supprimé, dossier militaire conservé) est réactivée plutôt que dupliquée. Refuse une
 * personne absente du serveur ou sans rôle de membre.
 */
export async function ensureMemberFromDiscord(discordId: string, req: Request): Promise<User> {
  const existing = await prisma.user.findUnique({ where: { discordId } });
  if (existing && !existing.deletedAt) return existing;

  let info: GuildMemberInfo | null;
  try {
    info = await discord().getMember(discordId);
  } catch (err) {
    throw await discordFailure(err, 'get_member', req);
  }
  if (!info) throw notFound("Ce membre n'est pas (ou plus) sur le serveur Discord.");
  const ranks = await prisma.rank.findMany({ where: { discordRoleId: { not: null } } });
  if (standing(info.roles, ranks).status === 'none') {
    throw conflict(`${info.displayName} n'a ni le rôle 501e ni un rôle de vétéran sur Discord.`, 'NOT_A_MEMBER');
  }

  // Strict minimum : aucun consentement, aucun profil public. `rolesSyncedAt` renseigné : la création
  // n'est pas signalée comme l'arrivée d'un nouveau membre.
  const data = {
    displayName: info.displayName,
    discordAvatarUrl: info.avatarUrl,
    joinedAt: info.joinedAt,
    unclaimed: true,
    publicProfileEnabled: false,
    rolesSyncedAt: new Date(),
  };
  try {
    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: { ...data, deletedAt: null, leftAt: null, inactivityNotifiedAt: null },
      });
    } else {
      await prisma.user.create({ data: { discordId, ...data } });
    }
  } catch (err) {
    // Deux créations simultanées : la seconde reprend la fiche de la première.
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    return prisma.user.findUniqueOrThrow({ where: { discordId } });
  }
  const user = (await applyMemberInfo(discordId, info))!;
  await audit({
    action: 'user.unclaimed_created',
    req,
    targetType: 'user',
    targetId: user.id,
    metadata: { member: user.displayName, fromArchive: Boolean(existing) },
  });
  return user;
}

/** Identifiant de fiche : tel quel, ou fiche créée depuis Discord pour un identifiant `discord:<id>`. */
export async function resolveMemberId(id: string, req: Request): Promise<string> {
  if (!id.startsWith(UNREGISTERED_PREFIX)) return id;
  const discordId = discordIdParam.safeParse(id.slice(UNREGISTERED_PREFIX.length));
  if (!discordId.success) throw notFound('Membre introuvable.');
  return (await ensureMemberFromDiscord(discordId.data, req)).id;
}
