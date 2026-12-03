import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { saltedHash } from './crypto.js';
import { logger } from './logger.js';

/** Actions journalisées (journal d'audit immuable depuis l'UI). */
export type AuditAction =
  | 'auth.login'
  | 'auth.logout'
  | 'auth.login_failed'
  | 'user.status_changed'
  | 'user.promoted'
  | 'user.demoted'
  | 'user.unclaimed_created'
  | 'profile.updated'
  | 'profile.visibility_changed'
  | 'consent.accepted'
  | 'image.submitted'
  | 'image.approved'
  | 'image.rejected'
  | 'tagline.submitted'
  | 'tagline.approved'
  | 'tagline.rejected'
  | 'location.added'
  | 'location.deleted'
  | 'location.removed'
  | 'medal.created'
  | 'medal.updated'
  | 'medal.deleted'
  | 'medal.awarded'
  | 'medal.award_updated'
  | 'medal.imported'
  | 'medal.revoked'
  | 'promotion.dismissed'
  | 'announcement.published'
  | 'event.created'
  | 'event.updated'
  | 'event.deleted'
  | 'campaign.created'
  | 'campaign.updated'
  | 'campaign.deleted'
  | 'campaign_journal.created'
  | 'campaign_journal.updated'
  | 'campaign_journal.deleted'
  | 'event_image.uploaded'
  | 'event_image.deleted'
  | 'pole_document.created'
  | 'pole_document.updated'
  | 'pole_document.deleted'
  | 'military_record.viewed'
  | 'military_record.created'
  | 'military_record.updated'
  | 'military_record.deleted'
  | 'military_record.closed'
  | 'military_record.message_posted'
  | 'military_record.message_updated'
  | 'military_record.message_deleted'
  | 'military_record.discord_imported'
  | 'training_cycle.updated'
  | 'recruit.registered'
  | 'recruit.updated'
  | 'recruit.deleted'
  | 'training_step.created'
  | 'training_step.updated'
  | 'training_step.deleted'
  | 'training_step.reordered'
  | 'aptitude.created'
  | 'aptitude.updated'
  | 'aptitude.deleted'
  | 'aptitude.reordered'
  | 'aptitude.evaluated'
  | 'settings.updated'
  | 'discord.error'
  | 'gdpr.export'
  | 'gdpr.delete'
  | 'retention.purge';

interface AuditInput {
  action: AuditAction;
  actorId?: string | null;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonValue;
  req?: Request;
}

export async function audit(input: AuditInput, tx: Tx = prisma): Promise<void> {
  try {
    await tx.auditLog.create({
      data: {
        action: input.action,
        actorId: input.actorId ?? input.req?.user?.id ?? null,
        targetType: input.targetType,
        targetId: input.targetId,
        metadata: input.metadata,
        ipHash: input.req?.ip ? saltedHash(input.req.ip) : null,
      },
    });
  } catch (err) {
    // Un échec de journalisation ne doit pas casser l'action métier, mais il est signalé.
    logger.error({ err, action: input.action }, "Échec d'écriture du journal d'audit");
  }
}
