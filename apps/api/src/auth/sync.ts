import type { Prisma, RankBranch, UserStatus } from '@prisma/client';
import { discord } from '../discord/index.js';
import type { GuildMemberInfo } from '../discord/types.js';
import { prisma } from '../db.js';
import { audit } from '../lib/audit.js';
import { logger } from '../lib/logger.js';
import { notifyAdmins } from '../lib/notify.js';
import { isVeteranRank } from '../lib/presenters.js';
import { statusRoles } from '../lib/settings.js';

/**
 * Statut calculé à partir des rôles Discord : Prison militaire > État-major > 501e ou Vétéran > aucun.
 * Les vétérans (anciens membres) n'ont pas le rôle « 501e » mais celui du grade « Vet. ».
 * La prison l'emporte sur tout : un membre incarcéré qui aurait gardé un autre rôle n'a aucun accès membre.
 */
export function computeStatus(
  roles: string[],
  { adminRoleId, memberRoleId, prisonRoleId }: { adminRoleId: string; memberRoleId: string; prisonRoleId?: string } = statusRoles(),
  veteranRoleIds: string[] = [],
): UserStatus {
  if (prisonRoleId && roles.includes(prisonRoleId)) return 'jailed';
  if (adminRoleId && roles.includes(adminRoleId)) return 'admin';
  if (memberRoleId && roles.includes(memberRoleId)) return 'member';
  if (veteranRoleIds.some((r) => roles.includes(r))) return 'member';
  return 'none';
}

/**
 * Applique les informations Discord d'un membre à la copie locale :
 * statut, grade (rôle de plus haut rang), responsabilités, pseudo, avatar.
 * `info = null` signifie que l'utilisateur n'est plus sur le serveur.
 */
export async function applyMemberInfo(discordId: string, info: GuildMemberInfo | null) {
  const user = await prisma.user.findUnique({ where: { discordId } });
  if (!user || user.deletedAt) return null;

  const roles = info?.roles ?? [];
  const ranks = await prisma.rank.findMany({ where: { discordRoleId: { in: roles } }, orderBy: { order: 'desc' } });
  const veteranRank = ranks.find(isVeteranRank);
  const status = computeStatus(roles, statusRoles(), veteranRank ? [veteranRank.discordRoleId!] : []);

  const wasMember = user.status !== 'none';
  const isMember = status !== 'none';
  // Un vétéran qui aurait gardé son ancien rôle de grade reste affiché « Vet. ».
  const newRank = veteranRank ?? ranks[0] ?? null;
  // Par rôle Discord, ou d'office par la branche du grade (PL : Sgt, S/Sgt, Sfc).
  const responsibilities = await prisma.responsibility.findMany({
    where: {
      OR: [{ discordRoleId: { in: roles } }, ...(newRank ? [{ rankBranch: newRank.branch }] : [])],
    },
  });

  const updated = await prisma.$transaction(async (tx) => {
    if (newRank && newRank.id !== user.lastKnownRankId) await trackPromotion(tx, user, newRank, isMember);
    await tx.userResponsibility.deleteMany({ where: { userId: user.id } });
    if (responsibilities.length) {
      await tx.userResponsibility.createMany({
        data: responsibilities.map((r) => ({ userId: user.id, responsibilityId: r.id })),
      });
    }
    return tx.user.update({
      where: { id: user.id },
      data: {
        status,
        discordRoleIds: roles,
        rankId: newRank?.id ?? null,
        // Sans grade (rôle retiré avant l'ajout du suivant) : on garde le dernier grade connu.
        lastKnownRankId: newRank?.id ?? user.lastKnownRankId,
        displayName: info?.displayName ?? user.displayName,
        discordAvatarUrl: info?.avatarUrl ?? user.discordAvatarUrl,
        joinedAt: info?.joinedAt ?? user.joinedAt,
        rolesSyncedAt: new Date(),
        // Départ : on masque immédiatement et on date le départ (purge différée). Retour : on efface.
        leftAt: isMember ? null : wasMember ? new Date() : user.leftAt,
      },
    });
  });

  if (user.status !== status) {
    await audit({
      action: 'user.status_changed',
      actorId: null,
      targetType: 'user',
      targetId: user.id,
      metadata: { from: user.status, to: status },
    });
    // Première synchronisation d'un membre = première connexion d'un nouveau membre.
    if (isMember && !user.rolesSyncedAt) {
      await notifyAdmins('new_member', { userId: user.id, displayName: updated.displayName });
    }
  }
  return updated;
}

/**
 * Recalcule les titulaires d'une responsabilité après modification de sa configuration (rôle
 * Discord, branche d'office), à partir de la copie locale des rôles et grades — même règle que
 * `applyMemberInfo`. Sans cela, une erreur corrigée restait visible jusqu'à la synchronisation suivante.
 */
export async function reassignResponsibility(r: { id: string; discordRoleId: string | null; rankBranch: RankBranch | null }) {
  const OR: Prisma.UserWhereInput[] = [
    ...(r.discordRoleId ? [{ discordRoleIds: { has: r.discordRoleId } }] : []),
    ...(r.rankBranch ? [{ rank: { branch: r.rankBranch } }] : []),
  ];
  const holders = OR.length
    ? await prisma.user.findMany({ where: { deletedAt: null, OR }, select: { id: true } })
    : [];
  await prisma.$transaction([
    prisma.userResponsibility.deleteMany({ where: { responsibilityId: r.id } }),
    prisma.userResponsibility.createMany({ data: holders.map((u) => ({ userId: u.id, responsibilityId: r.id })) }),
  ]);
}

/**
 * Changement de grade : une montée crée (ou met à jour) la promotion en attente d'annonce,
 * une descente l'annule. La comparaison part du grade d'avant la promotion en attente, pour
 * qu'une montée en deux temps (Pvt → Pfc → Cpl avant l'annonce) soit annoncée « Pvt → Cpl ».
 * Le premier grade connu d'un membre (import, première connexion) n'est pas une promotion.
 */
async function trackPromotion(
  tx: Prisma.TransactionClient,
  user: { id: string; lastKnownRankId: string | null },
  newRank: { id: string; order: number; branch: RankBranch },
  isMember: boolean,
) {
  const pending = await tx.rankPromotion.findFirst({ where: { userId: user.id, announcedAt: null }, include: { fromRank: true } });
  const base = pending ? pending.fromRank : user.lastKnownRankId ? await tx.rank.findUnique({ where: { id: user.lastKnownRankId } }) : null;
  // Départ en vétéran ou retour d'un vétéran : pas une promotion à annoncer.
  const promoted =
    isMember && base !== null && !isVeteranRank(base) && !isVeteranRank(newRank) && newRank.order > base.order;
  if (!promoted) {
    if (pending) await tx.rankPromotion.delete({ where: { id: pending.id } });
    return;
  }
  if (pending) await tx.rankPromotion.update({ where: { id: pending.id }, data: { toRankId: newRank.id, promotedAt: new Date() } });
  else await tx.rankPromotion.create({ data: { userId: user.id, fromRankId: base.id, toRankId: newRank.id } });
}

/** Relit les rôles d'un utilisateur via le bot. En cas d'échec Discord, on conserve la copie locale. */
export async function refreshUserRoles(discordId: string) {
  try {
    const info = await discord().getMember(discordId);
    return await applyMemberInfo(discordId, info);
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Rafraîchissement des rôles impossible');
    return null;
  }
}

/** Synchronisation complète (job périodique) : tous les utilisateurs connus. */
export async function syncAllMembers() {
  const members = await discord().listMembers();
  const byId = new Map(members.map((m) => [m.discordId, m]));
  const users = await prisma.user.findMany({ where: { deletedAt: null }, select: { discordId: true } });
  let changed = 0;
  for (const u of users) {
    const before = await prisma.user.findUnique({ where: { discordId: u.discordId }, select: { status: true } });
    const after = await applyMemberInfo(u.discordId, byId.get(u.discordId) ?? null);
    if (after && before?.status !== after.status) changed++;
  }
  return { users: users.length, changed };
}
