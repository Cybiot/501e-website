import { InjectionToken } from '@angular/core';

/**
 * Où vivent les pages Attribution des médailles, Catalogue et Grades : l'administration
 * (par défaut) ou la page de gestion du Komité des médailles, qui les reprend telles quelles.
 */
export interface MedalsSection {
  /** Préfixe des appels API (ex. « /admin »). */
  api: string;
  awards: string;
  /** Annonce Discord : médailles et promotions à annoncer, historique. */
  announcements: string;
  catalog: string;
  memberAwards: string;
  ranks: string;
  /** Lien vers les paramètres (administration uniquement). */
  settings: string | null;
}

export const ADMIN_MEDALS_SECTION: MedalsSection = {
  api: '/admin',
  awards: '/admin/medailles',
  announcements: '/admin/medailles/annonce',
  catalog: '/admin/medailles/catalogue',
  memberAwards: '/admin/medailles/membres',
  ranks: '/admin/grades',
  settings: '/admin/parametres',
};

export const KOMITE_MEDALS_SECTION: MedalsSection = {
  api: '/gestion/komite-des-medailles',
  awards: '/gestion/komite-des-medailles',
  announcements: '/gestion/komite-des-medailles/annonce',
  catalog: '/gestion/komite-des-medailles/catalogue',
  memberAwards: '/gestion/komite-des-medailles/membres',
  ranks: '/gestion/komite-des-medailles/grades',
  settings: null,
};

export const MEDALS_SECTION = new InjectionToken<MedalsSection>('MEDALS_SECTION', {
  factory: () => ADMIN_MEDALS_SECTION,
});
