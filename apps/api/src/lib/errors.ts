import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { logger } from './logger.js';

/** Erreur HTTP normalisée : { error: { code, message, details? } } */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'Connexion requise.') =>
  new HttpError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Accès refusé.', code = 'FORBIDDEN') =>
  new HttpError(403, code, message);
export const notFound = (message = 'Ressource introuvable.') =>
  new HttpError(404, 'NOT_FOUND', message);
export const conflict = (message: string, code = 'CONFLICT', details?: unknown) =>
  new HttpError(409, code, message, details);

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(notFound('Route inconnue.'));

/** Messages des erreurs d'envoi de multer (codes MulterError). */
const UPLOAD_ERRORS: Record<string, string> = {
  LIMIT_FILE_COUNT: 'Trop de fichiers envoyés en une fois.',
  LIMIT_UNEXPECTED_FILE: 'Fichier envoyé dans un champ inattendu.',
  LIMIT_PART_COUNT: 'Envoi trop découpé.',
  LIMIT_FIELD_KEY: 'Nom de champ trop long.',
  LIMIT_FIELD_VALUE: 'Valeur de champ trop longue.',
  LIMIT_FIELD_COUNT: 'Trop de champs envoyés.',
  MISSING_FIELD_NAME: 'Nom de champ manquant.',
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Données invalides.',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
    return;
  }
  const e = err as { type?: string; status?: number; code?: string };
  if (e?.type === 'entity.too.large' || e?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Fichier ou requête trop volumineux.' } });
    return;
  }
  // Autres refus de multer (trop de fichiers, champ inattendu…) : erreur du client, pas du serveur.
  if (err instanceof Error && err.name === 'MulterError') {
    const message = UPLOAD_ERRORS[e.code ?? ''] ?? 'Envoi de fichier invalide.';
    res.status(400).json({ error: { code: 'UPLOAD_REJECTED', message } });
    return;
  }
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_JSON', message: 'JSON invalide.' } });
    return;
  }
  logger.error({ err, path: req.path }, 'Erreur non gérée');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Une erreur interne est survenue.' } });
};
