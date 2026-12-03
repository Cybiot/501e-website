/** Outils communs aux formulaires du pôle Orga event. */

/** Limite d'une image envoyée (cf. API). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Image choisie dans la bibliothèque (null : aucune). */
export interface ImageChoice {
  id: string;
  url: string;
}

/** Image actuelle d'un event ou d'une campagne, à partir de son identifiant et de son URL. */
export const choiceOf = (id: string | null, url: string | null): ImageChoice | null => (id && url ? { id, url } : null);

const pad = (n: number) => String(n).padStart(2, '0');

/** Date ISO → valeur d'un <input type="datetime-local"> (heure locale du navigateur). */
export function toLocalInput(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Valeur d'un <input type="datetime-local"> → date ISO (null si invalide). */
export function fromLocalInput(value: string) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
