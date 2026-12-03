/** Pôles disposant d'une page de gestion (menu latéral du header). */
export interface ManagementPole {
  slug: string;
  label: string;
  /** Abréviation affichée dans l'organigramme. */
  short: string;
  /** Nom d'icône de shared/icon.component.ts */
  icon: string;
  /** Reconnaissance du pôle par son nom (même règle que l'API, lib/management.ts). */
  match: RegExp;
}

export const MANAGEMENT_POLES: readonly ManagementPole[] = [
  { slug: 'recrutement', label: 'Recrutement', short: 'Recrut.', icon: 'users', match: /recrut/ },
  { slug: 'toccoa', label: 'Toccoa', short: 'TC Staff', icon: 'graduation', match: /toccoa/ },
  { slug: 'komite-des-medailles', label: 'Komité des médailles', short: 'Komité', icon: 'award', match: /medaille/ },
  { slug: 'police-militaire', label: 'Police militaire', short: 'PM', icon: 'shield', match: /police militaire|^mp\b/ },
  { slug: 'orga-event', label: 'Orga event', short: 'Orga. Events', icon: 'calendar', match: /event|evenement/ },
];

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

/** Icône d'un pôle d'après son nom (celle du menu des pôles), « shield » par défaut. */
export const poleIcon = (name: string): string =>
  MANAGEMENT_POLES.find((p) => p.match.test(normalize(name)))?.icon ?? 'shield';

/** Nom abrégé d'un pôle d'après son nom (organigramme), le nom lui-même par défaut. */
export const poleShortName = (name: string): string =>
  MANAGEMENT_POLES.find((p) => p.match.test(normalize(name)))?.short ?? name;
