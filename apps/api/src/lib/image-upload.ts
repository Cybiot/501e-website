import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { HttpError } from './errors.js';

const HOUR = 60 * 60 * 1000;

export interface ImageUploadOptions {
  /** Préfixe des clés de limitation (une enveloppe par fonctionnalité). */
  scope: string;
  /** Images par requête (champ `files`). */
  maxFiles: number;
  /** Taille maximale d'un fichier, en octets. */
  maxFileSize: number;
  /** Champs texte acceptés en plus des fichiers. */
  maxFields: number;
  requestsPerHour: number;
  imagesPerHour: number;
}

/**
 * Garde-fous d'un envoi d'images par des membres, à enchaîner dans cet ordre :
 * `limiter` (requêtes par heure, vérifié avant que multer ne lise les fichiers en mémoire),
 * `upload` (multer, champ `files`), puis `quota` (images par heure). Après l'enregistrement,
 * `record(userId, n)` décompte les images acceptées. Quota en mémoire : suffisant pour l'instance
 * unique de l'API, comme les autres verrous du projet.
 */
export function imageUploadGuards(opts: ImageUploadOptions) {
  const upload = multer({
    storage: multer.memoryStorage(),
    // Seuls le champ `files` et quelques champs texte sont attendus : on borne aussi le découpage.
    limits: {
      fileSize: opts.maxFileSize,
      files: opts.maxFiles,
      fields: opts.maxFields,
      parts: opts.maxFiles + opts.maxFields,
    },
  }).array('files', opts.maxFiles);

  const limiter = rateLimit({
    windowMs: HOUR,
    limit: opts.requestsPerHour,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `${opts.scope}:${req.user!.id}`,
    handler: (_req, _res, next) =>
      next(new HttpError(429, 'RATE_LIMIT', 'Trop d’envois d’images en une heure. Réessaie plus tard.')),
  });

  const uploadsByUser = new Map<string, number[]>();
  const recentUploads = (userId: string) => {
    const since = Date.now() - HOUR;
    const recent = (uploadsByUser.get(userId) ?? []).filter((t) => t > since);
    if (recent.length) uploadsByUser.set(userId, recent);
    else uploadsByUser.delete(userId);
    return recent;
  };

  /** Refuse l'envoi si le quota horaire d'images du membre serait dépassé. */
  const quota: RequestHandler = (req, _res, next) => {
    const count = ((req.files as Express.Multer.File[] | undefined) ?? []).length;
    const used = recentUploads(req.user!.id).length;
    if (used + count > opts.imagesPerHour) {
      const left = Math.max(0, opts.imagesPerHour - used);
      return next(
        new HttpError(
          429,
          'IMAGE_QUOTA',
          `Quota d’envoi atteint (${opts.imagesPerHour} images par heure)${left ? ` : encore ${left} possible(s) pour le moment` : ''}.`,
        ),
      );
    }
    next();
  };

  const record = (userId: string, count: number) =>
    uploadsByUser.set(userId, [...recentUploads(userId), ...Array<number>(count).fill(Date.now())]);

  return { limiter, upload, quota, record };
}

/** Fichiers reçus par multer (champ `files`). */
export const uploadedFiles = (req: { files?: unknown }) => (req.files as Express.Multer.File[] | undefined) ?? [];

/** Nom lisible à partir du nom de fichier envoyé (sans extension ni caractères de contrôle). */
export function imageName(original: string, { latin1 = true } = {}) {
  // multer décode le nom de fichier en latin1 : on le relit en UTF-8.
  const utf8 = latin1 ? Buffer.from(original, 'latin1').toString('utf8') : original;
  const name = utf8
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 120);
  return name || 'Image';
}
