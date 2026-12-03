import type { MedalTier, Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { stripRankPrefix } from './rank-prefix.js';
import { fileUrl } from './storage.js';

/**
 * Attribution officielle : annoncée sur Discord et non retirée. Avant l'annonce, une attribution
 * n'est visible que des admins (liste « À annoncer »).
 */
export const officialAward = { revokedAt: null, announcedAt: { not: null } } satisfies Prisma.MedalAwardWhereInput;

/** Sélection Prisma commune pour afficher un membre (carte « dog tag » et fiche). */
export const memberInclude = {
  rank: true,
  profile: { include: { customImage: true } },
  responsibilities: {
    include: { responsibility: true },
    orderBy: [{ responsibility: { order: 'asc' } }, { responsibility: { name: 'asc' } }],
  },
  /** Pôles dont le membre est responsable (choisis dans les paramètres). */
  ledPoles: { where: { kind: 'pole' } },
  awards: {
    where: officialAward,
    include: { medal: true },
    // Ordre du catalogue des médailles ; plusieurs obtentions d'une même médaille : la plus récente d'abord.
    orderBy: [{ medal: { order: 'asc' } }, { medal: { name: 'asc' } }, { awardedAt: 'desc' }],
  },
} satisfies Prisma.UserInclude;

export type MemberWithRelations = Prisma.UserGetPayload<{ include: typeof memberInclude }>;

export const avatarOf = (u: Pick<MemberWithRelations, 'discordAvatarUrl' | 'profile'>) =>
  u.profile?.customImage?.status === 'approved'
    ? fileUrl(u.profile.customImage.storageKey)
    : u.discordAvatarUrl;

export const presentRank = (r: MemberWithRelations['rank']) =>
  r
    ? { id: r.id, name: r.name, abbreviation: r.abbreviation, branch: r.branch, order: r.order, iconUrl: r.iconUrl }
    : null;

type MedalImages = { imageUrl: string; imageBronzeUrl: string | null; imageSilverUrl: string | null; imageGoldUrl: string | null };

/** Paliers du plus bas au plus haut. */
export const MEDAL_TIERS: MedalTier[] = ['bronze', 'silver', 'gold'];

/** Médaille à paliers : les trois images de palier sont renseignées. */
export const isTiered = (m: MedalImages) => !!(m.imageBronzeUrl && m.imageSilverUrl && m.imageGoldUrl);

/** Image à afficher pour un palier donné (image de base sans palier ou si la médaille n'en a pas). */
export function medalImageFor(m: MedalImages, tier: MedalTier | null | undefined) {
  const byTier = { bronze: m.imageBronzeUrl, silver: m.imageSilverUrl, gold: m.imageGoldUrl };
  return (tier && byTier[tier]) || m.imageUrl;
}

type MedalScales = { imageScale: number; imageScaleBronze?: number; imageScaleSilver?: number; imageScaleGold?: number };

/** Échelle de l'image affichée pour un palier (celle de l'image de base si le palier n'a pas d'image). */
export function medalScaleFor(m: MedalImages & MedalScales, tier: MedalTier | null | undefined) {
  const byTier = {
    bronze: m.imageBronzeUrl ? m.imageScaleBronze : undefined,
    silver: m.imageSilverUrl ? m.imageScaleSilver : undefined,
    gold: m.imageGoldUrl ? m.imageScaleGold : undefined,
  };
  return (tier && byTier[tier]) || m.imageScale;
}

const tierRank = (t: MedalTier | null) => (t ? MEDAL_TIERS.indexOf(t) : -1);

export const presentMedal = (
  m: { id: string; name: string; description: string; category: string } & MedalImages & MedalScales,
  tier: MedalTier | null = null,
) => ({
  id: m.id,
  name: m.name,
  description: m.description,
  imageUrl: medalImageFor(m, tier),
  imageScale: medalScaleFor(m, tier),
  category: m.category,
  tiered: isTiered(m),
  tier: isTiered(m) ? tier : null,
});

/** Compagnies et leurs platoons, pour déduire l'affectation d'un membre de ses rôles Discord. */
export type CompanyIndex = {
  slug: string;
  name: string;
  discordRoleId: string | null;
  headquarters: boolean;
  platoons: { name: string; discordRoleId: string | null }[];
}[];

/** Rôles de platoon utilisés par plusieurs compagnies (ex. « 1st Platoon » chez Blood Wall et Steel Hawk). */
export function sharedPlatoonRoles(platoons: { discordRoleId: string | null }[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const { discordRoleId: r } of platoons) {
    if (!r) continue;
    if (seen.has(r)) shared.add(r);
    seen.add(r);
  }
  return shared;
}

export const loadSharedPlatoonRoles = async () =>
  sharedPlatoonRoles(await prisma.platoon.findMany({ where: { discordRoleId: { not: null } }, select: { discordRoleId: true } }));

/**
 * Le membre est-il dans ce platoon ? Il doit avoir le rôle du platoon. Un rôle partagé entre
 * plusieurs compagnies (« 1st Platoon ») ne désigne le platoon qu'avec le rôle de la compagnie ;
 * un rôle propre au platoon suffit seul (ex. « Staff Toccoa » pour les instructeurs du camp).
 */
export function inPlatoon(
  roleIds: string[],
  company: { discordRoleId: string | null },
  platoon: { discordRoleId: string | null },
  shared: Set<string>,
) {
  const r = platoon.discordRoleId;
  if (!r || !roleIds.includes(r)) return false;
  return !shared.has(r) || (!!company.discordRoleId && roleIds.includes(company.discordRoleId));
}

export const loadCompanyIndex = (): Promise<CompanyIndex> =>
  prisma.company.findMany({
    orderBy: { order: 'asc' },
    select: {
      slug: true,
      name: true,
      discordRoleId: true,
      headquarters: true,
      platoons: { orderBy: [{ order: 'asc' }, { name: 'asc' }], select: { name: true, discordRoleId: true } },
    },
  });

/** Responsabilités de commandement, reconnues par leur nom (« CO - Commanding Officer »…). */
export const COMMAND_ROLES = [
  { key: 'co', pattern: /commanding officer/i },
  { key: 'xo', pattern: /executive officer/i },
  { key: 'pl', pattern: /platoon leader/i },
] as const;
export type CommandRole = (typeof COMMAND_ROLES)[number]['key'];

/** Fonction de commandement tenue, d'après les noms des responsabilités (CO avant XO avant PL). */
export const commandOf = (responsibilityNames: string[]): CommandRole | null =>
  COMMAND_ROLES.find((c) => responsibilityNames.some((n) => c.pattern.test(n)))?.key ?? null;

/** Le camp Toccoa n'a pas de « Commandement » : ses CO/XO sont rangés avec les instructeurs. */
export const TOCCOA_SLUG = 'camp-toccoa';

/** Grades rattachés d'office à l'état-major (Lt.Col, Col). */
export const isStaffRank = (rank: { branch: string } | null | undefined) => rank?.branch === 'staff';
export const isVeteranRank = (rank: { branch: string } | null | undefined) => rank?.branch === 'veteran';

/** Clé de tri par grade (décroissante) : les vétérans tout en bas, sous les membres sans grade. */
export const rankSortKey = (rank: { branch: string; order: number } | null | undefined) =>
  isVeteranRank(rank) ? -2 : (rank?.order ?? -1);

/**
 * Compagnie d'un membre : rôle de la compagnie ou de l'un de ses platoons (cf. `inPlatoon`, même
 * règle que la page compagnie). Si plusieurs correspondent, la première dans l'ordre l'emporte (le camp Toccoa,
 * dernier, ne s'affiche que pour qui n'est dans aucune compagnie de combat). L'état-major passe
 * après toutes les autres : un chef de pôle affiche sa compagnie, l'état-major ne s'affiche que
 * pour qui n'en a pas (Lt.Col, Col…).
 */
export function companyOf(roleIds: string[], rank: { branch: string } | null, companies: CompanyIndex) {
  const has = (id: string | null) => !!id && roleIds.includes(id);
  const shared = sharedPlatoonRoles(companies.flatMap((c) => c.platoons));
  const ordered = [...companies.filter((c) => !c.headquarters), ...companies.filter((c) => c.headquarters)];
  for (const c of ordered) {
    const platoon = c.platoons.find((p) => inPlatoon(roleIds, c, p, shared));
    if (platoon || has(c.discordRoleId) || (c.headquarters && isStaffRank(rank))) {
      return { slug: c.slug, name: c.name, platoon: platoon?.name ?? null };
    }
  }
  return null;
}

/**
 * Responsabilités d'un membre, dans l'ordre configuré. Un pôle dont il est responsable s'affiche
 * « Responsable - <pôle> », même sans le rôle Discord du pôle.
 */
function memberResponsibilities(u: Pick<MemberWithRelations, 'responsibilities' | 'ledPoles'>) {
  const led = new Set(u.ledPoles.map((p) => p.id));
  const held = u.responsibilities.map((r) => r.responsibility);
  const all = [...held, ...u.ledPoles.filter((p) => !held.some((h) => h.id === p.id))];
  all.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'fr'));
  return all.map((r) => ({
    id: r.id,
    name: led.has(r.id) ? `Responsable - ${r.name}` : r.name,
    kind: r.kind,
    lead: led.has(r.id),
    description: r.description,
  }));
}

/** Carte membre (liste) : informations publiques uniquement. */
export function presentMemberCard(u: MemberWithRelations, companies: CompanyIndex = []) {
  // Médailles regroupées : une entrée par médaille avec le nombre d'obtentions,
  // affichée au palier le plus haut obtenu, dans l'ordre du catalogue (celui de `memberInclude`).
  const grouped = new Map<string, { medal: ReturnType<typeof presentMedal>; count: number }>();
  for (const a of u.awards) {
    const g = grouped.get(a.medalId);
    if (!g) grouped.set(a.medalId, { medal: presentMedal(a.medal, a.tier), count: 1 });
    else {
      g.count++;
      if (tierRank(a.tier) > tierRank(g.medal.tier)) g.medal = presentMedal(a.medal, a.tier);
    }
  }
  const medals = [...grouped.values()];
  return {
    id: u.id,
    displayName: stripRankPrefix(u.displayName),
    avatarUrl: avatarOf(u),
    rank: presentRank(u.rank),
    tagline: u.profile?.tagline ?? null,
    responsibilities: memberResponsibilities(u).map(({ description: _, ...r }) => r),
    medals,
    medalsTotal: u.awards.length,
    joinedAt: u.joinedAt,
    company: companyOf(u.discordRoleIds, u.rank, companies),
  };
}

/** Fiche membre : ajoute descriptions, dates et motifs des médailles. */
export function presentMemberDetail(u: MemberWithRelations, companies: CompanyIndex = []) {
  return {
    ...presentMemberCard(u, companies),
    responsibilities: memberResponsibilities(u),
    awards: u.awards.map((a) => ({
      id: a.id,
      medal: presentMedal(a.medal, a.tier),
      reason: a.reason,
      awardedAt: a.awardedAt,
    })),
  };
}
