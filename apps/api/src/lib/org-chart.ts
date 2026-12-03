import type { Rank } from '@prisma/client';
import { prisma } from '../db.js';
import { logger } from './logger.js';
import {
  type CommandRole,
  commandOf,
  inPlatoon,
  isStaffRank,
  isVeteranRank,
  memberInclude,
  type MemberWithRelations,
  presentMemberCard,
  presentRank,
  rankSortKey,
  sharedPlatoonRoles,
  TOCCOA_SLUG,
} from './presenters.js';
import { listUnregisteredGuildMembers } from './unregistered-members.js';
import { LISTED_STATUSES } from './member-status.js';

/**
 * Organigramme du régiment (page « La communauté », public) : spécifications techniques § 8.1.
 *
 * - État-major : un poste par grade de la branche « staff » (Col., Lt.Col.), au-dessus des compagnies.
 * - Compagnies de combat (ordre `Company.order`) : CO, XO, puis chaque platoon (PL et hommes du rang).
 * - Camp Toccoa : recrues seulement (instructeurs exclus), et tout homme du rang sans platoon.
 * - Un membre n'apparaît qu'une fois (première compagnie dans l'ordre) ; vétérans exclus.
 * - Anonyme (jamais connecté, fiche non réclamée, profil masqué, sans consentement) : grade et place
 *   conservés, ni nom, ni avatar, ni médailles, ni pôles, ni lien — quel que soit le visiteur.
 */

export interface OrgPerson {
  /** Identifiant de la fiche publique ; null pour un membre anonyme. */
  id: string | null;
  anonymous: boolean;
  displayName: string | null;
  avatarUrl: string | null;
  rank: ReturnType<typeof presentRank>;
  medals: { id: string; name: string; imageUrl: string; imageScale: number; tier: string | null }[];
  /** Pôles : « Responsable - <pôle> » pour un chef de pôle. */
  poles: { name: string; lead: boolean }[];
}

/** Poste de la hiérarchie : aucun titulaire = poste vacant ; plusieurs = côte à côte. */
export interface OrgSlot {
  key: string;
  label: string;
  holders: OrgPerson[];
}

export interface OrgCompany {
  slug: string;
  name: string;
  /** Camp Toccoa : liste de recrues, sans hiérarchie ni poste vacant. */
  recruits: boolean;
  memberCount: number;
  command: OrgSlot[];
  platoons: { id: string; name: string; leader: OrgSlot; members: OrgPerson[] }[];
  /** PL sans rôle de platoon. */
  unassignedLeaders: OrgPerson[];
  /** Recrues (Camp Toccoa uniquement). */
  members: OrgPerson[];
}

export interface OrgChart {
  staff: { name: string; slots: OrgSlot[]; others: OrgPerson[] };
  companies: OrgCompany[];
  /** Discord injoignable : les membres jamais connectés manquent. */
  discordUnavailable: boolean;
}

const COMMAND_LABELS: Record<CommandRole, string> = {
  co: 'Commanding Officer (CO)',
  xo: 'Executive Officer (XO)',
  pl: 'Platoon Leader (PL)',
};

/** Personne à placer, inscrite ou non, avant présentation. */
interface Candidate {
  roles: string[];
  rank: Rank | null;
  command: CommandRole | null;
  toccoaStaff: boolean;
  person: OrgPerson;
}

const anonymous = (rank: Rank | null): OrgPerson => ({
  id: null,
  anonymous: true,
  displayName: null,
  avatarUrl: null,
  rank: presentRank(rank),
  medals: [],
  poles: [],
});

const isAnonymous = (u: MemberWithRelations) =>
  u.unclaimed || !u.publicProfileEnabled || !u.consentAcceptedAt;

/** Grade décroissant, puis nom ; les anonymes après les membres nommés de même grade. */
function byRankThenName(a: Candidate, b: Candidate) {
  return (
    rankSortKey(b.rank) - rankSortKey(a.rank) ||
    Number(a.person.anonymous) - Number(b.person.anonymous) ||
    (a.person.displayName ?? '').localeCompare(b.person.displayName ?? '', 'fr', {
      sensitivity: 'base',
    })
  );
}

export async function buildOrgChart(): Promise<OrgChart> {
  const [companies, ranks, responsibilities, users] = await Promise.all([
    prisma.company.findMany({
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
      include: { platoons: { orderBy: [{ order: 'asc' }, { name: 'asc' }] } },
    }),
    prisma.rank.findMany({ orderBy: { order: 'desc' } }),
    prisma.responsibility.findMany(),
    prisma.user.findMany({
      where: { status: { in: LISTED_STATUSES }, deletedAt: null },
      include: memberInclude,
    }),
  ]);

  let discordUnavailable = false;
  let unregistered: Awaited<ReturnType<typeof listUnregisteredGuildMembers>> = [];
  try {
    unregistered = await listUnregisteredGuildMembers();
  } catch (err) {
    discordUnavailable = true;
    logger.warn({ err: (err as Error).message }, 'Organigramme : membres Discord indisponibles');
  }

  const isToccoaPole = (name: string) => /toccoa/i.test(name);
  const candidates: Candidate[] = [];
  for (const u of users) {
    if (isVeteranRank(u.rank)) continue;
    const names = u.responsibilities.map((r) => r.responsibility.name);
    const card = isAnonymous(u) ? null : presentMemberCard(u);
    candidates.push({
      roles: u.discordRoleIds,
      rank: u.rank,
      command: commandOf(names),
      toccoaStaff: u.responsibilities.some(
        (r) => r.responsibility.kind === 'pole' && isToccoaPole(r.responsibility.name),
      ),
      person: !card
        ? anonymous(u.rank)
        : {
            id: u.id,
            anonymous: false,
            displayName: card.displayName,
            avatarUrl: card.avatarUrl,
            rank: card.rank,
            medals: card.medals.map(({ medal: m }) => ({
              id: m.id,
              name: m.name,
              imageUrl: m.imageUrl,
              imageScale: m.imageScale,
              tier: m.tier,
            })),
            poles: card.responsibilities
              .filter((r) => r.kind === 'pole')
              .map((r) => ({ name: r.name, lead: r.lead })),
          },
    });
  }
  for (const m of unregistered) {
    if (isVeteranRank(m.rank)) continue;
    // Responsabilités déduites des rôles Discord (et de la branche du grade, cf. synchronisation).
    const held = responsibilities.filter(
      (r) =>
        (r.discordRoleId && m.roles.includes(r.discordRoleId)) ||
        (r.rankBranch && r.rankBranch === m.rank?.branch),
    );
    candidates.push({
      roles: m.roles,
      rank: m.rank,
      command: commandOf(held.map((r) => r.name)),
      toccoaStaff: held.some((r) => r.kind === 'pole' && isToccoaPole(r.name)),
      person: anonymous(m.rank),
    });
  }
  candidates.sort(byRankThenName);

  const shared = sharedPlatoonRoles(companies.flatMap((c) => c.platoons));
  const headquarters = companies.find((c) => c.headquarters);
  const toccoa = companies.find((c) => c.slug === TOCCOA_SLUG);
  const combat = companies.filter((c) => !c.headquarters && c !== toccoa);
  const instructors = toccoa?.platoons.find((p) => /instructeur/i.test(p.name));

  const staffRanks = ranks.filter(isStaffRank);
  const staffSlots: OrgSlot[] = staffRanks.map((r) => ({
    key: r.id,
    label: `${r.name} (${r.abbreviation})`,
    holders: [],
  }));
  const staffOthers: OrgPerson[] = [];
  const out = combat.map((c) => ({
    company: c,
    view: {
      slug: c.slug,
      name: c.name,
      recruits: false,
      memberCount: 0,
      command: (['co', 'xo'] as const).map((k) => ({
        key: k,
        label: COMMAND_LABELS[k],
        holders: [] as OrgPerson[],
      })),
      platoons: c.platoons.map((p) => ({
        id: p.id,
        name: p.name,
        leader: { key: 'pl', label: COMMAND_LABELS.pl, holders: [] as OrgPerson[] },
        members: [] as OrgPerson[],
      })),
      unassignedLeaders: [] as OrgPerson[],
      members: [] as OrgPerson[],
    } satisfies OrgCompany,
  }));
  const recruits: OrgCompany = {
    slug: toccoa?.slug ?? TOCCOA_SLUG,
    name: toccoa?.name ?? 'Camp Toccoa',
    recruits: true,
    memberCount: 0,
    command: [],
    platoons: [],
    unassignedLeaders: [],
    members: [],
  };

  const has = (roles: string[], id: string | null) => !!id && roles.includes(id);
  for (const c of candidates) {
    if (isStaffRank(c.rank)) {
      staffSlots.find((s) => s.key === c.rank!.id)!.holders.push(c.person);
      continue;
    }
    const entry = out.find(
      ({ company }) =>
        has(c.roles, company.discordRoleId) ||
        company.platoons.some((p) => inPlatoon(c.roles, company, p, shared)),
    );
    if (entry) {
      const { company, view } = entry;
      const index = company.platoons.findIndex((p) => inPlatoon(c.roles, company, p, shared));
      const platoon = index < 0 ? null : view.platoons[index]!;
      if (c.command === 'co' || c.command === 'xo') {
        view.command.find((s) => s.key === c.command)!.holders.push(c.person);
      } else if (c.command === 'pl') {
        if (platoon) platoon.leader.holders.push(c.person);
        else view.unassignedLeaders.push(c.person);
      } else if (platoon) {
        platoon.members.push(c.person);
      } else {
        // Homme du rang sans platoon : encore en formation, au Camp Toccoa.
        recruits.members.push(c.person);
        continue;
      }
      view.memberCount++;
      continue;
    }
    // Rattaché seulement à l'état-major (sans grade « staff ») : affiché sous le Col. et le Lt.Col.
    if (
      headquarters &&
      has(c.roles, headquarters.discordRoleId) &&
      !has(c.roles, toccoa?.discordRoleId ?? null)
    ) {
      staffOthers.push(c.person);
      continue;
    }
    // Instructeurs du camp : jamais parmi les recrues (ils ont leur page de pôle).
    const instructor =
      c.toccoaStaff ||
      (!!toccoa && !!instructors && inPlatoon(c.roles, toccoa, instructors, shared));
    if (!instructor) recruits.members.push(c.person);
  }
  recruits.memberCount = recruits.members.length;

  return {
    staff: { name: headquarters?.name ?? 'État-major', slots: staffSlots, others: staffOthers },
    companies: [
      ...out.map((o) => o.view),
      ...(toccoa || recruits.members.length ? [recruits] : []),
    ],
    discordUnavailable,
  };
}
