import { Prisma } from '@prisma/client';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { isMemberStatus } from '../auth/guards.js';
import { prisma } from '../db.js';
import { audit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import {
  campaignDetailInclude,
  campaignSummaryInclude,
  eventDetailInclude,
  eventSummaryInclude,
  imageSelect,
  journalOrder,
  presentCampaignDetail,
  presentCampaignSummary,
  presentEventDetail,
  presentEventSummary,
  presentJournalEdition,
  renumberCampaign,
} from '../lib/events.js';
import { imageName, imageUploadGuards, uploadedFiles } from '../lib/image-upload.js';
import { avatarOf, presentRank } from '../lib/presenters.js';
import { deleteFile, deleteFilesQuietly, fileUrl, storeEventImage, storeJournalImage } from '../lib/storage.js';
import { logger } from '../lib/logger.js';
import { parse } from '../lib/validate.js';
import { LISTED_STATUSES } from '../lib/member-status.js';

// --- Lecture (public et membres) -------------------------------------------------------------------

/**
 * /api/events et /api/campaigns : lecture publique. Les documents « réservés aux membres »
 * ne sont servis qu'aux membres ; la réponse dépend donc du visiteur (jamais mise en cache partagé).
 */
export const eventsPublicRouter = Router();

eventsPublicRouter.use(['/events', '/campaigns'], (_req, res, next) => {
  res.set('Cache-Control', 'private, no-cache');
  next();
});

const idParam = z.string().min(1).max(40);
const viewerIsMember = (req: Request) => isMemberStatus(req.user?.status);

eventsPublicRouter.get('/events', async (_req, res) => {
  const events = await prisma.event.findMany({
    orderBy: { startsAt: 'desc' },
    include: eventSummaryInclude,
  });
  res.json(events.map(presentEventSummary));
});

eventsPublicRouter.get('/events/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const member = viewerIsMember(req);
  const event = await prisma.event.findUnique({
    where: { id },
    include: eventDetailInclude(member),
  });
  if (!event) throw notFound('Event introuvable.');
  res.json(presentEventDetail(event, member));
});

eventsPublicRouter.get('/campaigns', async (_req, res) => {
  // Campagnes en cours d'abord, puis les terminées (ordre de l'enum CampaignStatus).
  const campaigns = await prisma.campaign.findMany({
    include: campaignSummaryInclude,
    orderBy: [{ status: 'asc' }, { name: 'asc' }],
  });
  res.json(campaigns.map(presentCampaignSummary));
});

eventsPublicRouter.get('/campaigns/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: campaignDetailInclude,
  });
  if (!campaign) throw notFound('Campagne introuvable.');
  res.json(presentCampaignDetail(campaign, viewerIsMember(req)));
});

// --- Gestion (pôle Orga event et état-major) -------------------------------------------------------

/** Monté sous /api/gestion/orga-event (requireMember + requirePoleAccess dans management.ts). */
export const eventsManagementRouter = Router();

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);
const httpUrl = z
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
/** Image choisie dans la bibliothèque : identifiant, ou vide / null pour aucune image. */
const imageRef = z
  .string()
  .trim()
  .max(40)
  .nullish()
  .transform((v) => v || null);

// Autocomplétion des membres (participants).
eventsManagementRouter.get('/members/search', async (req, res) => {
  const q = parse(z.string().trim().max(60).default(''), req.query.q);
  const users = await prisma.user.findMany({
    where: {
      status: { in: LISTED_STATUSES },
      deletedAt: null,
      ...(q ? { displayName: { contains: q, mode: 'insensitive' } } : {}),
    },
    include: { rank: true, profile: { include: { customImage: true } } },
    orderBy: { displayName: 'asc' },
    take: 15,
  });
  res.json(
    users.map((u) => ({
      id: u.id,
      displayName: u.displayName,
      avatarUrl: avatarOf(u),
      rank: presentRank(u.rank),
    })),
  );
});

// --- Bibliothèque d'images ------------------------------------------------------------------------

/**
 * Envois limités par membre : au plus 15 requêtes d'envoi par heure et au plus 50 images par heure,
 * 10 images de 5 Mo maximum par envoi.
 */
export const IMAGE_QUOTA = { requestsPerHour: 15, imagesPerHour: 50 } as const;
const imageGuards = imageUploadGuards({
  scope: 'event-images',
  maxFiles: 10,
  maxFileSize: 5 * 1024 * 1024,
  maxFields: 5,
  ...IMAGE_QUOTA,
});

/** Usages d'une image : events (visuel, tableau des scores) et campagnes (visuel, cartes). */
const usageCount = {
  _count: {
    select: {
      eventCovers: true,
      eventScoreboards: true,
      campaignCovers: true,
      campaignMaps: true,
      campaignConfidentialMaps: true,
    },
  },
} as const;
type UsageCounts = {
  eventCovers: number;
  eventScoreboards: number;
  campaignCovers: number;
  campaignMaps: number;
  campaignConfidentialMaps: number;
};
const usedBy = (c: UsageCounts) =>
  c.eventCovers +
  c.eventScoreboards +
  c.campaignCovers +
  c.campaignMaps +
  c.campaignConfidentialMaps;

/** Erreur Prisma de clé étrangère (P2003) : image supprimée ou encore référencée. */
const isForeignKeyError = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003';

type ImageRow = {
  id: string;
  storageKey: string;
  name: string;
  width: number | null;
  height: number | null;
  createdAt: Date;
};
const presentImage = (img: ImageRow, usedBy = 0) => ({
  id: img.id,
  url: fileUrl(img.storageKey),
  name: img.name,
  width: img.width,
  height: img.height,
  createdAt: img.createdAt,
  usedBy,
});

eventsManagementRouter.get('/images', async (_req, res) => {
  const images = await prisma.eventImage.findMany({
    orderBy: { createdAt: 'desc' },
    include: usageCount,
  });
  res.json(images.map((img) => presentImage(img, usedBy(img._count))));
});

/** Envoi d'une ou plusieurs images (champ `files`) : toutes sont enregistrées dans la bibliothèque. */
eventsManagementRouter.post(
  '/images',
  imageGuards.limiter,
  imageGuards.upload,
  imageGuards.quota,
  async (req, res) => {
    const files = uploadedFiles(req);
    if (!files.length) throw badRequest('Aucune image envoyée.');
    const stored: { key: string; width: number; height: number; name: string }[] = [];
    try {
      for (const file of files)
        stored.push({
          ...(await storeEventImage(file.buffer)),
          name: imageName(file.originalname),
        });
      const created = await prisma.$transaction(
        stored.map((s) =>
          prisma.eventImage.create({
            data: {
              storageKey: s.key,
              name: s.name,
              width: s.width,
              height: s.height,
              uploadedById: req.user!.id,
            },
          }),
        ),
      );
      imageGuards.record(req.user!.id, created.length);
      await audit({
        action: 'event_image.uploaded',
        req,
        targetType: 'event_image',
        targetId: created.length === 1 ? created[0]!.id : undefined,
        metadata: {
          count: created.length,
          images: created.map((i) => ({ id: i.id, name: i.name })),
        },
      });
      res.status(201).json(created.map((img) => presentImage(img)));
    } catch (err) {
      await Promise.all(stored.map((s) => deleteFile(s.key)));
      throw err;
    }
  },
);

/**
 * Suppression d'une image de la bibliothèque, seulement si aucun event ni campagne ne l'utilise.
 * La base de données le garantit (clés étrangères ON DELETE RESTRICT), même si l'image est attribuée
 * pendant la suppression ; la vérification préalable sert seulement à donner un message précis.
 */
eventsManagementRouter.delete('/images/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const img = await prisma.eventImage.findUnique({ where: { id }, include: usageCount });
  if (!img) throw notFound('Image introuvable.');
  const inUse = (count: number) =>
    conflict(
      `Cette image est utilisée ${count > 1 ? `${count} fois` : 'par un event ou une campagne'} : retire-la d’abord.`,
      'IMAGE_IN_USE',
    );
  const used = usedBy(img._count);
  if (used) throw inUse(used);
  try {
    await prisma.eventImage.delete({ where: { id } });
  } catch (err) {
    if (isForeignKeyError(err)) throw inUse(1);
    throw err;
  }
  // Le fichier n'est effacé qu'une fois la ligne supprimée : plus rien ne peut y faire référence.
  await deleteFile(img.storageKey);
  await audit({
    action: 'event_image.deleted',
    req,
    targetType: 'event_image',
    targetId: id,
    metadata: { name: img.name },
  });
  res.status(204).end();
});

/** Vérifie que les images choisies existent (identifiants de la bibliothèque, null : aucune). */
async function assertImagesExist(ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((v): v is string => !!v))];
  if (!wanted.length) return;
  if ((await prisma.eventImage.count({ where: { id: { in: wanted } } })) !== wanted.length) {
    throw badRequest('Image introuvable dans la bibliothèque.');
  }
}

/** Image supprimée entre la vérification et l'enregistrement : refus explicite plutôt qu'une erreur 500. */
async function saveWithImages<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (err) {
    if (isForeignKeyError(err))
      throw badRequest('Une des images choisies vient d’être supprimée de la bibliothèque.');
    throw err;
  }
}

// --- Events -------------------------------------------------------------------------------------

const EventVideoInput = z.object({
  title: optionalText(120),
  url: httpUrl,
});
const EventDocumentInput = z.object({
  title: z.string().trim().min(1, 'Chaque document a besoin d’un titre.').max(120),
  url: httpUrl,
  membersOnly: z.boolean().default(true),
});

const EventFields = z.object({
  name: z.string().trim().min(2, 'Le nom est obligatoire.').max(120),
  description: optionalText(4000),
  startsAt: z.coerce.date({ error: 'Date invalide.' }),
  /** Vidéos du point de vue de l'admin, dans l'ordre d'affichage. */
  videos: z.array(EventVideoInput).max(20, '20 vidéos maximum.').default([]),
  documents: z.array(EventDocumentInput).max(50, '50 documents maximum.').default([]),
  /** Conclusion ; absente ou null : pas encore renseignée. */
  outcome: z
    .enum(['major_victory', 'minor_victory', 'draw', 'minor_defeat', 'major_defeat'])
    .nullish()
    .transform((v) => v ?? null),
  campaignId: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((v) => v || null),
  participantIds: z.array(z.string().min(1).max(40)).max(500).default([]),
  imageId: imageRef,
  scoreboardId: imageRef,
});
type EventInput = z.infer<typeof EventFields>;

async function checkEventRefs(body: EventInput) {
  if (body.campaignId && !(await prisma.campaign.findUnique({ where: { id: body.campaignId } }))) {
    throw badRequest('Campagne introuvable.');
  }
  const participantIds = [...new Set(body.participantIds)];
  if (participantIds.length) {
    const found = await prisma.user.count({
      where: { id: { in: participantIds }, status: { in: LISTED_STATUSES }, deletedAt: null },
    });
    if (found !== participantIds.length)
      throw badRequest('Un des participants n’est pas (ou plus) membre de la 501e.');
  }
  await assertImagesExist([body.imageId, body.scoreboardId]);
  return { participantIds };
}

const eventData = (body: EventInput, refs: Awaited<ReturnType<typeof checkEventRefs>>) => ({
  name: body.name,
  description: body.description,
  startsAt: body.startsAt,
  outcome: body.outcome,
  imageId: body.imageId,
  scoreboardId: body.scoreboardId,
});

/** Lignes EventLink : vidéos puis documents, chacun dans l'ordre saisi. */
const linkRows = (body: EventInput) => [
  ...body.videos.map((v, position) => ({
    kind: 'video' as const,
    title: v.title,
    url: v.url,
    membersOnly: false,
    position,
  })),
  ...body.documents.map((d, position) => ({
    kind: 'document' as const,
    title: d.title,
    url: d.url,
    membersOnly: d.membersOnly,
    position,
  })),
];

const presentManagedEvent = async (id: string) => {
  const e = await prisma.event.findUniqueOrThrow({
    where: { id },
    include: {
      ...eventSummaryInclude,
      scoreboard: imageSelect,
      links: { orderBy: [{ position: 'asc' }] },
      participants: {
        include: { user: { include: { rank: true, profile: { include: { customImage: true } } } } },
        orderBy: { user: { displayName: 'asc' } },
      },
    },
  });
  return {
    ...presentEventSummary(e),
    imageId: e.imageId,
    description: e.description,
    scoreboardUrl: e.scoreboard ? fileUrl(e.scoreboard.storageKey) : null,
    scoreboardId: e.scoreboardId,
    videos: e.links
      .filter((l) => l.kind === 'video')
      .map((v) => ({ id: v.id, title: v.title, url: v.url })),
    documents: e.links
      .filter((l) => l.kind === 'document')
      .map((d) => ({ id: d.id, title: d.title ?? 'Document', url: d.url, membersOnly: d.membersOnly })),
    participants: e.participants.map(({ user: u }) => ({
      id: u.id,
      displayName: u.displayName,
      avatarUrl: avatarOf(u),
      rank: presentRank(u.rank),
    })),
  };
};

eventsManagementRouter.get('/events', async (_req, res) => {
  const events = await prisma.event.findMany({
    orderBy: { startsAt: 'desc' },
    include: eventSummaryInclude,
  });
  res.json(events.map(presentEventSummary));
});

eventsManagementRouter.get('/events/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  if (!(await prisma.event.findUnique({ where: { id }, select: { id: true } })))
    throw notFound('Event introuvable.');
  res.json(await presentManagedEvent(id));
});

eventsManagementRouter.post('/events', async (req, res) => {
  const body = parse(EventFields, req.body);
  const refs = await checkEventRefs(body);
  const event = await saveWithImages(() =>
    prisma.$transaction(async (tx) => {
      const created = await tx.event.create({
        data: {
          ...eventData(body, refs),
          campaignId: body.campaignId,
          participants: { create: refs.participantIds.map((userId) => ({ userId })) },
          links: { create: linkRows(body) },
        },
      });
      if (body.campaignId) await renumberCampaign(tx, body.campaignId);
      return created;
    }),
  );
  await audit({
    action: 'event.created',
    req,
    targetType: 'event',
    targetId: event.id,
    metadata: { name: event.name },
  });
  res.status(201).json(await presentManagedEvent(event.id));
});

eventsManagementRouter.patch('/events/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const event = await prisma.event.findUnique({ where: { id } });
  if (!event) throw notFound('Event introuvable.');
  const body = parse(EventFields, req.body);
  const refs = await checkEventRefs(body);
  const movedCampaign = body.campaignId !== event.campaignId;
  await saveWithImages(() =>
    prisma.$transaction(async (tx) => {
      await tx.event.update({
        where: { id },
        data: {
          ...eventData(body, refs),
          campaignId: body.campaignId,
          ...(body.campaignId ? {} : { campaignPosition: null }),
        },
      });
      // La date a pu changer : la position dans la campagne se recalcule.
      if (body.campaignId) await renumberCampaign(tx, body.campaignId);
      if (movedCampaign && event.campaignId) await renumberCampaign(tx, event.campaignId);
      await tx.eventParticipant.deleteMany({
        where: { eventId: id, userId: { notIn: refs.participantIds } },
      });
      await tx.eventParticipant.createMany({
        data: refs.participantIds.map((userId) => ({ eventId: id, userId })),
        skipDuplicates: true,
      });
      await tx.eventLink.deleteMany({ where: { eventId: id } });
      await tx.eventLink.createMany({
        data: linkRows(body).map((l) => ({ ...l, eventId: id })),
      });
    }),
  );
  await audit({
    action: 'event.updated',
    req,
    targetType: 'event',
    targetId: id,
    metadata: { name: body.name },
  });
  res.json(await presentManagedEvent(id));
});

/** Suppression d'un event ; ses images restent dans la bibliothèque. */
eventsManagementRouter.delete('/events/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const event = await prisma.event.findUnique({ where: { id } });
  if (!event) throw notFound('Event introuvable.');
  await prisma.$transaction(async (tx) => {
    await tx.event.delete({ where: { id } });
    if (event.campaignId) await renumberCampaign(tx, event.campaignId);
  });
  await audit({
    action: 'event.deleted',
    req,
    targetType: 'event',
    targetId: id,
    metadata: { name: event.name },
  });
  res.status(204).end();
});

// --- Campagnes ----------------------------------------------------------------------------------

const CampaignDocumentInput = z.object({
  kind: z.enum(['report', 'strategy']),
  title: z.string().trim().min(1, 'Chaque document a besoin d’un titre.').max(120),
  url: httpUrl,
  membersOnly: z.boolean().default(true),
});

const CampaignFields = z.object({
  name: z.string().trim().min(2, 'Le nom est obligatoire.').max(120),
  description: optionalText(4000),
  status: z.enum(['ongoing', 'finished']).default('ongoing'),
  documents: z.array(CampaignDocumentInput).max(50).default([]),
  imageId: imageRef,
  mapId: imageRef,
  confidentialMapId: imageRef,
});

const presentManagedCampaign = async (id: string) => {
  const c = await prisma.campaign.findUniqueOrThrow({
    where: { id },
    include: campaignDetailInclude,
  });
  return {
    ...presentCampaignDetail(c, true),
    imageId: c.imageId,
    mapId: c.mapId,
    confidentialMapId: c.confidentialMapId,
    journal: c.journal.map(presentJournalEdition),
    documents: c.documents.map((d) => ({
      id: d.id,
      kind: d.kind,
      title: d.title,
      url: d.url,
      membersOnly: d.membersOnly,
    })),
  };
};

async function assertCampaignNameFree(name: string, id?: string) {
  const other = await prisma.campaign.findFirst({
    where: { name: { equals: name, mode: 'insensitive' }, NOT: id ? { id } : undefined },
  });
  if (other) throw conflict('Une campagne porte déjà ce nom.');
}

const documentRows = (docs: z.infer<typeof CampaignDocumentInput>[]) =>
  docs.map((d, position) => ({
    kind: d.kind,
    title: d.title,
    url: d.url,
    membersOnly: d.membersOnly,
    position,
  }));

eventsManagementRouter.get('/campaigns', async (_req, res) => {
  const campaigns = await prisma.campaign.findMany({
    include: campaignSummaryInclude,
    orderBy: [{ status: 'asc' }, { name: 'asc' }],
  });
  res.json(campaigns.map(presentCampaignSummary));
});

eventsManagementRouter.get('/campaigns/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  if (!(await prisma.campaign.findUnique({ where: { id }, select: { id: true } })))
    throw notFound('Campagne introuvable.');
  res.json(await presentManagedCampaign(id));
});

eventsManagementRouter.post('/campaigns', async (req, res) => {
  const body = parse(CampaignFields, req.body);
  await assertCampaignNameFree(body.name);
  await assertImagesExist([body.imageId, body.mapId, body.confidentialMapId]);
  const campaign = await saveWithImages(() =>
    prisma.campaign.create({
      data: {
        name: body.name,
        description: body.description,
        status: body.status,
        imageId: body.imageId,
        mapId: body.mapId,
        confidentialMapId: body.confidentialMapId,
        documents: { create: documentRows(body.documents) },
      },
    }),
  );
  await audit({
    action: 'campaign.created',
    req,
    targetType: 'campaign',
    targetId: campaign.id,
    metadata: { name: campaign.name },
  });
  res.status(201).json(await presentManagedCampaign(campaign.id));
});

eventsManagementRouter.patch('/campaigns/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  if (!(await prisma.campaign.findUnique({ where: { id }, select: { id: true } })))
    throw notFound('Campagne introuvable.');
  const body = parse(CampaignFields, req.body);
  await assertCampaignNameFree(body.name, id);
  await assertImagesExist([body.imageId, body.mapId, body.confidentialMapId]);
  await saveWithImages(() =>
    prisma.$transaction([
      prisma.campaign.update({
        where: { id },
        data: {
          name: body.name,
          description: body.description,
          status: body.status,
          imageId: body.imageId,
          mapId: body.mapId,
          confidentialMapId: body.confidentialMapId,
        },
      }),
      prisma.campaignDocument.deleteMany({ where: { campaignId: id } }),
      prisma.campaignDocument.createMany({
        data: documentRows(body.documents).map((d) => ({ ...d, campaignId: id })),
      }),
    ]),
  );
  await audit({
    action: 'campaign.updated',
    req,
    targetType: 'campaign',
    targetId: id,
    metadata: { name: body.name },
  });
  res.json(await presentManagedCampaign(id));
});

/**
 * Suppression d'une campagne : ses events deviennent standalone, ses images restent dans la bibliothèque.
 * Les éditions de son journal (stockage dédié) sont supprimées avec elle, fichiers compris.
 */
eventsManagementRouter.delete('/campaigns/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: { journal: { select: { storageKey: true } } },
  });
  if (!campaign) throw notFound('Campagne introuvable.');
  await prisma.$transaction([
    prisma.event.updateMany({
      where: { campaignId: id },
      data: { campaignId: null, campaignPosition: null },
    }),
    prisma.campaign.delete({ where: { id } }),
  ]);
  await deleteFilesQuietly(campaign.journal.map((j) => j.storageKey), logFileError);
  await audit({
    action: 'campaign.deleted',
    req,
    targetType: 'campaign',
    targetId: id,
    metadata: { name: campaign.name },
  });
  res.status(204).end();
});

// --- Journal des campagnes ----------------------------------------------------------------------

/** Une image par édition (champ `files`), 10 Mo maximum ; mêmes quotas horaires que la bibliothèque. */
const journalGuards = imageUploadGuards({
  scope: 'campaign-journal',
  maxFiles: 1,
  maxFileSize: 10 * 1024 * 1024,
  maxFields: 5,
  ...IMAGE_QUOTA,
});

/** Fichier du journal resté sur le disque : journalisé, sans faire échouer la requête. */
function logFileError(err: Error, key: string) {
  logger.warn({ err, key }, 'Fichier du journal de campagne non supprimé');
}

/** Champs texte d'une édition (envoyés en multipart avec l'image). */
const JournalFields = z.object({
  title: z.string().trim().min(1, 'Le titre est obligatoire.').max(120, '120 caractères maximum.'),
  description: optionalText(2000),
  publishedOn: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de parution invalide.')
    .transform((v) => new Date(`${v}T00:00:00.000Z`))
    .refine((d) => !Number.isNaN(d.getTime()), 'Date de parution invalide.'),
});

async function findCampaignOr404(id: string) {
  const campaign = await prisma.campaign.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!campaign) throw notFound('Campagne introuvable.');
  return campaign;
}

async function findEditionOr404(campaignId: string, editionId: string) {
  const edition = await prisma.campaignJournal.findFirst({ where: { id: editionId, campaignId } });
  if (!edition) throw notFound('Édition du journal introuvable.');
  return edition;
}

eventsManagementRouter.get('/campaigns/:id/journal', async (req, res) => {
  const id = parse(idParam, req.params.id);
  await findCampaignOr404(id);
  const editions = await prisma.campaignJournal.findMany({
    where: { campaignId: id },
    orderBy: journalOrder,
  });
  res.json(editions.map(presentJournalEdition));
});

/** Nouvelle édition : image obligatoire. */
eventsManagementRouter.post(
  '/campaigns/:id/journal',
  journalGuards.limiter,
  journalGuards.upload,
  journalGuards.quota,
  async (req, res) => {
    const id = parse(idParam, req.params.id);
    const campaign = await findCampaignOr404(id);
    const body = parse(JournalFields, req.body);
    const [file] = uploadedFiles(req);
    if (!file) throw badRequest('L’image de l’édition est obligatoire.');
    const stored = await storeJournalImage(file.buffer);
    let edition;
    try {
      edition = await prisma.campaignJournal.create({
        data: {
          campaignId: id,
          title: body.title,
          description: body.description,
          publishedOn: body.publishedOn,
          storageKey: stored.key,
          width: stored.width,
          height: stored.height,
        },
      });
    } catch (err) {
      await deleteFile(stored.key);
      throw err;
    }
    journalGuards.record(req.user!.id, 1);
    await audit({
      action: 'campaign_journal.created',
      req,
      targetType: 'campaign',
      targetId: id,
      metadata: { campaign: campaign.name, editionId: edition.id, title: edition.title },
    });
    res.status(201).json(presentJournalEdition(edition));
  },
);

/** Modification d'une édition ; l'image n'est remplacée que si une nouvelle est envoyée. */
eventsManagementRouter.patch(
  '/campaigns/:id/journal/:editionId',
  journalGuards.limiter,
  journalGuards.upload,
  journalGuards.quota,
  async (req, res) => {
    const id = parse(idParam, req.params.id);
    const editionId = parse(idParam, req.params.editionId);
    const campaign = await findCampaignOr404(id);
    const previous = await findEditionOr404(id, editionId);
    const body = parse(JournalFields, req.body);
    const [file] = uploadedFiles(req);
    const stored = file ? await storeJournalImage(file.buffer) : null;
    let edition;
    try {
      edition = await prisma.campaignJournal.update({
        where: { id: editionId },
        data: {
          title: body.title,
          description: body.description,
          publishedOn: body.publishedOn,
          ...(stored ? { storageKey: stored.key, width: stored.width, height: stored.height } : {}),
        },
      });
    } catch (err) {
      if (stored) await deleteFile(stored.key);
      throw err;
    }
    // L'ancienne image n'est effacée qu'une fois la ligne mise à jour.
    if (stored) {
      journalGuards.record(req.user!.id, 1);
      await deleteFilesQuietly([previous.storageKey], logFileError);
    }
    await audit({
      action: 'campaign_journal.updated',
      req,
      targetType: 'campaign',
      targetId: id,
      metadata: { campaign: campaign.name, editionId, title: edition.title, imageReplaced: !!stored },
    });
    res.json(presentJournalEdition(edition));
  },
);

eventsManagementRouter.delete('/campaigns/:id/journal/:editionId', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const editionId = parse(idParam, req.params.editionId);
  const campaign = await findCampaignOr404(id);
  const edition = await findEditionOr404(id, editionId);
  await prisma.campaignJournal.delete({ where: { id: editionId } });
  await deleteFilesQuietly([edition.storageKey], logFileError);
  await audit({
    action: 'campaign_journal.deleted',
    req,
    targetType: 'campaign',
    targetId: id,
    metadata: { campaign: campaign.name, editionId, title: edition.title },
  });
  res.status(204).end();
});
