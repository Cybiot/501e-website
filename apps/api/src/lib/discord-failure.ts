import { audit } from './audit.js';
import { HttpError } from './errors.js';
import { logger } from './logger.js';
import { notifyAdmins } from './notify.js';

/** Échec d'un appel au bot Discord : journalisé, signalé aux admins, renvoyé en 502 lisible. */
export async function discordFailure(err: unknown, action: string, req: Parameters<typeof audit>[0]['req']) {
  const message = (err as Error).message;
  logger.error({ err: message, action }, 'Action Discord en échec');
  await audit({ action: 'discord.error', req, metadata: { action, message } });
  await notifyAdmins('discord_error', { action, message });
  return new HttpError(502, 'DISCORD_ERROR', `Discord n'a pas pu exécuter l'action (${message}). Réessaie dans un instant.`);
}
