/** Types des réponses de l'API (miroir des présentateurs côté serveur). */

/** `jailed` : rôle « Prison militaire » — fiche affichée comme un membre, accès d'un visiteur. */
export type UserStatus = 'visitor' | 'none' | 'member' | 'admin' | 'jailed';

export interface Me {
  user: { id: string; discordId: string; displayName: string; avatarUrl: string | null } | null;
  status: UserStatus;
  /** Pages de gestion accessibles : état-major (toutes) ou pôles du membre. */
  management?: { etatMajor: boolean; poles: string[] };
  /** Pvt du camp Toccoa : accès à « Ma progression ». */
  recruit?: boolean;
  consentRequired?: boolean;
  consent?: { version: string; text: string } | null;
}

/** Branches de progression, du plus bas au plus haut (les vétérans, anciens membres, sous le Pvt). */
export const RANK_BRANCHES = [
  { id: 'veteran', label: 'Vétérans' },
  { id: 'toccoa', label: 'Toccoa Bootcamp' },
  { id: 'enlisted', label: 'Homme du rang' },
  { id: 'platoon_leader', label: 'Platoon Leader' },
  { id: 'xo', label: 'XO' },
  { id: 'co', label: 'CO' },
  { id: 'staff', label: 'État-major' },
] as const;
export type RankBranch = (typeof RANK_BRANCHES)[number]['id'];

export interface Rank {
  id: string;
  name: string;
  abbreviation: string;
  branch: RankBranch;
  order: number;
  iconUrl?: string | null;
}

/** Palier d'une médaille (étoile bronze, argent ou or sur le ruban). */
export type MedalTier = 'bronze' | 'silver' | 'gold';

export const MEDAL_TIERS: MedalTier[] = ['bronze', 'silver', 'gold'];
export const TIER_LABELS: Record<MedalTier, string> = { bronze: 'Bronze', silver: 'Argent', gold: 'Or' };

export interface Medal {
  id: string;
  name: string;
  description: string;
  /** Image correspondant au palier `tier` (image de base sans palier). */
  imageUrl: string;
  /** Échelle d'affichage de l'image, en % (100 : taille normale). */
  imageScale: number;
  category: string;
  /** La médaille a-t-elle des paliers (bronze, argent, or) ? */
  tiered?: boolean;
  tier?: MedalTier | null;
}

/** Nom de la médaille suivi de son palier, ex. « Silver Star (Or) ». */
export const medalLabel = (m: Pick<Medal, 'name' | 'tier'>) => (m.tier ? `${m.name} (${TIER_LABELS[m.tier]})` : m.name);

/** Hiérarchie (EM, CO, XO, PL) ou pôle transverse (Staff Toccoa, Recruteur…). */
export type ResponsibilityKind = 'hierarchy' | 'pole';

export interface MemberCard {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  rank: Rank | null;
  tagline: string | null;
  /** `lead` : responsable du pôle (nom déjà préfixé « Responsable - »). */
  responsibilities: { id: string; name: string; kind: ResponsibilityKind; lead?: boolean; description?: string }[];
  medals: { medal: Medal; count: number }[];
  medalsTotal: number;
  joinedAt: string | null;
  /** Compagnie déduite des rôles Discord (rôle de la compagnie ou d'un de ses platoons). */
  company: { slug: string; name: string; platoon: string | null } | null;
}

export interface MemberDetail extends MemberCard {
  awards: { id: string; medal: Medal; reason: string; awardedAt: string }[];
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Filters {
  ranks: Rank[];
  responsibilities: { id: string; name: string; kind: ResponsibilityKind }[];
  medals: { id: string; name: string; imageUrl: string }[];
}

export interface PublicConfig {
  discordMode: 'mock' | 'live';
  inviteConfigured: boolean;
  map: { tileUrl: string; attribution: string; filter: 'dark' | 'none' };
}

export interface Featured {
  member: MemberCard;
  award: { medalName: string; medalImageUrl: string; tier: MedalTier | null; reason: string; awardedAt: string };
}

export interface Location {
  id: string;
  cityLabel: string;
  country: string;
  lat?: number;
  lng?: number;
}

export interface CitySuggestion {
  label: string;
  city: string;
  region: string | null;
  country: string;
  countryCode: string;
  lat: number;
  lng: number;
}

export interface MapMember {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  rank: Rank | null;
  tagline: string | null;
  responsibilityIds: string[];
  locations: Required<Location>[];
}

export interface MyProfile extends MemberDetail {
  discordAvatarUrl: string | null;
  publicProfileEnabled: boolean;
  consents: {
    version: string | null;
    acceptedAt: string | null;
    customImage: boolean;
    location: boolean;
    history: { version: string; publicProfile: boolean; customImage: boolean; location: boolean; createdAt: string }[];
  };
  image: {
    approvedUrl: string | null;
    pending: { url: string; submittedAt: string } | null;
    rejected: { reason: string | null; reviewedAt: string | null } | null;
  };
  /** Phrase proposée en attente de validation, ou motif du dernier refus. */
  taglineModeration: {
    pending: { text: string; submittedAt: string } | null;
    rejected: { reason: string; reviewedAt: string | null } | null;
  };
  locations: Location[];
  /** Dernière ville retirée de la carte par un admin (motif visible du membre). */
  locationRemoval: { cityLabel: string | null; reason: string; removedAt: string | null } | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

// --- Administration ---------------------------------------------------------

export interface AdminMedal extends Medal {
  tierImages: Record<MedalTier, string> | null;
  /** Échelle d'affichage de chaque image de palier, en % (indépendante de `imageScale`). */
  tierScales: Record<MedalTier, number>;
  order: number;
  isActive: boolean;
  repeatable: boolean;
  discordRoleId: string | null;
  /** Rôles Discord des paliers (médaille à paliers uniquement). */
  tierRoles: Record<MedalTier, string | null> | null;
  /** Attributions officielles (annoncées, non retirées). */
  awardsCount: number;
  /** Aucune attribution, même en attente ou retirée : la médaille peut être supprimée. */
  deletable: boolean;
}

export interface AdminAward {
  id: string;
  reason: string;
  tier: MedalTier | null;
  awardedAt: string;
  announcedAt: string | null;
  revokedAt: string | null;
  member: { id: string; displayName: string; discordId: string };
  medal: Medal;
  awardedBy: { id: string; displayName: string } | null;
}

/** Montée en grade détectée sur Discord, en attente d'annonce. */
export interface AdminPromotion {
  id: string;
  promotedAt: string;
  member: { id: string; displayName: string; discordId: string };
  fromRank: Rank | null;
  toRank: Rank;
}

/** Résultat d'une promotion ou rétrogradation décidée depuis l'admin. */
export interface RankChangeResult {
  direction: 'promotion' | 'demotion';
  fromRank: Rank | null;
  toRank: Rank;
}

export interface MemberSearchResult {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  rank: Rank | null;
  medalIds: string[];
  /**
   * Ne s'est jamais connecté au site. Identifiant `discord:<id>` : membre du serveur Discord sans fiche,
   * créée (strict minimum, masquée au public) à la première attribution ou promotion.
   */
  unregistered?: boolean;
}

/** Membre du serveur Discord sans fiche sur le site (recherche de la Police militaire). */
export interface UnregisteredDiscordMember {
  discordId: string;
  displayName: string;
  avatarUrl: string | null;
  rank: Rank | null;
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
  category: string | null;
}

export interface DiscordEmbed {
  title?: string;
  description?: string;
  color?: number;
  thumbnail?: { url: string };
  footer?: { text: string };
}

export interface AnnouncementPreview {
  channelId: string;
  channelName: string | null;
  awardsCount: number;
  promotionsCount: number;
  names: Record<string, string>;
  messages: { content?: string; embeds: DiscordEmbed[] }[];
}

export interface AnnouncementHistory {
  id: string;
  createdAt: string;
  createdBy: { id: string; displayName: string } | null;
  channelId: string;
  messagesCount: number;
  awardsCount: number;
  promotionsCount: number;
  awards: { member: string; medal: string; tier: MedalTier | null; reason: string }[];
  promotions: { member: string; from: string | null; to: string }[];
}

/** Issue d'une demande de modération, inscrite dans la notification correspondante. */
export interface ModerationOutcome {
  status: 'approved' | 'rejected' | 'replaced' | 'withdrawn';
  at: string;
  by?: string;
  reason?: string;
}

export interface NotificationItem {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
  readBy: string | null;
}

export interface AuditLogItem {
  id: string;
  createdAt: string;
  actor: { id: string | null; displayName: string } | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: unknown;
}

export interface ModerationItem {
  id: string;
  url: string;
  submittedAt: string;
  member: {
    id: string;
    displayName: string;
    rank: Rank | null;
    discordAvatarUrl: string | null;
    currentImageUrl: string | null;
  };
}

export interface TaglineModerationItem {
  userId: string;
  text: string;
  submittedAt: string;
  currentText: string | null;
  member: {
    id: string;
    displayName: string;
    rank: Rank | null;
    discordAvatarUrl: string | null;
  };
}

export interface AppSettings {
  announceChannelId: string;
  inviteUrl: string;
  announceMentions: boolean;
  announceHere: boolean;
  consentVersion: string;
  consentText: string;
}

export interface AdminRank extends Rank {
  discordRoleId: string | null;
  usersCount: number;
}

/** Rôle de commandement dans une compagnie (responsabilités CO, XO, PL). */
export type CommandRole = 'co' | 'xo' | 'pl';

/** Membre d'un effectif (compagnie ou pôle). */
export interface RosterMember {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  rank: Rank | null;
  command: CommandRole | null;
  /** État-major : pôles dirigés par ce membre. */
  poles: string[];
  /** Responsable du pôle affiché (mis en avant en tête de l'effectif). */
  lead?: boolean;
}

export interface RosterGroup {
  id: string;
  name: string;
  members: RosterMember[];
}

/** Effectif d'une compagnie, groupé par platoon (barre latérale de la page compagnie). */
export interface CompanyRoster {
  slug: string;
  name: string;
  memberCount: number;
  groups: RosterGroup[];
}

/** Personne de l'organigramme ; anonyme : grade seul, sans nom, avatar, médailles, pôles ni lien. */
export interface OrgPerson {
  id: string | null;
  anonymous: boolean;
  displayName: string | null;
  avatarUrl: string | null;
  rank: Rank | null;
  medals: Pick<Medal, 'id' | 'name' | 'imageUrl' | 'imageScale' | 'tier'>[];
  /** Pôles (« Responsable - <pôle> » pour un chef de pôle). */
  poles: { name: string; lead: boolean }[];
}

/** Poste de la hiérarchie : sans titulaire = poste vacant. */
export interface OrgSlot {
  key: string;
  label: string;
  holders: OrgPerson[];
}

export interface OrgCompany {
  slug: string;
  name: string;
  /** Camp Toccoa : recrues seulement, sans hiérarchie. */
  recruits: boolean;
  memberCount: number;
  command: OrgSlot[];
  platoons: { id: string; name: string; leader: OrgSlot; members: OrgPerson[] }[];
  unassignedLeaders: OrgPerson[];
  members: OrgPerson[];
}

/** Organigramme du régiment (page « La communauté »). */
export interface OrgChart {
  staff: { name: string; slots: OrgSlot[]; others: OrgPerson[] };
  companies: OrgCompany[];
  discordUnavailable: boolean;
}

/** Pôle transverse (Recruteur, Staff Toccoa…), présenté avec les compagnies. */
export interface PoleSummary {
  id: string;
  name: string;
  description: string;
  memberCount: number;
}

/** Effectif d'un pôle : « Responsable » en tête, puis les membres. */
export interface PoleRoster extends PoleSummary {
  groups: RosterGroup[];
}

export interface AdminPlatoon {
  id: string;
  companyId: string;
  name: string;
  order: number;
  discordRoleId: string | null;
}

export interface AdminCompany {
  id: string;
  slug: string;
  name: string;
  order: number;
  discordRoleId: string | null;
  /** État-major : rôle des chefs de pôle, Lt.Col et Col d'office, pas de platoons. */
  headquarters: boolean;
  platoons: AdminPlatoon[];
}

export interface AdminResponsibility {
  id: string;
  name: string;
  description: string;
  kind: ResponsibilityKind;
  order: number;
  discordRoleId: string | null;
  /** Attribuée d'office aux grades de cette branche (ex. PL : Sgt, S/Sgt, Sfc). */
  rankBranch: RankBranch | null;
  usersCount: number;
  /** Chef du pôle (pôles uniquement). */
  leaderId: string | null;
  leader: { id: string; displayName: string } | null;
}

/**
 * Nom précédé de l'abréviation du grade : « Col. John Martin » (nom seul sans grade).
 * Si le pseudo commence déjà par ce grade (« Col. » ou « COL »), il n'est pas répété.
 */
export function rankedName(member: Pick<MemberCard, 'displayName' | 'rank'>): string {
  const abbr = member.rank?.abbreviation?.trim();
  if (!abbr) return member.displayName;
  const bare = abbr.replace(/\.$/, '').toLowerCase();
  const first = member.displayName.trim().split(/\s+/)[0]!.replace(/\.$/, '').toLowerCase();
  return first === bare ? member.displayName : `${abbr} ${member.displayName}`;
}

// --- Events et campagnes (pôle Orga event) ---------------------------------------------------------

export interface EventParticipant {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  rank: Rank | null;
}

/** Conclusion d'un event. */
export type EventOutcome = 'major_victory' | 'minor_victory' | 'draw' | 'minor_defeat' | 'major_defeat';

/** Conclusions, de la victoire majeure à la défaite majeure, avec leur couleur de bandeau. */
export const EVENT_OUTCOMES: readonly { id: EventOutcome; label: string; color: string }[] = [
  { id: 'major_victory', label: 'Victoire majeure', color: '#15803d' },
  { id: 'minor_victory', label: 'Victoire mineure', color: '#4ade80' },
  { id: 'draw', label: 'Égalité', color: '#c4c8ce' },
  { id: 'minor_defeat', label: 'Défaite mineure', color: '#f87171' },
  { id: 'major_defeat', label: 'Défaite majeure', color: '#991b1b' },
];

export const outcomeOf = (id: EventOutcome | null | undefined) => EVENT_OUTCOMES.find((o) => o.id === id) ?? null;

export interface EventSummary {
  id: string;
  name: string;
  startsAt: string;
  /** Conclusion (null : pas encore renseignée). */
  outcome: EventOutcome | null;
  imageUrl: string | null;
  /** Visuel des cartes : image de l'event, sinon celle de sa campagne. */
  coverUrl: string | null;
  /** Campagne et position de l'event dans celle-ci (null : standalone). */
  campaign: { id: string; name: string; position: number | null } | null;
  participantsCount: number;
}

export interface EventLink {
  title: string;
  url: string;
  membersOnly: boolean;
}

/** Vidéo du point de vue d'un admin ; titre facultatif. */
export interface EventVideo {
  id: string;
  title: string | null;
  url: string;
}

export interface EventDocument extends EventLink {
  id: string;
}

export interface EventDetail {
  id: string;
  name: string;
  description: string | null;
  startsAt: string;
  outcome: EventOutcome | null;
  imageUrl: string | null;
  scoreboardUrl: string | null;
  /** Vidéos du point de vue de l'admin (publiques). */
  videos: EventVideo[];
  documents: EventDocument[];
  /** Documents réservés aux membres, masqués au visiteur. */
  hiddenDocuments: number;
  campaign: {
    id: string;
    name: string;
    position: number | null;
    events: { id: string; name: string; startsAt: string; position: number | null }[];
  } | null;
  participants: EventParticipant[];
}

export interface CampaignSummary {
  id: string;
  name: string;
  description: string | null;
  status: CampaignStatus;
  imageUrl: string | null;
  eventsCount: number;
  /** Nombre d'éditions du journal. */
  journalCount: number;
  /** Dernière édition du journal (date de parution la plus récente). */
  latestJournal: JournalEdition | null;
}

/** Édition du journal d'une campagne : une image, un titre et une description. */
export interface JournalEdition {
  id: string;
  title: string;
  description: string | null;
  /** Date de parution, AAAA-MM-JJ. */
  publishedOn: string;
  imageUrl: string;
  width: number | null;
  height: number | null;
}

/** Une campagne n'a pas de dates : elle est en cours ou terminée. */
export type CampaignStatus = 'ongoing' | 'finished';

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  ongoing: 'En cours',
  finished: 'Terminée',
};

export interface CampaignDocumentLink extends EventLink {
  id: string;
}

export interface CampaignDetail extends CampaignSummary {
  mapUrl: string | null;
  /** Carte des opérations confidentielle : fournie aux seuls membres de la 501e. */
  confidentialMapUrl: string | null;
  /** Une carte confidentielle existe mais est masquée au visiteur. */
  confidentialMapHidden: boolean;
  reports: CampaignDocumentLink[];
  strategies: CampaignDocumentLink[];
  /** Documents réservés aux membres, masqués au visiteur. */
  hiddenDocuments: number;
  events: EventSummary[];
  /** Éditions du journal, la plus récente d'abord. */
  journal: JournalEdition[];
}

/** Image de la bibliothèque du pôle Orga event. */
export interface LibraryImage {
  id: string;
  url: string;
  name: string;
  width: number | null;
  height: number | null;
  createdAt: string;
  /** Nombre d'usages (events et campagnes). */
  usedBy: number;
}

/** Event tel que l'édite le pôle Orga event. */
export interface ManagedEvent extends EventSummary {
  imageId: string | null;
  description: string | null;
  scoreboardUrl: string | null;
  scoreboardId: string | null;
  videos: EventVideo[];
  documents: EventDocument[];
  participants: EventParticipant[];
}

export type CampaignDocumentKind = 'report' | 'strategy';

export interface ManagedCampaign extends CampaignDetail {
  imageId: string | null;
  mapId: string | null;
  confidentialMapId: string | null;
  documents: (CampaignDocumentLink & { kind: CampaignDocumentKind })[];
}

// --- Police militaire ---------------------------------------------------------------------------

/** Document d'organisation d'un pôle (lien externe), rangé par catégorie. */
export interface PoleDocument {
  id: string;
  category: string;
  title: string;
  description: string | null;
  url: string;
  position: number;
  updatedAt: string;
}

/** Nature d'une entrée du dossier militaire, de la plus favorable à la plus grave. */
export type MilitaryRecordKind = 'note' | 'warning' | 'sanction';

export const MILITARY_RECORD_KINDS: MilitaryRecordKind[] = ['note', 'warning', 'sanction'];

export const MILITARY_RECORD_LABELS: Record<MilitaryRecordKind, { label: string; plural: string; icon: string; badge: string }> = {
  note: { label: 'Note', plural: 'Notes', icon: 'file-text', badge: 'badge--info' },
  warning: { label: 'Avertissement', plural: 'Avertissements', icon: 'alert-triangle', badge: 'badge--gold' },
  sanction: { label: 'Sanction', plural: 'Sanctions', icon: 'scale', badge: 'badge--danger' },
};

/** Ligne de la liste des dossiers militaires. */
export interface MilitaryDossierSummary {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  rank: Rank | null;
  company: { slug: string; name: string; platoon: string | null } | null;
  /** Membre actuel (faux : ancien membre dont le dossier est conservé). */
  active: boolean;
  /** Compte supprimé (RGPD ou purge) : seul le dossier est conservé, sur une fiche d'archive. */
  accountDeleted: boolean;
  /** Ne s'est jamais connecté : fiche créée depuis Discord. */
  unregistered: boolean;
  joinedAt: string | null;
  leftAt: string | null;
  /** Affaires closes, par nature (les affaires en cours ne comptent pas encore). */
  counts: Record<MilitaryRecordKind, number>;
  /** Affaires en cours. */
  open: number;
  total: number;
  lastEntryAt: string | null;
}

/** Affaire en cours d'instruction, ou close (comptée au bilan du dossier). */
export type MilitaryRecordStatus = 'open' | 'closed';

/** Message du fil d'une affaire, rédigé sur le site ou importé de Discord. */
export interface MilitaryRecordMessage {
  id: string;
  body: string | null;
  postedAt: string;
  createdAt: string;
  updatedAt: string;
  /** Compte du site (null : auteur Discord sans compte, ou compte supprimé). */
  author: { id: string; displayName: string } | null;
  authorName: string | null;
  source: 'site' | 'discord';
  discordUrl: string | null;
  attachments: { id: string; url: string; name: string; width: number; height: number }[];
}

/** Résultat d'un import de fil ou de message Discord dans une affaire. */
export interface DiscordImportResult {
  imported: number;
  alreadyImported: number;
  /** Messages sans texte ni image (messages système, ou intent « Message Content » absent). */
  skippedEmpty: number;
  skippedAttachments: number;
  messages: MilitaryRecordMessage[];
}

export interface MilitaryRecordEntry {
  id: string;
  kind: MilitaryRecordKind;
  status: MilitaryRecordStatus;
  messages: MilitaryRecordMessage[];
  title: string;
  body: string | null;
  url: string | null;
  occurredAt: string;
  createdAt: string;
  updatedAt: string;
  author: { id: string; displayName: string } | null;
}

/** Fiche d'analyse d'un soldat (Police militaire). */
export interface MilitaryDossier {
  member: Omit<MemberDetail, 'awards'> & {
    awards: (MemberDetail['awards'][number] & { awardedBy: { id: string; displayName: string } | null })[];
    /** Pseudo complet sur le site (avec le préfixe de grade). */
    fullName: string;
    discordId: string;
    active: boolean;
    /** Compte supprimé (RGPD ou purge) : seul le dossier est conservé, sur une fiche d'archive. */
    accountDeleted: boolean;
    /** Ne s'est jamais connecté : fiche créée depuis Discord. */
    unregistered: boolean;
    leftAt: string | null;
    lastSeenAt: string | null;
    eventsCount: number;
    revokedAwardsCount: number;
  };
  promotions: { id: string; from: Rank | null; to: Rank | null; promotedAt: string }[];
  /** Pseudo et rôles Discord (lecture seule). `live` faux : copie locale, Discord injoignable. */
  discord: {
    live: boolean;
    onServer: boolean | null;
    nickname: string;
    syncedAt: string | null;
    roles: { id: string; name: string | null; color: number }[];
  };
  entries: MilitaryRecordEntry[];
}
