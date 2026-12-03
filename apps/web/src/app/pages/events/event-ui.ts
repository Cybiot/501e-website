/** Fonctions pures de la fiche d'un event : ajout à l'agenda et intégration de la vidéo. */

/** Les events n'ont pas d'heure de fin : on réserve ce créneau dans l'agenda. */
export const EVENT_DURATION_HOURS = 3;

export interface CalendarEvent {
  id: string;
  name: string;
  description: string | null;
  startsAt: string;
  /** URL absolue de la fiche. */
  url: string;
}

/** Date au format iCalendar UTC : 20261116T200000Z. */
const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

const icsText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Replie les lignes longues (RFC 5545 : 75 octets max, suite préfixée d'un espace). */
const fold = (line: string) => {
  // Découpe par caractère (pas par unité UTF-16) pour ne pas couper un emoji en deux.
  const chars = Array.from(line);
  const parts: string[] = [];
  for (let i = 0; i < chars.length; i += 60) parts.push(chars.slice(i, i + 60).join(''));
  return parts.join('\r\n ');
};

const bounds = (e: CalendarEvent) => {
  const start = new Date(e.startsAt);
  return { start, end: new Date(start.getTime() + EVENT_DURATION_HOURS * 3_600_000) };
};

const details = (e: CalendarEvent) => [e.description?.slice(0, 600), e.url].filter(Boolean).join('\n\n');

/** Contenu d'un fichier .ics (un seul VEVENT). */
export function buildIcs(e: CalendarEvent, now = new Date()): string {
  const { start, end } = bounds(e);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//501e//Events//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:event-${e.id}@501e`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(e.name)}`,
    `DESCRIPTION:${icsText(details(e))}`,
    `URL:${e.url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .map(fold)
    .join('\r\n');
}

/** Lien data: téléchargeable, sans requête serveur. */
export const icsHref = (e: CalendarEvent, now = new Date()) =>
  `data:text/calendar;charset=utf-8,${encodeURIComponent(buildIcs(e, now))}`;

/** Lien « Ajouter à Google Agenda ». */
export function googleCalendarUrl(e: CalendarEvent): string {
  const { start, end } = bounds(e);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.name,
    dates: `${icsDate(start)}/${icsDate(end)}`,
    details: details(e),
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

export interface VideoEmbed {
  provider: 'youtube' | 'twitch';
  src: string;
}

/**
 * URL de lecteur intégrable pour une vidéo YouTube ou Twitch (VOD / clip), sinon null.
 * `host` : nom d'hôte du site, exigé par Twitch (paramètre `parent`).
 */
export function videoEmbed(raw: string, host: string): VideoEmbed | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const hostname = url.hostname.replace(/^(www\.|m\.)/, '');
  const path = url.pathname.split('/').filter(Boolean);
  const id = /^[\w-]{6,}$/;

  let yt: string | undefined;
  if (hostname === 'youtu.be') yt = path[0];
  else if (hostname === 'youtube.com' || hostname === 'youtube-nocookie.com') {
    if (path[0] === 'watch') yt = url.searchParams.get('v') ?? undefined;
    else if (['embed', 'live', 'shorts', 'v'].includes(path[0])) yt = path[1];
  }
  if (yt && id.test(yt)) {
    const start = parseStart(url.searchParams.get('t') ?? url.searchParams.get('start'));
    return { provider: 'youtube', src: `https://www.youtube-nocookie.com/embed/${yt}${start ? `?start=${start}` : ''}` };
  }

  const parent = encodeURIComponent(host);
  if (hostname === 'twitch.tv' && path[0] === 'videos' && /^\d+$/.test(path[1] ?? '')) {
    return { provider: 'twitch', src: `https://player.twitch.tv/?video=${path[1]}&parent=${parent}&autoplay=false` };
  }
  const clip =
    hostname === 'clips.twitch.tv' ? path[0] : hostname === 'twitch.tv' && path[1] === 'clip' ? path[2] : undefined;
  if (clip && id.test(clip)) {
    return { provider: 'twitch', src: `https://clips.twitch.tv/embed?clip=${clip}&parent=${parent}&autoplay=false` };
  }
  return null;
}

/** « 90 », « 90s », « 1m30s », « 1h2m3s » → secondes. */
function parseStart(t: string | null): number {
  if (!t) return 0;
  if (/^\d+s?$/.test(t)) return parseInt(t, 10);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  return m ? +(m[1] ?? 0) * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0) : 0;
}
