import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RankBranch } from '@prisma/client';
import { prisma } from '../src/db.js';
import { refreshRankPrefixes } from '../src/lib/rank-prefix.js';
import { app, createMedal, createUser, mockDiscord, resetDb } from './helpers.js';

type Person = {
  id: string | null;
  anonymous: boolean;
  displayName: string | null;
  rank: { abbreviation: string } | null;
  medals: { name: string; tier: string | null }[];
  poles: { name: string; lead: boolean }[];
};
type Slot = { key: string; label: string; holders: Person[] };
type Chart = {
  staff: { name: string; slots: Slot[]; others: Person[] };
  companies: {
    slug: string;
    recruits: boolean;
    memberCount: number;
    command: Slot[];
    platoons: { name: string; leader: Slot; members: Person[] }[];
    unassignedLeaders: Person[];
    members: Person[];
  }[];
  discordUnavailable: boolean;
};

const names = (people: Person[]) =>
  people.map((p) => (p.anonymous ? `anonyme ${p.rank?.abbreviation ?? ''}`.trim() : p.displayName));

let order = 0;
const rank = (abbreviation: string, branch: RankBranch, name = abbreviation) =>
  prisma.rank.create({
    data: {
      name,
      abbreviation,
      branch,
      order: (order += 10),
      discordRoleId: `role-rank-${abbreviation}`,
    },
  });

async function setup() {
  order = 0;
  await prisma.company.create({
    data: {
      slug: 'etat-major',
      name: 'État-major',
      order: 0,
      headquarters: true,
      discordRoleId: 'role-em',
    },
  });
  await prisma.company.create({
    data: {
      slug: 'blood-wall',
      name: 'Blood Wall',
      order: 10,
      discordRoleId: 'role-bw',
      platoons: {
        create: [
          { name: '1st Platoon', order: 10, discordRoleId: 'role-1st' },
          { name: '2nd Platoon', order: 20, discordRoleId: 'role-bw-2nd' },
        ],
      },
    },
  });
  await prisma.company.create({
    data: {
      slug: 'steel-hawk',
      name: 'Steel Hawk',
      order: 20,
      discordRoleId: 'role-sh',
      platoons: { create: [{ name: '1st Platoon', discordRoleId: 'role-1st' }] },
    },
  });
  await prisma.company.create({
    data: {
      slug: 'camp-toccoa',
      name: 'Camp Toccoa',
      order: 99,
      discordRoleId: 'role-toccoa',
      platoons: { create: [{ name: 'Instructeurs', discordRoleId: 'role-instr' }] },
    },
  });
  const ranks = {
    pvt: await rank('Pvt.', 'toccoa'),
    pfc: await rank('Pfc.', 'enlisted'),
    sgt: await rank('Sgt.', 'platoon_leader'),
    msgt: await rank('M/Sgt.', 'xo'),
    cpt: await rank('Cpt.', 'co'),
    ltcol: await rank('Lt.Col.', 'staff', 'Lieutenant Colonel'),
    col: await rank('Col.', 'staff', 'Colonel'),
    vet: await rank('Vet.', 'veteran'),
  };
  await refreshRankPrefixes();
  const resp = async (
    name: string,
    kind: 'hierarchy' | 'pole',
    discordRoleId: string | null,
    rankBranch: RankBranch | null = null,
  ) =>
    prisma.responsibility.create({
      data: { name, description: '', kind, discordRoleId, rankBranch },
    });
  const co = await resp('CO - Commanding Officer', 'hierarchy', 'role-co');
  await resp('XO - Executive Officer', 'hierarchy', 'role-xo');
  const pl = await resp('PL - Platoon Leader', 'hierarchy', null, 'platoon_leader');
  const mp = await resp('Police militaire', 'pole', 'role-mp');
  const toccoaStaff = await resp('Staff Toccoa', 'pole', 'role-staff-toccoa');
  return { ranks, co, pl, mp, toccoaStaff };
}

/** Membre inscrit avec ses rôles, son grade et ses responsabilités. */
async function member(
  name: string,
  roles: string[],
  rankId: string,
  opts: {
    responsibilities?: string[];
    consent?: boolean;
    publicProfile?: boolean;
    unclaimed?: boolean;
  } = {},
) {
  const u = await createUser('member', {
    consent: opts.consent,
    publicProfile: opts.publicProfile,
  });
  return prisma.user.update({
    where: { id: u.id },
    data: {
      displayName: name,
      rankId,
      unclaimed: opts.unclaimed ?? false,
      discordRoleIds: { push: roles },
      responsibilities: {
        create: (opts.responsibilities ?? []).map((responsibilityId) => ({ responsibilityId })),
      },
    },
  });
}

const chart = async () => {
  const res = await request(app).get('/api/org-chart');
  expect(res.status).toBe(200);
  return res.body as Chart;
};

describe('Organigramme du régiment', () => {
  beforeEach(resetDb);

  it('range chaque membre à sa place et signale les postes vacants', async () => {
    const { ranks, co, pl, toccoaStaff } = await setup();
    await member('Col. Sink', ['role-em'], ranks.col.id);
    await member('Cpt. Nixon', ['role-bw', 'role-sh'], ranks.cpt.id, { responsibilities: [co.id] });
    await member('Sgt. Lipton', ['role-bw', 'role-1st'], ranks.sgt.id, {
      responsibilities: [pl.id],
    });
    await member('Sgt. Martin', ['role-bw'], ranks.sgt.id, { responsibilities: [pl.id] });
    await member('Pfc. Toye', ['role-bw', 'role-1st'], ranks.pfc.id);
    await member('Pfc. Perconte', ['role-bw'], ranks.pfc.id); // sans platoon : Camp Toccoa
    await member('Pfc. Webster', ['role-sh', 'role-1st'], ranks.pfc.id);
    await member('Pvt. Blithe', ['role-toccoa'], ranks.pvt.id);
    await member('Sgt. Instructeur', ['role-toccoa', 'role-instr'], ranks.sgt.id);
    await member('Pfc. Formateur', ['role-toccoa', 'role-staff-toccoa'], ranks.pfc.id, {
      responsibilities: [toccoaStaff.id],
    });
    await member('Vet. Nixon', ['role-bw', 'role-1st'], ranks.vet.id);

    const c = await chart();
    expect(c.discordUnavailable).toBe(false);
    expect(c.staff.slots.map((s) => [s.label, names(s.holders)])).toEqual([
      ['Colonel (Col.)', ['Sink']],
      ['Lieutenant Colonel (Lt.Col.)', []],
    ]);
    expect(c.companies.map((co) => co.slug)).toEqual(['blood-wall', 'steel-hawk', 'camp-toccoa']);

    const [bw, sh, toccoa] = c.companies;
    // Une seule compagnie par membre : la première dans l'ordre.
    expect(bw!.command.map((s) => [s.label, names(s.holders)])).toEqual([
      ['Commanding Officer (CO)', ['Nixon']],
      ['Executive Officer (XO)', []],
    ]);
    expect(bw!.platoons.map((p) => [p.name, names(p.leader.holders), names(p.members)])).toEqual([
      ['1st Platoon', ['Lipton'], ['Toye']],
      ['2nd Platoon', [], []],
    ]);
    expect(names(bw!.unassignedLeaders)).toEqual(['Martin']);
    expect(bw!.memberCount).toBe(4);
    expect(names(sh!.command.flatMap((s) => s.holders))).toEqual([]);
    expect(names(sh!.platoons[0]!.members)).toEqual(['Webster']);
    // Camp Toccoa : recrues et hommes du rang sans platoon, sans instructeurs ni vétérans.
    expect(toccoa!.recruits).toBe(true);
    expect(toccoa!.command).toEqual([]);
    expect(names(toccoa!.members)).toEqual(['Perconte', 'Blithe']);
  });

  it('anonymise les membres jamais connectés, au profil masqué ou sans consentement', async () => {
    const { ranks, co, mp } = await setup();
    const nixon = await member('Cpt. Nixon', ['role-bw', 'role-mp'], ranks.cpt.id, {
      responsibilities: [co.id, mp.id],
    });
    await prisma.responsibility.update({ where: { id: mp.id }, data: { leaderId: nixon.id } });
    const medal = await createMedal({ tiered: true });
    for (const tier of ['bronze', 'gold'] as const) {
      await prisma.medalAward.create({
        data: { userId: nixon.id, medalId: medal.id, reason: 'x', tier, announcedAt: new Date() },
      });
    }
    const hidden = await member('Pfc. Caché', ['role-bw', 'role-1st'], ranks.pfc.id, {
      publicProfile: false,
    });
    await prisma.medalAward.create({
      data: { userId: hidden.id, medalId: medal.id, reason: 'x', announcedAt: new Date() },
    });
    await member('Pfc. SansConsentement', ['role-bw', 'role-1st'], ranks.pfc.id, {
      consent: false,
    });
    await member('Pfc. NonRéclamé', ['role-bw', 'role-1st'], ranks.pfc.id, { unclaimed: true });
    // Jamais connecté : XO d'après ses rôles Discord.
    mockDiscord().guildOnlyMembers.set('g-xo', {
      discordId: 'g-xo',
      displayName: 'M/Sgt. Sand',
      avatarUrl: 'https://cdn.example/a.png',
      roles: ['role-member', 'role-bw', 'role-xo', ranks.msgt.discordRoleId!],
      joinedAt: null,
    });
    mockDiscord().guildOnlyMembers.set('g-visitor', {
      discordId: 'g-visitor',
      displayName: 'Curieux',
      avatarUrl: null,
      roles: ['role-bw'],
      joinedAt: null,
    });

    const c = await chart();
    const bw = c.companies.find((x) => x.slug === 'blood-wall')!;
    const [coSlot, xoSlot] = bw.command;
    expect(coSlot!.holders[0]).toMatchObject({
      id: nixon.id,
      anonymous: false,
      displayName: 'Nixon',
      medals: [{ name: medal.name, tier: 'gold' }],
      poles: [{ name: 'Responsable - Police militaire', lead: true }],
    });
    expect(xoSlot!.holders).toEqual([
      {
        id: null,
        anonymous: true,
        displayName: null,
        avatarUrl: null,
        rank: expect.objectContaining({ abbreviation: 'M/Sgt.' }),
        medals: [],
        poles: [],
      },
    ]);
    const soldiers = bw.platoons[0]!.members;
    expect(soldiers).toHaveLength(3);
    expect(
      soldiers.every(
        (p) => p.anonymous && p.id === null && p.displayName === null && p.medals.length === 0,
      ),
    ).toBe(true);
    // Aucun nom d'un membre anonyme ne fuit dans la réponse.
    const raw = JSON.stringify(c);
    for (const secret of ['Caché', 'SansConsentement', 'NonRéclamé', 'Sand', 'Curieux', hidden.id])
      expect(raw).not.toContain(secret);
  });

  it("s'affiche sans les membres jamais connectés quand Discord est indisponible", async () => {
    const { ranks } = await setup();
    await member('Pvt. Blithe', ['role-toccoa'], ranks.pvt.id);
    mockDiscord().guildOnlyMembers.set('g-1', {
      discordId: 'g-1',
      displayName: 'X',
      avatarUrl: null,
      roles: ['role-member', 'role-toccoa'],
      joinedAt: null,
    });
    mockDiscord().failNext = 1;
    const c = await chart();
    expect(c.discordUnavailable).toBe(true);
    expect(names(c.companies.find((x) => x.recruits)!.members)).toEqual(['Blithe']);
  });
});
