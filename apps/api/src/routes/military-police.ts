import { Prisma, type MilitaryRecordKind, type MilitaryRecordStatus } from '@prisma/client';
import { Router, type Request, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { discord } from '../discord/index.js';
import { DiscordError, type DiscordReadMessage, type DiscordRole, type GuildMemberInfo } from '../discord/types.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { imageName, imageUploadGuards, uploadedFiles } from '../lib/image-upload.js';
import { logger } from '../lib/logger.js';
import {
  avatarOf,
  companyOf,
  loadCompanyIndex,
  memberInclude,
  presentMemberDetail,
  presentRank,
} from '../lib/presenters.js';
import { deleteFilesQuietly, fileUrl, storeMilitaryScreenshot } from '../lib/storage.js';
import { discordIdParam, ensureMemberFromDiscord, searchUnregisteredMembers } from '../lib/unregistered-members.js';
import { optionalText, optionalUrl, poleDocumentsRouter } from '../lib/pole-documents.js';
import { parse } from '../lib/validate.js';
import { LISTED_STATUSES } from '../lib/member-status.js';

/**
 * Police militaire (/api/gestion/police-militaire, requireMember + requirePoleAccess dans management.ts) :
 * documents d'organisation du pôle, dossiers militaires des soldats et fiche d'analyse d'un membre
 * (dossier, médailles, grades, pseudo et rôles Discord en lecture seule). Chaque entrée du dossier est
 * une affaire avec son fil de messages et de captures d'écran, rédigés sur le site ou importés de Discord.
 */
export const militaryPoliceRouter = Router();

const POLE = 'police-militaire';
const idParam = z.string().min(1).max(40);

// --- Documents du pôle ----------------------------------------------------------------------------

militaryPoliceRouter.use('/documents', poleDocumentsRouter(POLE));

// --- Dossiers militaires --------------------------------------------------------------------------

const RECORD_KINDS: MilitaryRecordKind[] = ['note', 'warning', 'sanction'];
const RECORD_STATUSES: MilitaryRecordStatus[] = ['open', 'closed'];
const emptyCounts = (): Record<MilitaryRecordKind, number> => ({ note: 0, warning: 0, sanction: 0 });

/**
 * Soldats ayant un dossier : membres actuels, et anciens membres dont le dossier contient des entrées,
 * y compris après la suppression de leur compte (fiche d'archive, `deletedAt` renseigné).
 */
const soldierWhere = (): Prisma.UserWhereInput => ({
  OR: [{ deletedAt: null, status: { in: LISTED_STATUSES } }, { militaryRecord: { some: {} } }],
});

militaryPoliceRouter.get('/dossiers', async (_req, res) => {
  const [users, companies] = await Promise.all([
    prisma.user.findMany({
      where: soldierWhere(),
      include: {
        rank: true,
        profile: { include: { customImage: true } },
        militaryRecord: { select: { kind: true, status: true, occurredAt: true } },
      },
      orderBy: { displayName: 'asc' },
    }),
    loadCompanyIndex(),
  ]);
  res.json(
    users.map((u) => {
      // Seules les affaires closes comptent dans le bilan ; les affaires en cours sont signalées à part.
      const counts = emptyCounts();
      let open = 0;
      let lastEntryAt: Date | null = null;
      for (const e of u.militaryRecord) {
        if (e.status === 'open') open++;
        else counts[e.kind]++;
        if (!lastEntryAt || e.occurredAt > lastEntryAt) lastEntryAt = e.occurredAt;
      }
      return {
        id: u.id,
        displayName: u.displayName,
        avatarUrl: avatarOf(u),
        rank: presentRank(u.rank),
        company: companyOf(u.discordRoleIds, u.rank, companies),
        active: u.status === 'member' || u.status === 'admin',
        accountDeleted: u.deletedAt !== null,
        unregistered: u.unclaimed,
        joinedAt: u.joinedAt,
        leftAt: u.leftAt,
        counts,
        open,
        total: u.militaryRecord.length,
        lastEntryAt,
      };
    }),
  );
});

const authorSelect = { select: { id: true, displayName: true } } as const;

const messageInclude = {
  author: authorSelect,
  attachments: { orderBy: { position: 'asc' } },
} as const satisfies Prisma.MilitaryRecordMessageInclude;
type MessageWithDetails = Prisma.MilitaryRecordMessageGetPayload<{ include: typeof messageInclude }>;

const entryInclude = {
  author: authorSelect,
  messages: { include: messageInclude, orderBy: [{ postedAt: 'asc' }, { createdAt: 'asc' }] },
} as const satisfies Prisma.MilitaryRecordEntryInclude;
type EntryWithDetails = Prisma.MilitaryRecordEntryGetPayload<{ include: typeof entryInclude }>;

/** Lien vers le message Discord d'origine (serveur configuré uniquement). */
const discordMessageUrl = (m: { discordChannelId: string | null; discordMessageId: string | null }) =>
  config.DISCORD_GUILD_ID && m.discordChannelId && m.discordMessageId
    ? `https://discord.com/channels/${config.DISCORD_GUILD_ID}/${m.discordChannelId}/${m.discordMessageId}`
    : null;

const presentMessage = (m: MessageWithDetails) => ({
  id: m.id,
  body: m.body,
  postedAt: m.postedAt,
  createdAt: m.createdAt,
  updatedAt: m.updatedAt,
  author: m.author,
  /** Nom affiché : compte du site, sinon pseudo Discord au moment de l'import. */
  authorName: m.author?.displayName ?? m.authorName,
  source: m.discordMessageId ? ('discord' as const) : ('site' as const),
  discordUrl: discordMessageUrl(m),
  attachments: m.attachments.map((a) => ({ id: a.id, url: fileUrl(a.storageKey), name: a.name, width: a.width, height: a.height })),
});

const presentEntry = (e: EntryWithDetails) => ({
  id: e.id,
  kind: e.kind,
  status: e.status,
  title: e.title,
  body: e.body,
  url: e.url,
  occurredAt: e.occurredAt,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
  author: e.author,
  messages: e.messages.map(presentMessage),
});

/**
 * Pseudo et rôles Discord, lus en direct (lecture seule : le bot ne modifie ni pseudo ni rôles).
 * Discord indisponible : repli sur la copie locale de la dernière synchronisation.
 */
async function discordProfile(user: { discordId: string; displayName: string; discordRoleIds: string[]; rolesSyncedAt: Date | null }) {
  let info: GuildMemberInfo | null = null;
  let roles: DiscordRole[] = [];
  let live = true;
  try {
    [info, roles] = await Promise.all([discord().getMember(user.discordId), discord().listRoles()]);
  } catch (err) {
    live = false;
    logger.warn({ err: (err as Error).message }, 'Police militaire : Discord indisponible, repli sur la copie locale');
  }
  const roleIds = live ? (info?.roles ?? []) : user.discordRoleIds;
  const byId = new Map(roles.map((r) => [r.id, r]));
  return {
    live,
    onServer: live ? info !== null : null,
    nickname: (live ? info?.displayName : null) ?? user.displayName,
    syncedAt: user.rolesSyncedAt,
    roles: roleIds
      .map((id) => {
        const r = byId.get(id);
        return { id, name: r?.name ?? null, color: r?.color ?? 0, position: r?.position ?? -1 };
      })
      .sort((a, b) => b.position - a.position)
      .map(({ position: _, ...r }) => r),
  };
}

/**
 * Membres du serveur Discord qui ne se sont jamais connectés au site : la PM peut leur ouvrir un dossier.
 * La fiche (strict minimum Discord, masquée au public) n'est créée qu'à l'ouverture du dossier.
 */
militaryPoliceRouter.get('/discord-members/search', async (req, res) => {
  const q = parse(z.string().trim().max(60).default(''), req.query.q);
  res.json(await searchUnregisteredMembers(q));
});

militaryPoliceRouter.post('/discord-members/:discordId', async (req, res) => {
  const discordId = parse(discordIdParam, req.params.discordId);
  const user = await ensureMemberFromDiscord(discordId, req);
  res.status(201).json({ id: user.id });
});

militaryPoliceRouter.get('/dossiers/:id', async (req, res) => {
  const id = parse(idParam, req.params.id);
  const user = await prisma.user.findFirst({
    where: { id, ...soldierWhere() },
    include: {
      ...memberInclude,
      militaryRecord: { include: entryInclude, orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }] },
      promotions: { include: { fromRank: true, toRank: true }, orderBy: { promotedAt: 'desc' } },
      awards: { ...memberInclude.awards, include: { medal: true, awardedBy: authorSelect } },
      _count: { select: { eventsAttended: true } },
    },
  });
  if (!user) throw notFound('Dossier introuvable.');
  const [companies, discordInfo, revokedAwards] = await Promise.all([
    loadCompanyIndex(),
    discordProfile(user),
    prisma.medalAward.count({ where: { userId: id, revokedAt: { not: null } } }),
  ]);
  const detail = presentMemberDetail(user, companies);
  await audit({ action: 'military_record.viewed', req, targetType: 'user', targetId: id });
  res.json({
    member: {
      ...detail,
      awards: user.awards.map((a, i) => ({ ...detail.awards[i]!, awardedBy: a.awardedBy })),
      fullName: user.displayName,
      discordId: user.discordId,
      active: user.status === 'member' || user.status === 'admin',
      accountDeleted: user.deletedAt !== null,
      unregistered: user.unclaimed,
      leftAt: user.leftAt,
      lastSeenAt: user.lastSeenAt,
      eventsCount: user._count.eventsAttended,
      revokedAwardsCount: revokedAwards,
    },
    promotions: user.promotions.map((p) => ({
      id: p.id,
      from: presentRank(p.fromRank),
      to: presentRank(p.toRank),
      promotedAt: p.promotedAt,
    })),
    discord: discordInfo,
    entries: user.militaryRecord.map(presentEntry),
  });
});

const EntryBody = z.object({
  kind: z.enum(RECORD_KINDS as [MilitaryRecordKind, ...MilitaryRecordKind[]]),
  status: z.enum(RECORD_STATUSES as [MilitaryRecordStatus, ...MilitaryRecordStatus[]]),
  title: z.string().trim().min(3, 'Le titre est obligatoire (3 caractères minimum).').max(120, '120 caractères maximum.'),
  body: optionalText(4000),
  url: optionalUrl,
  occurredAt: z.coerce.date().refine((d) => !Number.isNaN(d.getTime()), 'Date invalide.'),
});

/** Personne ne tient son propre dossier : l'entrée doit être rédigée par un autre membre du pôle. */
function assertNotOwnRecord(req: Request, userId: string) {
  if (req.user!.id === userId) throw forbidden('Tu ne peux pas modifier ton propre dossier militaire.', 'OWN_RECORD');
}

/** Nouvelle affaire : en cours par défaut (fil d'enquête), ou close d'emblée pour une simple inscription. */
militaryPoliceRouter.post('/dossiers/:id/entries', async (req, res) => {
  const userId = parse(idParam, req.params.id);
  const body = parse(EntryBody.partial({ status: true }), req.body);
  assertNotOwnRecord(req, userId);
  const user = await prisma.user.findFirst({ where: { id: userId, ...soldierWhere() }, select: { id: true, displayName: true } });
  if (!user) throw notFound('Membre introuvable.');
  const entry = await prisma.militaryRecordEntry.create({
    data: { ...body, status: body.status ?? 'open', userId, authorId: req.user!.id },
    include: entryInclude,
  });
  await audit({
    action: 'military_record.created',
    req,
    targetType: 'user',
    targetId: userId,
    metadata: { entryId: entry.id, kind: entry.kind, status: entry.status, title: entry.title, member: user.displayName },
  });
  res.status(201).json(presentEntry(entry));
});

/** Affaire du paramètre `:id`, que l'utilisateur a le droit de modifier (pas son propre dossier). */
async function findEntry(req: Request) {
  const id = parse(idParam, req.params.id);
  const entry = await prisma.militaryRecordEntry.findUnique({ where: { id }, include: { user: { select: { displayName: true } } } });
  if (!entry) throw notFound('Entrée introuvable.');
  assertNotOwnRecord(req, entry.userId);
  return entry;
}
type FoundEntry = Awaited<ReturnType<typeof findEntry>>;

/** Vérifie l'affaire avant la lecture des fichiers envoyés (refus sans charger les images en mémoire). */
const loadEntry: RequestHandler = async (req, res, next) => {
  try {
    res.locals.entry = await findEntry(req);
    next();
  } catch (err) {
    next(err);
  }
};

militaryPoliceRouter.patch('/entries/:id', async (req, res) => {
  const body = parse(EntryBody.partial(), req.body);
  const before = await findEntry(req);
  const entry = await prisma.militaryRecordEntry.update({ where: { id: before.id }, data: body, include: entryInclude });
  await audit({
    action: before.status === 'open' && entry.status === 'closed' ? 'military_record.closed' : 'military_record.updated',
    req,
    targetType: 'user',
    targetId: before.userId,
    metadata: { entryId: entry.id, kind: entry.kind, status: entry.status, title: entry.title, member: before.user.displayName },
  });
  res.json(presentEntry(entry));
});

const removeFiles = (keys: string[]) =>
  deleteFilesQuietly(keys, (err, key) => logger.error({ err: err.message, key }, 'Police militaire : suppression de fichier impossible'));

militaryPoliceRouter.delete('/entries/:id', async (req, res) => {
  const entry = await findEntry(req);
  const files = await prisma.militaryRecordAttachment.findMany({ where: { message: { entryId: entry.id } }, select: { storageKey: true } });
  await prisma.militaryRecordEntry.delete({ where: { id: entry.id } });
  await removeFiles(files.map((f) => f.storageKey));
  await audit({
    action: 'military_record.deleted',
    req,
    targetType: 'user',
    targetId: entry.userId,
    metadata: { entryId: entry.id, kind: entry.kind, title: entry.title, member: entry.user.displayName, attachments: files.length },
  });
  res.status(204).end();
});

// --- Fil d'une affaire : messages et captures d'écran ---------------------------------------------

/** Captures d'écran : 10 par message (8 Mo chacune), 60 envois et 150 images par heure et par membre. */
export const SCREENSHOT_QUOTA = { requestsPerHour: 60, imagesPerHour: 150 } as const;
const screenshotGuards = imageUploadGuards({
  scope: 'mp-screenshots',
  maxFiles: 10,
  maxFileSize: 8 * 1024 * 1024,
  maxFields: 2,
  ...SCREENSHOT_QUOTA,
});

/** Enregistre les captures (dans l'ordre) ; en cas d'échec, les fichiers déjà écrits sont supprimés. */
async function storeScreenshots(files: { data: Buffer; name: string }[]) {
  const stored: { storageKey: string; name: string; width: number; height: number; position: number }[] = [];
  try {
    for (const [position, f] of files.entries()) {
      const s = await storeMilitaryScreenshot(f.data);
      stored.push({ storageKey: s.key, name: f.name, width: s.width, height: s.height, position });
    }
    return stored;
  } catch (err) {
    await removeFiles(stored.map((s) => s.storageKey));
    throw err;
  }
}

/** Nouveau message dans le fil (multipart : texte `body` et captures `files`, au moins l'un des deux). */
militaryPoliceRouter.post(
  '/entries/:id/messages',
  screenshotGuards.limiter,
  loadEntry,
  screenshotGuards.upload,
  screenshotGuards.quota,
  async (req, res) => {
    const entry = res.locals.entry as FoundEntry;
    const { body } = parse(z.object({ body: optionalText(4000) }), req.body);
    const files = uploadedFiles(req);
    if (!body && !files.length) throw badRequest('Message vide : écris un texte ou joins une capture d’écran.');
    const attachments = await storeScreenshots(files.map((f) => ({ data: f.buffer, name: imageName(f.originalname) })));
    let message: MessageWithDetails;
    try {
      message = await prisma.militaryRecordMessage.create({
        data: { entryId: entry.id, authorId: req.user!.id, authorName: req.user!.displayName, body, attachments: { create: attachments } },
        include: messageInclude,
      });
    } catch (err) {
      await removeFiles(attachments.map((a) => a.storageKey));
      throw err;
    }
    screenshotGuards.record(req.user!.id, attachments.length);
    await audit({
      action: 'military_record.message_posted',
      req,
      targetType: 'user',
      targetId: entry.userId,
      metadata: { entryId: entry.id, messageId: message.id, attachments: attachments.length, member: entry.user.displayName },
    });
    res.status(201).json(presentMessage(message));
  },
);

/** Message du paramètre `:id` et son affaire (pas son propre dossier). */
async function findMessage(req: Request) {
  const id = parse(idParam, req.params.id);
  const message = await prisma.militaryRecordMessage.findUnique({
    where: { id },
    include: { attachments: { select: { storageKey: true } }, entry: { include: { user: { select: { displayName: true } } } } },
  });
  if (!message) throw notFound('Message introuvable.');
  assertNotOwnRecord(req, message.entry.userId);
  return message;
}

/** Seul l'auteur corrige le texte de son message ; un message importé de Discord reste tel quel (pièce du dossier). */
militaryPoliceRouter.patch('/messages/:id', async (req, res) => {
  const { body } = parse(z.object({ body: optionalText(4000) }), req.body);
  const before = await findMessage(req);
  if (before.discordMessageId) throw forbidden('Un message importé de Discord ne se modifie pas.', 'IMPORTED_MESSAGE');
  if (before.authorId !== req.user!.id) throw forbidden('Seul l’auteur peut modifier son message.', 'NOT_AUTHOR');
  if (!body && !before.attachments.length) throw badRequest('Message vide : écris un texte ou supprime le message.');
  const message = await prisma.militaryRecordMessage.update({ where: { id: before.id }, data: { body }, include: messageInclude });
  await audit({
    action: 'military_record.message_updated',
    req,
    targetType: 'user',
    targetId: before.entry.userId,
    metadata: { entryId: before.entryId, messageId: before.id, member: before.entry.user.displayName },
  });
  res.json(presentMessage(message));
});

/** Suppression : l'auteur pour ses messages, tout membre du pôle pour un message importé (tri d'un import). */
militaryPoliceRouter.delete('/messages/:id', async (req, res) => {
  const message = await findMessage(req);
  if (!message.discordMessageId && message.authorId !== req.user!.id) {
    throw forbidden('Seul l’auteur peut supprimer son message.', 'NOT_AUTHOR');
  }
  await prisma.militaryRecordMessage.delete({ where: { id: message.id } });
  await removeFiles(message.attachments.map((a) => a.storageKey));
  await audit({
    action: 'military_record.message_deleted',
    req,
    targetType: 'user',
    targetId: message.entry.userId,
    metadata: {
      entryId: message.entryId,
      messageId: message.id,
      source: message.discordMessageId ? 'discord' : 'site',
      attachments: message.attachments.length,
      member: message.entry.user.displayName,
    },
  });
  res.status(204).end();
});

// --- Import d'un fil ou d'un message Discord ------------------------------------------------------

/** « Copier le lien » d'un salon, d'un fil ou d'un message (discord.com, ptb, canary, discordapp.com). */
const DISCORD_LINK = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d{5,25})\/(\d{5,25})(?:\/(\d{5,25}))?\/?$/;
/** Au plus 500 messages lus et 60 images téléchargées (10 Mo chacune) par import. */
export const DISCORD_IMPORT_LIMITS = { messages: 500, images: 60, imageBytes: 10 * 1024 * 1024, perHour: 20 } as const;
const IMPORTABLE_IMAGE = /\.(png|jpe?g|webp)$/i;

const importLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: DISCORD_IMPORT_LIMITS.perHour,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `mp-discord-import:${req.user!.id}`,
  handler: (_req, _res, next) => next(new HttpError(429, 'RATE_LIMIT', 'Trop d’imports Discord en une heure. Réessaie plus tard.')),
});

/** Erreur de lecture Discord traduite pour la PM (permissions du bot, lien) ; toute autre erreur est une panne. */
function importError(err: unknown) {
  if (err instanceof DiscordError && err.status === 403) {
    return badRequest('Le bot n’a pas accès à ce salon : donne-lui « Voir le salon » et « Voir l’historique des messages ».');
  }
  if (err instanceof DiscordError && (err.status === 400 || err.status === 404)) return badRequest(err.message);
  logger.warn({ err: (err as Error).message }, 'Police militaire : import Discord impossible');
  return new HttpError(502, 'DISCORD_UNAVAILABLE', 'Discord injoignable pour le moment. Réessaie dans quelques minutes.');
}

/**
 * Verse dans le fil d'une affaire les messages d'un fil/salon Discord (lien du fil) ou un seul message
 * (lien du message). Les captures sont téléchargées et stockées sur le site (les liens Discord expirent).
 * Un nouvel import du même fil n'ajoute que les messages pas encore importés dans cette affaire.
 */
militaryPoliceRouter.post('/entries/:id/import-discord', importLimiter, async (req, res) => {
  const entry = await findEntry(req);
  const { url } = parse(z.object({ url: z.string().trim().max(300) }), req.body);
  const match = DISCORD_LINK.exec(url);
  if (!match) throw badRequest('Lien Discord invalide : fais clic droit sur le fil ou le message, puis « Copier le lien ».');
  const link = { guildId: match[1]!, channelId: match[2]!, messageId: match[3] ?? null };

  let read: DiscordReadMessage[];
  try {
    read = await discord().readMessages(link, DISCORD_IMPORT_LIMITS.messages);
  } catch (err) {
    throw importError(err);
  }

  const known = new Set(
    (
      await prisma.militaryRecordMessage.findMany({
        where: { entryId: entry.id, discordMessageId: { in: read.map((m) => m.id) } },
        select: { discordMessageId: true },
      })
    ).map((m) => m.discordMessageId),
  );
  const fresh = read.filter((m) => !known.has(m.id));
  const authors = await prisma.user.findMany({
    where: { discordId: { in: [...new Set(fresh.map((m) => m.authorId))] } },
    select: { id: true, discordId: true, displayName: true },
  });
  const byDiscordId = new Map(authors.map((u) => [u.discordId, u]));

  let imageBudget = DISCORD_IMPORT_LIMITS.images;
  const skipped = { empty: 0, attachments: 0 };
  const created: MessageWithDetails[] = [];
  for (const m of fresh) {
    const images: { data: Buffer; name: string }[] = [];
    const notImported: string[] = [];
    for (const a of m.attachments) {
      const isImage = a.contentType ? /^image\/(png|jpeg|webp)$/.test(a.contentType) : IMPORTABLE_IMAGE.test(a.name);
      if (!isImage || a.size > DISCORD_IMPORT_LIMITS.imageBytes || imageBudget <= 0) {
        notImported.push(a.name);
        continue;
      }
      try {
        images.push({ data: await discord().downloadAttachment(a.url, DISCORD_IMPORT_LIMITS.imageBytes), name: imageName(a.name, { latin1: false }) });
        imageBudget--;
      } catch (err) {
        logger.warn({ err: (err as Error).message, messageId: m.id }, 'Police militaire : pièce jointe Discord non importée');
        notImported.push(a.name);
      }
    }
    skipped.attachments += notImported.length;
    const text = [m.content.trim(), notImported.length ? `[Pièce jointe non importée : ${notImported.join(', ')}]` : '']
      .filter(Boolean)
      .join('\n')
      .slice(0, 4000);
    if (!text && !images.length) {
      // Texte vide sans pièce jointe : message système, ou intent « Message Content » désactivé.
      skipped.empty++;
      continue;
    }

    let attachments: Awaited<ReturnType<typeof storeScreenshots>>;
    try {
      attachments = await storeScreenshots(images);
    } catch {
      // Image illisible ou format refusé : le message est versé sans elle, avec une mention.
      skipped.attachments += images.length;
      attachments = [];
    }
    const author = byDiscordId.get(m.authorId);
    try {
      created.push(
        await prisma.militaryRecordMessage.create({
          data: {
            entryId: entry.id,
            authorId: author?.id ?? null,
            authorName: (author?.displayName ?? m.authorName).slice(0, 100),
            body: text || null,
            discordMessageId: m.id,
            discordChannelId: m.channelId,
            postedAt: m.postedAt,
            attachments: { create: attachments },
          },
          include: messageInclude,
        }),
      );
    } catch (err) {
      await removeFiles(attachments.map((a) => a.storageKey));
      // Import simultané du même message : déjà versé, on passe au suivant.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
      throw err;
    }
  }

  await audit({
    action: 'military_record.discord_imported',
    req,
    targetType: 'user',
    targetId: entry.userId,
    metadata: {
      entryId: entry.id,
      channelId: link.channelId,
      messageId: link.messageId,
      imported: created.length,
      attachments: created.reduce((n, m) => n + m.attachments.length, 0),
      member: entry.user.displayName,
    },
  });
  res.status(created.length ? 201 : 200).json({
    imported: created.length,
    alreadyImported: known.size,
    skippedEmpty: skipped.empty,
    skippedAttachments: skipped.attachments,
    messages: created.map(presentMessage),
  });
});
