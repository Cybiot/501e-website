import type { RequestHandler } from 'express';
import { forbidden, unauthorized } from '../lib/errors.js';
import { canManagePole, managementAccess } from '../lib/management.js';
import { isMemberStatus } from '../lib/member-status.js';
import { getSettings } from '../lib/settings.js';
import { refreshUserRoles } from './sync.js';

export { isMemberStatus };

/** Durée de validité de la copie locale des rôles avant revérification auprès de Discord. */
const ROLE_CACHE_MS = 5 * 60 * 1000;

async function ensureFreshStatus(req: Parameters<RequestHandler>[0]) {
  const user = req.user!;
  if (!user.rolesSyncedAt || Date.now() - user.rolesSyncedAt.getTime() > ROLE_CACHE_MS) {
    const updated = await refreshUserRoles(user.discordId);
    if (updated) {
      user.status = updated.status;
      user.rolesSyncedAt = updated.rolesSyncedAt;
    }
  }
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  next();
};

interface MemberOptions {
  /** Autorise l'accès sans consentement RGPD à jour (ex. : route d'acceptation du consentement). */
  allowWithoutConsent?: boolean;
}

/** Réservé aux membres (Membre ou Admin). Les connectés non-membres sont traités comme des visiteurs. */
export const requireMember =
  (opts: MemberOptions = {}): RequestHandler =>
  async (req, _res, next) => {
    try {
      if (!req.user) return next(unauthorized());
      await ensureFreshStatus(req);
      if (!isMemberStatus(req.user.status)) {
        return next(forbidden('Réservé aux membres de la 501e.', 'NOT_A_MEMBER'));
      }
      if (!opts.allowWithoutConsent) {
        const { consentVersion } = await getSettings();
        if (!req.user.consentAcceptedAt || req.user.consentVersion !== consentVersion) {
          return next(forbidden('Consentement requis.', 'CONSENT_REQUIRED'));
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  };

/**
 * Gestion d'un pôle : membres du pôle et état-major uniquement.
 * À placer après requireMember() ; sans `pole`, le pôle est lu dans req.params.pole.
 */
export const requirePoleAccess =
  (pole?: string): RequestHandler =>
  async (req, _res, next) => {
    try {
      if (!req.user) return next(unauthorized());
      const slug = pole ?? String(req.params['pole'] ?? '');
      if (!canManagePole(await managementAccess(req.user.id), slug)) {
        return next(forbidden('Réservé aux membres de ce pôle et à l’état-major.'));
      }
      next();
    } catch (err) {
      next(err);
    }
  };

export const requireAdmin: RequestHandler = async (req, _res, next) => {
  try {
    if (!req.user) return next(unauthorized());
    await ensureFreshStatus(req);
    if (req.user.status !== 'admin') return next(forbidden('Réservé aux administrateurs.'));
    next();
  } catch (err) {
    next(err);
  }
};
