import { prisma } from '../db.js';
import { audit } from './audit.js';
import { saltedHash } from './crypto.js';
import { logger } from './logger.js';
import { deleteFilesQuietly, fileUrl } from './storage.js';

/** Contact du référent données (aussi indiqué dans la politique de confidentialité). */
export const DATA_CONTACT = 'Warbonds501e@gmail.com';

const MILITARY_RECORD_NOTICE =
  `Résumé de ton dossier militaire : nombre d'affaires en cours d'instruction, et nature, titre et date des affaires closes. ` +
  `Pour en obtenir le détail, écris à ${DATA_CONTACT} : la réponse t'est adressée sous un mois, ` +
  `après masquage des informations concernant d'autres personnes.`;

/**
 * Droit d'accès / portabilité : toutes les données détenues sur le membre, en JSON.
 */
export async function exportUserData(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      rank: true,
      profile: true,
      responsibilities: { include: { responsibility: true } },
      images: true,
      awards: { include: { medal: true } },
      promotions: { include: { fromRank: true, toRank: true } },
      eventsAttended: { include: { event: { select: { name: true, startsAt: true } } } },
      // Seuls les champs du résumé sont lus : ni le corps, ni la pièce, ni le fil de la PM.
      militaryRecord: {
        orderBy: { occurredAt: 'asc' },
        select: { kind: true, status: true, title: true, occurredAt: true },
      },
      aptitudes: { include: { aptitude: { select: { name: true, position: true } } } },
      locations: true,
      consents: { orderBy: { createdAt: 'asc' } },
      sessions: { select: { createdAt: true, expiresAt: true, lastSeenAt: true } },
    },
  });
  // Inscription par le pôle Recrutement, rapprochée par l'identifiant Discord.
  const recruitment = await prisma.recruitRegistration.findUnique({
    where: { discordId: user.discordId.toLowerCase() },
    select: { rpName: true, playHours: true, discordId: true, age: true, createdAt: true },
  });
  const logs = await prisma.auditLog.findMany({
    where: { actorId: userId },
    orderBy: { createdAt: 'desc' },
    select: { action: true, targetType: true, createdAt: true },
  });
  return {
    exportedAt: new Date().toISOString(),
    notice:
      "Export de tes données personnelles détenues par le site de la 501e (RGPD, art. 15 et 20). Les rôles Discord sont gérés par Discord.",
    identity: {
      discordId: user.discordId,
      displayName: user.displayName,
      discordAvatarUrl: user.discordAvatarUrl,
      status: user.status,
      discordRoleIds: user.discordRoleIds,
      joinedAt: user.joinedAt,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    },
    rank: user.rank?.name ?? null,
    responsibilities: user.responsibilities.map((r) => r.responsibility.name),
    profile: {
      tagline: user.profile?.tagline ?? null,
      pendingTagline: user.profile?.pendingTagline ?? null,
      publicProfileEnabled: user.publicProfileEnabled,
      locationRemoval: user.profile?.locationRemovalReason
        ? { cityLabel: user.profile.locationRemovedCity, reason: user.profile.locationRemovalReason, removedAt: user.profile.locationRemovedAt }
        : null,
    },
    consents: {
      current: {
        version: user.consentVersion,
        acceptedAt: user.consentAcceptedAt,
        publicProfile: user.publicProfileEnabled,
        customImage: user.consentCustomImage,
        location: user.consentLocation,
      },
      history: user.consents.map(({ version, publicProfile, customImage, location, createdAt }) => ({
        version,
        publicProfile,
        customImage,
        location,
        createdAt,
      })),
    },
    images: user.images.map((i) => ({
      status: i.status,
      url: fileUrl(i.storageKey),
      submittedAt: i.submittedAt,
      reviewedAt: i.reviewedAt,
      rejectionReason: i.rejectionReason,
    })),
    medals: user.awards.map((a) => ({
      medal: a.medal.name,
      tier: a.tier,
      reason: a.reason,
      awardedAt: a.awardedAt,
      revokedAt: a.revokedAt,
    })),
    promotions: user.promotions.map((p) => ({
      from: p.fromRank?.name ?? null,
      to: p.toRank.name,
      promotedAt: p.promotedAt,
      announcedAt: p.announcedAt,
    })),
    eventsAttended: user.eventsAttended.map(({ event }) => ({ event: event.name, startsAt: event.startsAt })),
    // Dossier militaire tenu par la Police militaire : résumé seulement. Le détail (exposé, pièces, fil des
    // échanges) est communiqué sur demande, après relecture pour masquer les données de tiers (art. 15(4) RGPD).
    // Le fil de la PM n'est jamais exporté automatiquement.
    militaryRecord: {
      notice: MILITARY_RECORD_NOTICE,
      openCases: user.militaryRecord.filter((e) => e.status === 'open').length,
      closedCases: user.militaryRecord
        .filter((e) => e.status === 'closed')
        .map(({ kind, title, occurredAt }) => ({ kind, title, occurredAt })),
    },
    recruitment,
    // Évaluations du Staff Toccoa (camp Toccoa).
    aptitudes: user.aptitudes
      .sort((a, b) => a.aptitude.position - b.aptitude.position)
      .map((a) => ({ aptitude: a.aptitude.name, status: a.status, updatedAt: a.updatedAt })),
    locations: user.locations.map(({ cityLabel, country, lat, lng, createdAt }) => ({
      cityLabel,
      country,
      lat,
      lng,
      createdAt,
    })),
    sessions: user.sessions,
    activityLog: logs,
  };
}

/**
 * Droit à l'effacement : supprime le compte, les images, les villes, les médailles (côté site)
 * et anonymise le journal d'audit (identifiant remplacé par une empreinte).
 *
 * Exception : le dossier militaire (outil de modération de la communauté) n'est jamais supprimé avec le
 * compte. Il est rattaché à une fiche d'archive qui ne garde que l'identité Discord (identifiant, pseudo,
 * dates d'arrivée et de départ) et reste consultable par la PM et l'état-major. Si la personne se
 * reconnecte, elle retrouve cette fiche, donc son dossier.
 */
export async function deleteUserData(userId: string, reason: 'user_request' | 'retention') {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { images: true, _count: { select: { militaryRecord: true } } },
  });
  if (!user) return;
  const keepMilitaryRecord = user._count.militaryRecord > 0;
  const actorHash = saltedHash(`user:${user.id}`);

  await prisma.$transaction(async (tx) => {
    await tx.auditLog.updateMany({ where: { actorId: userId }, data: { actorId: null, actorHash } });
    await tx.auditLog.updateMany({
      where: { targetType: 'user', targetId: userId },
      data: { targetId: actorHash },
    });
    // Les notifications qui citent l'utilisateur sont supprimées (données personnelles dans le payload).
    await tx.notification.deleteMany({ where: { payload: { path: ['userId'], equals: userId } } });
    // Messages rédigés dans les dossiers d'autres soldats : conservés (pièces du dossier), sans le nom de l'auteur.
    await tx.militaryRecordMessage.updateMany({ where: { authorId: userId }, data: { authorName: null } });
    // Inscription par le pôle Recrutement (nom RP, âge…) : supprimée avec le compte.
    await tx.recruitRegistration.deleteMany({ where: { discordId: user.discordId.toLowerCase() } });

    // Le dossier est déplacé vers une fiche d'archive avant la suppression du compte : la cascade efface
    // tout le reste comme pour n'importe quel compte. L'identifiant Discord, unique, n'est reporté sur
    // l'archive qu'une fois l'ancien compte supprimé.
    let archiveId: string | null = null;
    if (keepMilitaryRecord) {
      const archive = await tx.user.create({
        data: {
          discordId: `archive:${user.id}`,
          displayName: user.displayName,
          joinedAt: user.joinedAt,
          leftAt: user.leftAt ?? new Date(),
          publicProfileEnabled: false,
          // Date de suppression d'origine si la fiche est déjà une archive : le délai de conservation
          // du dossier (MILITARY_RECORD_RETENTION_YEARS) ne repart pas de zéro.
          deletedAt: user.deletedAt ?? new Date(),
        },
      });
      await tx.militaryRecordEntry.updateMany({ where: { userId }, data: { userId: archive.id } });
      archiveId = archive.id;
    }
    await tx.user.delete({ where: { id: userId } }); // cascade : profil, images, villes, médailles, sessions…
    if (archiveId) await tx.user.update({ where: { id: archiveId }, data: { discordId: user.discordId } });
  });

  await deleteFilesQuietly(user.images.map((f) => f.storageKey), (err) =>
    logger.error({ err: err.message }, 'Suppression de fichier impossible'),
  );
  await audit({
    action: reason === 'user_request' ? 'gdpr.delete' : 'retention.purge',
    actorId: null,
    targetType: 'user',
    targetId: actorHash,
    metadata: { reason, militaryRecordKept: keepMilitaryRecord },
  });
}
