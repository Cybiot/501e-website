/**
 * Rôles Discord fictifs utilisés en mode démo (DISCORD_MODE=mock) et par le seed.
 * En mode live, ces identifiants ne sont jamais utilisés : tout vient du .env et de l'admin.
 */
export const MOCK_ROLES = {
  member: { id: 'mock-role-membre', name: '501e', color: 0x6b7f3a },
  admin: { id: 'mock-role-etat-major', name: 'État-major', color: 0xc9a24b },
  recruit: { id: 'mock-role-recrue', name: 'Recrue', color: 0x8a8f80 },
  /** Anciens membres : associé au grade « Vet. », donne les mêmes accès que « 501e ». */
  veteran: { id: 'mock-role-veteran', name: 'Vétéran', color: 0x7a6a4f },
  /** Donné par la police militaire à la place de « 501e » : fiche visible, accès d'un visiteur. */
  prison: { id: 'mock-role-prison', name: 'Prison militaire', color: 0x8b2e2e },
} as const;

export const MOCK_RANK_ROLES = [
  { key: 'pvt', id: 'mock-rank-pvt', name: 'Private' },
  { key: 'pfc', id: 'mock-rank-pfc', name: 'Private First Class' },
  { key: 'cpl', id: 'mock-rank-cpl', name: 'Corporal' },
  { key: 't5', id: 'mock-rank-t5', name: 'Corporal Tech' },
  { key: 't4', id: 'mock-rank-t4', name: 'Sergeant Tech' },
  { key: 't3', id: 'mock-rank-t3', name: 'Staff Sergeant Tech' },
  { key: 'sgt', id: 'mock-rank-sgt', name: 'Sergeant' },
  { key: 'ssgt', id: 'mock-rank-ssgt', name: 'Staff Sergeant' },
  { key: 'sfc', id: 'mock-rank-sfc', name: 'Sergeant First Class' },
  { key: '1sgt', id: 'mock-rank-1sgt', name: '1st Sergeant' },
  { key: 'msgt', id: 'mock-rank-msgt', name: 'Master Sergeant' },
  { key: '2lt', id: 'mock-rank-2lt', name: '2nd Lieutenant' },
  { key: '1lt', id: 'mock-rank-1lt', name: '1st Lieutenant' },
  { key: 'cpt', id: 'mock-rank-cpt', name: 'Captain' },
  { key: 'mjr', id: 'mock-rank-mjr', name: 'Major' },
  { key: 'ltcol', id: 'mock-rank-ltcol', name: 'Lieutenant Colonel' },
  { key: 'col', id: 'mock-rank-col', name: 'Colonel' },
] as const;

export const MOCK_RESPONSIBILITY_ROLES = [
  { key: 'em', id: 'mock-resp-em', name: 'EM - État-major' },
  { key: 'co', id: 'mock-resp-co', name: 'CO - Commanding Officer' },
  { key: 'xo', id: 'mock-resp-xo', name: 'XO - Executive Officer' },
  { key: 'toccoa', id: 'mock-resp-toccoa', name: 'Staff Toccoa' },
  { key: 'recr', id: 'mock-resp-recruteur', name: 'Recruteur' },
  { key: 'event', id: 'mock-resp-event', name: 'Organisateur Event' },
  { key: 'medailles', id: 'mock-resp-komite-medailles', name: 'Komité des médailles' },
  { key: 'mp', id: 'mock-resp-police-militaire', name: 'Police militaire' },
] as const;

/** Rôles de compagnie (par slug, cf. table Company créée par migration). */
export const MOCK_COMPANY_ROLES = [
  { slug: 'steel-hawk', id: 'mock-company-steel-hawk', name: 'Baker Company - Steel Hawk' },
  { slug: 'blood-wall', id: 'mock-company-blood-wall', name: 'Dog Company - Blood Wall' },
  { slug: 'sledge-hammer', id: 'mock-company-sledge-hammer', name: 'Fox Company - Sledge Hammer' },
  { slug: 'camp-toccoa', id: 'mock-company-camp-toccoa', name: 'Camp Toccoa' },
] as const;

/**
 * Rôles de platoon (compagnie par slug), comme sur le serveur : 3 platoons pour Blood Wall et
 * Steel Hawk, 1 pour Sledge Hammer, une seule liste de recrues pour Toccoa. « 1st Platoon » est
 * partagé entre compagnies. Les instructeurs Toccoa réutilisent le rôle Staff Toccoa.
 */
export const MOCK_PLATOON_ROLES = [
  { slug: 'steel-hawk', platoon: "Platoon d'assaut", id: 'mock-platoon-sh-assaut', name: "Steel Hawk - Platoon d'assaut" },
  { slug: 'steel-hawk', platoon: 'Platoon de soutien', id: 'mock-platoon-sh-soutien', name: 'Steel Hawk - Platoon de soutien' },
  { slug: 'steel-hawk', platoon: 'Platoon de reconnaissance', id: 'mock-platoon-sh-recon', name: 'Steel Hawk - Platoon de reconnaissance' },
  { slug: 'blood-wall', platoon: '1st Platoon', id: 'mock-platoon-1', name: '1st Platoon' },
  { slug: 'blood-wall', platoon: '2nd Platoon', id: 'mock-platoon-2', name: '2nd Platoon' },
  { slug: 'blood-wall', platoon: '3rd Platoon', id: 'mock-platoon-3', name: '3rd Platoon' },
  { slug: 'sledge-hammer', platoon: '1st Platoon', id: 'mock-platoon-1', name: '1st Platoon' },
  { slug: 'camp-toccoa', platoon: 'Recrues', id: 'mock-platoon-toccoa-recrues', name: 'Toccoa - Recrues' },
] as const;

/** Membres du serveur fictif qui ne se sont jamais connectés au site (démo du mode dégradé). */
export const MOCK_GUILD_ONLY_MEMBERS = [
  {
    discordId: 'mock-guild-renard',
    displayName: 'Renard',
    avatarUrl: null,
    roles: [MOCK_ROLES.member.id, 'mock-rank-pfc'],
    joinedAt: new Date('2025-03-14T00:00:00Z'),
  },
  {
    discordId: 'mock-guild-mistral',
    displayName: 'Mistral',
    avatarUrl: null,
    roles: [MOCK_ROLES.member.id, 'mock-rank-cpl'],
    joinedAt: new Date('2024-11-02T00:00:00Z'),
  },
  {
    discordId: 'mock-guild-visiteur',
    displayName: 'Visiteur Curieux',
    avatarUrl: null,
    roles: [],
    joinedAt: new Date('2026-10-20T00:00:00Z'),
  },
] as const;
