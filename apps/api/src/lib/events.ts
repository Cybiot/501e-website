import type { Prisma } from '@prisma/client';
import type { Tx } from '../db.js';
import { avatarOf, presentRank } from './presenters.js';
import { fileUrl } from './storage.js';
import { LISTED_STATUSES } from './member-status.js';

/**
 * Events et campagnes du pôle Orga event.
 * Public : tout sauf les documents marqués « réservé aux membres » ; membres : tout.
 */

/** Image de la bibliothèque liée (relation Prisma) → URL publique. */
const urlOf = (img: { storageKey: string } | null | undefined) =>
  img ? fileUrl(img.storageKey) : null;
/** Sélection minimale d'une image liée. */
export const imageSelect = { select: { id: true, storageKey: true } } as const;

/**
 * Ordre chronologique des events d'une campagne : date de l'event, puis date de création
 * pour départager deux events à la même date (l'id rend l'ordre total).
 */
export const campaignChronology = [
  { startsAt: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
] satisfies Prisma.EventOrderByWithRelationInput[];

export const eventSummaryInclude = {
  image: imageSelect,
  campaign: { select: { id: true, name: true, image: imageSelect } },
  _count: { select: { participants: true } },
} satisfies Prisma.EventInclude;

type EventSummaryRow = Prisma.EventGetPayload<{ include: typeof eventSummaryInclude }>;

export const presentEventSummary = (e: EventSummaryRow) => ({
  id: e.id,
  name: e.name,
  startsAt: e.startsAt,
  imageUrl: urlOf(e.image),
  /** Visuel affiché sur les cartes : image de l'event, sinon celle de sa campagne. */
  coverUrl: urlOf(e.image ?? e.campaign?.image),
  outcome: e.outcome,
  campaign: e.campaign
    ? { id: e.campaign.id, name: e.campaign.name, position: e.campaignPosition }
    : null,
  participantsCount: e._count.participants,
});

/** Participants affichés : membres actuels ; pour le public, seulement ceux au profil public (RGPD). */
export const participantWhere = (viewerIsMember: boolean): Prisma.UserWhereInput => ({
  status: { in: LISTED_STATUSES },
  deletedAt: null,
  ...(viewerIsMember ? {} : { publicProfileEnabled: true }),
});

export const eventDetailInclude = (viewerIsMember: boolean) =>
  ({
    image: imageSelect,
    scoreboard: imageSelect,
    links: { orderBy: [{ position: 'asc' }] },
    campaign: {
      select: {
        id: true,
        name: true,
        events: {
          orderBy: campaignChronology,
          select: { id: true, name: true, startsAt: true, campaignPosition: true },
        },
      },
    },
    participants: {
      where: { user: participantWhere(viewerIsMember) },
      include: { user: { include: { rank: true, profile: { include: { customImage: true } } } } },
      orderBy: { user: { displayName: 'asc' } },
    },
  }) satisfies Prisma.EventInclude;

type EventDetailRow = Prisma.EventGetPayload<{ include: ReturnType<typeof eventDetailInclude> }>;

export function presentEventDetail(e: EventDetailRow, viewerIsMember: boolean) {
  const videos = e.links.filter((l) => l.kind === 'video');
  const documents = e.links.filter((l) => l.kind === 'document');
  const visibleDocuments = documents.filter((d) => viewerIsMember || !d.membersOnly);
  return {
    id: e.id,
    name: e.name,
    description: e.description,
    startsAt: e.startsAt,
    outcome: e.outcome,
    imageUrl: urlOf(e.image),
    scoreboardUrl: urlOf(e.scoreboard),
    /** Vidéos du point de vue de l'admin (publiques). */
    videos: videos.map((v) => ({ id: v.id, title: v.title, url: v.url })),
    documents: visibleDocuments.map((d) => ({
      id: d.id,
      title: d.title || 'Document',
      url: d.url,
      membersOnly: d.membersOnly,
    })),
    /** Documents réservés aux membres, masqués au visiteur. */
    hiddenDocuments: documents.length - visibleDocuments.length,
    campaign: e.campaign
      ? {
          id: e.campaign.id,
          name: e.campaign.name,
          position: e.campaignPosition,
          events: e.campaign.events.map((s) => ({
            id: s.id,
            name: s.name,
            startsAt: s.startsAt,
            position: s.campaignPosition,
          })),
        }
      : null,
    participants: e.participants.map(({ user: u }) => ({
      id: u.id,
      displayName: u.displayName,
      avatarUrl: avatarOf(u),
      rank: presentRank(u.rank),
    })),
  };
}

/** Éditions du journal : la plus récente d'abord (date de parution, puis ajout). */
export const journalOrder = [
  { publishedOn: 'desc' },
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.CampaignJournalOrderByWithRelationInput[];

type JournalRow = {
  id: string;
  title: string;
  description: string | null;
  publishedOn: Date;
  storageKey: string;
  width: number | null;
  height: number | null;
};

/** Date de parution au format AAAA-MM-JJ (colonne DATE : aucune heure ni fuseau). */
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export const presentJournalEdition = (j: JournalRow) => ({
  id: j.id,
  title: j.title,
  description: j.description,
  publishedOn: isoDay(j.publishedOn),
  imageUrl: fileUrl(j.storageKey),
  width: j.width,
  height: j.height,
});

export const campaignSummaryInclude = {
  image: imageSelect,
  /** Dernière édition du journal seulement (mise en avant sur la page Events). */
  journal: { orderBy: journalOrder, take: 1 },
  _count: { select: { events: true, journal: true } },
} satisfies Prisma.CampaignInclude;

type CampaignSummaryRow = Prisma.CampaignGetPayload<{ include: typeof campaignSummaryInclude }>;

export function presentCampaignSummary(c: CampaignSummaryRow) {
  const latest = c.journal[0];
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    status: c.status,
    imageUrl: urlOf(c.image),
    eventsCount: c._count.events,
    journalCount: c._count.journal,
    latestJournal: latest ? presentJournalEdition(latest) : null,
  };
}

export const campaignDetailInclude = {
  ...campaignSummaryInclude,
  map: imageSelect,
  confidentialMap: imageSelect,
  events: {
    orderBy: campaignChronology,
    include: eventSummaryInclude,
  },
  documents: { orderBy: [{ position: 'asc' }] },
  journal: { orderBy: journalOrder },
} satisfies Prisma.CampaignInclude;

type CampaignDetailRow = Prisma.CampaignGetPayload<{ include: typeof campaignDetailInclude }>;

export function presentCampaignDetail(c: CampaignDetailRow, viewerIsMember: boolean) {
  const visible = c.documents.filter((d) => viewerIsMember || !d.membersOnly);
  const doc = (d: (typeof visible)[number]) => ({
    id: d.id,
    title: d.title,
    url: d.url,
    membersOnly: d.membersOnly,
  });
  return {
    ...presentCampaignSummary(c),
    mapUrl: urlOf(c.map),
    /** Carte confidentielle : membres de la 501e uniquement. */
    confidentialMapUrl: viewerIsMember ? urlOf(c.confidentialMap) : null,
    /** Une carte confidentielle existe mais est masquée au visiteur. */
    confidentialMapHidden: !viewerIsMember && !!c.confidentialMap,
    reports: visible.filter((d) => d.kind === 'report').map(doc),
    strategies: visible.filter((d) => d.kind === 'strategy').map(doc),
    /** Documents réservés aux membres, masqués au public. */
    hiddenDocuments: c.documents.length - visible.length,
    events: c.events.map(presentEventSummary),
    /** Toutes les éditions du journal, la plus récente d'abord. */
    journal: c.journal.map(presentJournalEdition),
  };
}

/**
 * Renumérote les events d'une campagne (1, 2, 3…) dans l'ordre chronologique.
 * À appeler après tout ajout, retrait ou changement de date d'un event de la campagne.
 */
export async function renumberCampaign(tx: Tx, campaignId: string) {
  const events = await tx.event.findMany({
    where: { campaignId },
    orderBy: campaignChronology,
    select: { id: true, campaignPosition: true },
  });
  for (const [i, e] of events.entries()) {
    if (e.campaignPosition !== i + 1)
      await tx.event.update({ where: { id: e.id }, data: { campaignPosition: i + 1 } });
  }
}
