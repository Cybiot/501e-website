import type { UserStatus } from '@prisma/client';

/**
 * Deux notions distinctes à ne pas confondre :
 * - « affiché » : la fiche apparaît sur le site (annuaire, organigramme, carte, participants…) ;
 * - « membre » : la personne a les accès membre (espace membre, gestion, données réservées).
 *
 * Un membre en prison militaire (`jailed`) a perdu son rôle « 501e » : il reste affiché comme les
 * autres, mais n'a plus que les accès d'un visiteur.
 */
export const LISTED_STATUSES: UserStatus[] = ['member', 'admin', 'jailed'];

/** Fiche affichée sur le site (membre, admin ou membre en prison militaire). */
export const isListedStatus = (s: string | undefined) => LISTED_STATUSES.includes(s as UserStatus);

/** Accès membre (Membre ou Admin). Les autres connectés sont traités comme des visiteurs. */
export const isMemberStatus = (s: string | undefined) => s === 'member' || s === 'admin';
