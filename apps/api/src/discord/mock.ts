import { prisma } from '../db.js';
import { logger } from '../lib/logger.js';
import {
  MOCK_COMPANY_ROLES,
  MOCK_GUILD_ONLY_MEMBERS,
  MOCK_PLATOON_ROLES,
  MOCK_RANK_ROLES,
  MOCK_RESPONSIBILITY_ROLES,
  MOCK_ROLES,
} from './mock-data.js';
import { getSettings } from '../lib/settings.js';
import {
  DiscordError,
  type DiscordChannel,
  type DiscordGateway,
  type DiscordLink,
  type DiscordMessagePayload,
  type DiscordReadMessage,
  type DiscordRole,
  type GuildMemberInfo,
} from './types.js';

/**
 * Discord simulé : les rôles d'un utilisateur sont lus dans la colonne `discordRoleIds`.
 * Permet de tester tout le site (connexion, médailles, promotions, annonces) sans application Discord.
 * Un changement de grade écrit directement dans `discordRoleIds`.
 */
export class MockDiscordGateway implements DiscordGateway {
  readonly mode = 'mock' as const;
  /** Messages « envoyés » (consultables dans les tests). */
  readonly sentMessages: { channelId: string; payload: DiscordMessagePayload; id: string }[] = [];
  /** Permet aux tests de simuler une panne Discord sur les N prochains appels. */
  failNext = 0;
  /**
   * Membres présents sur le serveur mais jamais connectés au site (aucune fiche en base) :
   * démo du mode dégradé (médaille, grade, dossier d'un non-inscrit). Les tests les remplacent.
   */
  readonly guildOnlyMembers = new Map<string, GuildMemberInfo>(
    MOCK_GUILD_ONLY_MEMBERS.map((m) => [m.discordId, { ...m, roles: [...m.roles] }]),
  );

  private maybeFail() {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('Discord simulé indisponible');
    }
  }

  async getMember(discordId: string): Promise<GuildMemberInfo | null> {
    this.maybeFail();
    const u = await prisma.user.findUnique({ where: { discordId } });
    // Pas de fiche active (jamais connecté, ou fiche d'archive) : membre présent seulement sur Discord.
    if (!u || u.deletedAt) return this.guildOnlyMembers.get(discordId) ?? null;
    if (u.discordRoleIds.length === 0) return null;
    return {
      discordId,
      displayName: u.displayName,
      avatarUrl: u.discordAvatarUrl,
      roles: u.discordRoleIds,
      joinedAt: u.joinedAt,
    };
  }

  async listMembers() {
    this.maybeFail();
    const users = await prisma.user.findMany({
      where: { NOT: { discordRoleIds: { isEmpty: true } } },
    });
    const known = new Set((await prisma.user.findMany({ select: { discordId: true } })).map((u) => u.discordId));
    return [
      ...users.map((u) => ({
        discordId: u.discordId,
        displayName: u.displayName,
        avatarUrl: u.discordAvatarUrl,
        roles: u.discordRoleIds,
        joinedAt: u.joinedAt,
      })),
      ...[...this.guildOnlyMembers.values()].filter((m) => !known.has(m.discordId)),
    ];
  }

  async listRoles(): Promise<DiscordRole[]> {
    this.maybeFail();
    let position = 100;
    const base: DiscordRole[] = [
      ...Object.values(MOCK_ROLES).map((r) => ({ id: r.id, name: r.name, color: r.color })),
      ...MOCK_RANK_ROLES.map((r) => ({ id: r.id, name: r.name, color: 0x6b7f3a })),
      ...MOCK_RESPONSIBILITY_ROLES.map((r) => ({ id: r.id, name: r.name, color: 0x4f6a8a })),
      ...MOCK_COMPANY_ROLES.map((r) => ({ id: r.id, name: r.name, color: 0x8a4f4f })),
      ...MOCK_PLATOON_ROLES.map((r) => ({ id: r.id, name: r.name, color: 0x8a6a4f })),
    ].map((r) => ({ ...r, position: position--, managed: false }));
    return base.filter((r, i) => base.findIndex((x) => x.id === r.id) === i);
  }

  async listTextChannels(): Promise<DiscordChannel[]> {
    this.maybeFail();
    return [
      { id: 'mock-channel-general', name: 'général', category: null },
      { id: 'mock-channel-annonces', name: 'annonces', category: '501e' },
      { id: 'mock-channel-medailles', name: 'médailles', category: '501e' },
    ];
  }

  async setRankRole(discordId: string, addRoleId: string, removeRoleIds: string[]) {
    this.maybeFail();
    const u = await prisma.user.findUnique({ where: { discordId } });
    if (!u) throw new DiscordError('Membre inconnu', 404);
    const roles = u.discordRoleIds.filter((r) => r !== addRoleId && !removeRoleIds.includes(r));
    await prisma.user.update({ where: { discordId }, data: { discordRoleIds: [...roles, addRoleId] } });
    logger.info({ discordId, addRoleId, removeRoleIds }, '[discord mock] rôle de grade changé');
  }

  /** Rôles « créés » (consultables dans les tests). */
  readonly createdRoles: { id: string; name: string }[] = [];

  async createRole(name: string) {
    this.maybeFail();
    const id = `mock-role-${Date.now().toString(36)}-${this.createdRoles.length}`;
    this.createdRoles.push({ id, name });
    logger.info({ id, name }, '[discord mock] rôle créé');
    return id;
  }

  async postAnnouncement(payload: DiscordMessagePayload) {
    this.maybeFail();
    const { announceChannelId: channelId } = await getSettings();
    if (!channelId) throw new DiscordError("Aucun salon d'annonce configuré.");
    const id = `mock-msg-${Date.now().toString(36)}-${this.sentMessages.length}`;
    this.sentMessages.push({ channelId, payload, id });
    logger.info({ channelId, embeds: payload.embeds.length }, '[discord mock] annonce postée');
    return id;
  }

  /** Messages des salons et fils simulés (par identifiant de salon), alimentés par les tests. */
  readonly channelMessages = new Map<string, DiscordReadMessage[]>();
  /** Contenu des pièces jointes simulées (par URL). */
  readonly attachmentFiles = new Map<string, Buffer>();

  async readMessages(link: DiscordLink, max: number) {
    this.maybeFail();
    const messages = this.channelMessages.get(link.channelId);
    if (!messages) throw new DiscordError('Salon introuvable, ou inaccessible au bot.', 404);
    if (!link.messageId) return messages.slice(0, max);
    const m = messages.find((x) => x.id === link.messageId);
    if (!m) throw new DiscordError('Message introuvable.', 404);
    return [m];
  }

  async downloadAttachment(url: string, maxBytes: number) {
    this.maybeFail();
    const data = this.attachmentFiles.get(url);
    if (!data) throw new DiscordError('Téléchargement impossible (404)', 404);
    if (data.length > maxBytes) throw new DiscordError('Pièce jointe trop lourde.');
    return data;
  }

  async checkIntegration() {
    return {
      ok: true,
      checks: [{ label: 'Mode démo', ok: true, detail: 'Discord simulé (DISCORD_MODE=mock)' }],
    };
  }
}
