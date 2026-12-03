import { describe, expect, it } from 'vitest';
import { buildIcs, CalendarEvent, googleCalendarUrl, videoEmbed } from './event-ui';

const ev: CalendarEvent = {
  id: 'abc',
  name: 'Opération Overlord, phase 1; débarquement',
  description: 'Briefing à 20h45.\nVocal obligatoire.',
  startsAt: '2026-11-20T20:00:00.000Z',
  url: 'https://501e.fr/evenements/abc',
};

describe('buildIcs', () => {
  const ics = buildIcs(ev, new Date('2026-11-17T10:00:00Z'));

  it('produit un VEVENT de 3 h en UTC, avec des fins de ligne CRLF', () => {
    expect(ics).toContain('DTSTART:20261120T200000Z\r\n');
    expect(ics).toContain('DTEND:20261120T230000Z\r\n');
    expect(ics).toContain('UID:event-abc@501e');
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR')).toBe(true);
  });

  it('échappe virgules, points-virgules et retours à la ligne', () => {
    expect(ics).toContain('SUMMARY:Opération Overlord\\, phase 1\\; débarquement');
    expect(ics.replace(/\r\n /g, '')).toContain('Briefing à 20h45.\\nVocal obligatoire.');
  });

  it('replie les lignes longues', () => {
    expect(ics.split('\r\n').every((l) => l.length <= 61)).toBe(true);
  });
});

describe('googleCalendarUrl', () => {
  it('renseigne le titre et le créneau', () => {
    const u = new URL(googleCalendarUrl(ev));
    expect(u.searchParams.get('text')).toBe(ev.name);
    expect(u.searchParams.get('dates')).toBe('20261120T200000Z/20261120T230000Z');
  });
});

describe('videoEmbed', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?t=90', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90'],
    ['https://youtube.com/live/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1h2m3s', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=3723'],
  ])('YouTube : %s', (url, src) => {
    expect(videoEmbed(url, '501e.fr')).toEqual({ provider: 'youtube', src });
  });

  it('Twitch : VOD et clip, avec le parent', () => {
    expect(videoEmbed('https://www.twitch.tv/videos/123456789', '501e.fr')?.src).toBe(
      'https://player.twitch.tv/?video=123456789&parent=501e.fr&autoplay=false',
    );
    expect(videoEmbed('https://www.twitch.tv/chaine/clip/BraveClip-abc_12', '501e.fr')?.src).toBe(
      'https://clips.twitch.tv/embed?clip=BraveClip-abc_12&parent=501e.fr&autoplay=false',
    );
  });

  it.each([
    'https://example.com/video.mp4',
    'javascript:alert(1)',
    'pas une url',
    'https://www.youtube.com/watch?v="><script>',
    'https://www.twitch.tv/chaine',
  ])('refuse %s', (url) => {
    expect(videoEmbed(url, '501e.fr')).toBeNull();
  });
});
