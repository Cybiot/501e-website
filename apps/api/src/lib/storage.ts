import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';
import { randomToken } from './crypto.js';
import { badRequest } from './errors.js';

const ROOT = resolve(config.STORAGE_DIR);

/** Résout une clé de stockage en chemin absolu, en refusant toute traversée de répertoire. */
function pathFor(key: string) {
  if (!/^[a-z]+\/[A-Za-z0-9_-]+\.(webp|png)$/.test(key)) throw badRequest('Clé de fichier invalide.');
  const p = resolve(ROOT, key);
  if (!p.startsWith(ROOT + sep)) throw badRequest('Clé de fichier invalide.');
  return p;
}

export async function putFile(key: string, data: Buffer) {
  const p = pathFor(key);
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, data);
}

export const readStoredFile = (key: string) => readFile(pathFor(key));

export async function deleteFile(key: string) {
  await rm(pathFor(key), { force: true });
}

const ALLOWED_PHOTO = new Set(['jpeg', 'png', 'webp']);

/**
 * Garde-fou contre les « bombes de décompression » : un fichier de quelques Ko peut annoncer
 * des dizaines de milliers de pixels de côté et occuper des Go en mémoire une fois décodé.
 * 40 Mpx couvrent largement une capture 4K (8,3 Mpx) ou une photo d'appareil récent.
 */
export const MAX_INPUT_PIXELS = 40_000_000;
const DECODE = { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS } as const;
/** Lecture de l'en-tête seul (aucun pixel décodé) : sans limite, pour pouvoir expliquer le refus. */
const HEADER = { failOn: 'error', limitInputPixels: false } as const;

/** Refuse une image trop grande d'après son en-tête, avant tout décodage. */
function assertDecodable(meta: sharp.Metadata) {
  const { width = 0, height = 0 } = meta;
  // Dimensions absentes (SVG sans taille) : la limite de décodage de sharp s'applique quand même.
  if (width * height > MAX_INPUT_PIXELS) {
    throw badRequest(`Image trop grande (${MAX_INPUT_PIXELS / 1_000_000} mégapixels maximum).`);
  }
}

/**
 * Image personnalisée : vérification du type réel (et non de l'extension), réencodage en WebP,
 * suppression des métadonnées (EXIF, GPS…) et nom de fichier aléatoire.
 */
export async function storeProfileImage(input: Buffer): Promise<string> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(input, HEADER).metadata();
  } catch {
    throw badRequest('Fichier image illisible.');
  }
  if (!meta.format || !ALLOWED_PHOTO.has(meta.format)) {
    throw badRequest('Format non autorisé (JPG, PNG ou WebP uniquement).');
  }
  assertDecodable(meta);
  const out = await sharp(input, { ...DECODE })
    .rotate() // applique l'orientation EXIF avant de supprimer les métadonnées
    .resize(600, 800, { fit: 'cover', position: 'attention' })
    .webp({ quality: 85 })
    .toBuffer(); // sharp n'écrit aucune métadonnée par défaut
  const key = `avatars/${randomToken(18)}.webp`;
  await putFile(key, out);
  return key;
}

/** Image de médaille/ruban : PNG, WebP ou SVG, rastérisée en PNG (neutralise tout script SVG). */
export async function storeMedalImage(input: Buffer): Promise<string> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(input, HEADER).metadata();
  } catch {
    throw badRequest('Fichier image illisible.');
  }
  if (!meta.format || !['png', 'webp', 'svg'].includes(meta.format)) {
    throw badRequest('Format non autorisé (PNG, WebP ou SVG).');
  }
  assertDecodable(meta);
  const out = await sharp(input, { ...DECODE, density: 300 })
    .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const key = `medals/${randomToken(18)}.png`;
  await putFile(key, out);
  return key;
}

/** Image JPG, PNG ou WebP réencodée en WebP sans métadonnées, réduite pour tenir dans `maxSide` px sans recadrage. */
async function storeWebp(input: Buffer, dir: string, maxSide: number, quality: number) {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(input, HEADER).metadata();
  } catch {
    throw badRequest('Fichier image illisible.');
  }
  if (!meta.format || !ALLOWED_PHOTO.has(meta.format)) {
    throw badRequest('Format non autorisé (JPG, PNG ou WebP uniquement).');
  }
  assertDecodable(meta);
  const { data, info } = await sharp(input, { ...DECODE })
    .rotate()
    .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });
  const key = `${dir}/${randomToken(18)}.webp`;
  await putFile(key, data);
  return { key, width: info.width, height: info.height };
}

/** Image d'event ou de campagne (visuel, tableau des scores, carte des opérations), 2400 px maximum. */
export const storeEventImage = (input: Buffer) => storeWebp(input, 'events', 2400, 85);

/** Édition du journal d'une campagne (stockage dédié, public), 2400 px maximum. */
export const storeJournalImage = (input: Buffer) => storeWebp(input, 'journal', 2400, 85);

/**
 * Capture d'écran d'un dossier militaire (stockage privé `mp/`) : 2560 px et qualité élevée,
 * pour que le texte d'une conversation reste lisible.
 */
export const storeMilitaryScreenshot = (input: Buffer) => storeWebp(input, 'mp', 2560, 90);

/** Supprime des fichiers sans interrompre l'appelant (fichier déjà absent, disque indisponible…). */
export async function deleteFilesQuietly(keys: string[], log: (err: Error, key: string) => void) {
  for (const key of keys) await deleteFile(key).catch((err: Error) => log(err, key));
}

export const fileUrl = (key: string) => `/api/files/${key}`;
