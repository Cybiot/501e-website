export interface GuildMemberInfo {
  discordId: string;
  displayName: string;
  avatarUrl: string | null;
  roles: string[];
  joinedAt: Date | null;
}

export interface DiscordRole {
  id: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
}

export interface DiscordChannel {
  id: string;
  name: string;
  /** Catégorie Discord du salon (null : hors catégorie). */
  category: string | null;
}

export interface DiscordEmbed {
  title?: string;
  description?: string;
  color?: number;
  thumbnail?: { url: string };
  footer?: { text: string };
  timestamp?: string;
}

export interface DiscordMessagePayload {
  content?: string;
  embeds: DiscordEmbed[];
  /** Utilisateurs autorisés à être notifiés par la mention (jamais @everyone). */
  mentionUserIds: string[];
  /** Autorise la notification @here du contenu (premier message d'une annonce, si activé). */
  mentionHere?: boolean;
}

/** Lien vers un salon, un fil ou un message Discord (« Copier le lien »). */
export interface DiscordLink {
  guildId: string;
  channelId: string;
  /** Absent : tout le salon ou le fil. */
  messageId: string | null;
}

/** Message Discord lu pour être versé dans un dossier militaire. */
export interface DiscordReadMessage {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  /** Texte, mentions d'utilisateurs remplacées par leur nom. */
  content: string;
  postedAt: Date;
  attachments: { url: string; name: string; contentType: string | null; size: number }[];
}

/**
 * Tout ce que le site demande à Discord passe par cette interface. Le bot a trois usages :
 * lire les membres et les rôles, changer le rôle de grade d'un membre (promotion ou
 * rétrogradation décidée par un admin), créer le rôle (sans permission) d'une nouvelle médaille,
 * poster les annonces (médailles, promotions) dans le salon d'annonce configuré et lire les messages
 * d'un salon ou d'un fil auquel il a accès (import dans un dossier militaire). Aucune autre action (autres rôles, pseudos, messages ailleurs…) n'est exposée.
 * Deux implémentations : `live` (API REST Discord via le jeton du bot) et `mock` (démo/tests).
 */
export interface DiscordGateway {
  readonly mode: 'live' | 'mock';
  getMember(discordId: string): Promise<GuildMemberInfo | null>;
  listMembers(): Promise<GuildMemberInfo[]>;
  listRoles(): Promise<DiscordRole[]>;
  /** Salons textuels du serveur (candidats pour le salon d'annonce), dans l'ordre de Discord. */
  listTextChannels(): Promise<DiscordChannel[]>;
  /** Ajoute le rôle de grade `addRoleId` puis retire `removeRoleIds` (rôles de grade configurés uniquement). */
  setRankRole(discordId: string, addRoleId: string, removeRoleIds: string[]): Promise<void>;
  /** Crée un rôle sans aucune permission (rôle de médaille). Retourne son identifiant. */
  createRole(name: string): Promise<string>;
  /** Poste dans le salon d'annonce configuré (le seul où le bot écrit). Retourne l'identifiant du message. */
  postAnnouncement(payload: DiscordMessagePayload): Promise<string>;
  /**
   * Messages d'un salon ou d'un fil du serveur (du plus ancien au plus récent, `max` au plus),
   * ou le seul message visé par le lien. Lecture seule ; nécessite « Voir le salon »,
   * « Voir l'historique des messages » et l'intent « Message Content » pour le texte.
   */
  readMessages(link: DiscordLink, max: number): Promise<DiscordReadMessage[]>;
  /** Télécharge une pièce jointe d'un message lu par `readMessages` (CDN Discord uniquement). */
  downloadAttachment(url: string, maxBytes: number): Promise<Buffer>;
  checkIntegration(): Promise<{ ok: boolean; checks: { label: string; ok: boolean; detail?: string }[] }>;
}

export class DiscordError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly discordCode?: number,
  ) {
    super(message);
  }
}

/**
 * URL de l'avatar : l'avatar propre au serveur de la communauté s'il existe (`guildAvatar`),
 * sinon l'avatar Discord global, sinon l'avatar par défaut de Discord.
 */
export const avatarUrlFor = (
  discordId: string,
  avatarHash: string | null | undefined,
  guildAvatar?: { guildId: string; hash: string | null | undefined },
): string => {
  if (guildAvatar?.hash) {
    const ext = guildAvatar.hash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/guilds/${guildAvatar.guildId}/users/${discordId}/avatars/${guildAvatar.hash}.${ext}?size=256`;
  }
  if (avatarHash) {
    const ext = avatarHash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${discordId}/${avatarHash}.${ext}?size=256`;
  }
  let index = 0;
  try {
    index = Number((BigInt(discordId) >> 22n) % 6n);
  } catch {
    index = 0;
  }
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
};
