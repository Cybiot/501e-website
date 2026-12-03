import { describe, expect, it } from 'vitest';
import { EventOutcome, EventSummary } from '../../core/models';
import { campaignProgress, campaignVerdict, countdownLabel, daysUntil } from './campaign-ui';

const today = new Date(2026, 10, 16).getTime();
const ev = (id: string, day: number, outcome: EventOutcome | null = null): EventSummary => ({
  id,
  name: id,
  startsAt: new Date(2026, 10, day, 21).toISOString(),
  outcome,
  imageUrl: null,
  coverUrl: null,
  campaign: null,
  participantsCount: 0,
});

describe('campaignProgress', () => {
  it('compte les opérations jouées, le bilan et la prochaine opération', () => {
    const p = campaignProgress(
      [ev('a', 2, 'major_victory'), ev('b', 9, 'minor_defeat'), ev('c', 12, 'draw'), ev('e', 30), ev('d', 16)],
      today,
    );
    expect(p).toMatchObject({ total: 5, played: 3, victories: 1, draws: 1, defeats: 1, decided: 3 });
    // L'event du jour reste « à venir » et passe avant celui du 30.
    expect(p.next?.id).toBe('d');
    expect(p.balance).toBeCloseTo((2 - 1 + 0) / 6);
  });

  it('reste neutre sans aucun résultat', () => {
    const p = campaignProgress([ev('a', 20)], today);
    expect(p).toMatchObject({ played: 0, decided: 0, balance: 0 });
  });

  it('borne le rapport de force entre -1 et 1', () => {
    expect(campaignProgress([ev('a', 1, 'major_victory')], today).balance).toBe(1);
    expect(campaignProgress([ev('a', 1, 'major_defeat')], today).balance).toBe(-1);
  });
});

describe('campaignVerdict', () => {
  it('donne le dénouement selon le rapport de force', () => {
    const verdict = (...o: EventOutcome[]) =>
      campaignVerdict(campaignProgress(o.map((x, i) => ev(String(i), 1, x)), today))?.label;
    expect(verdict('minor_victory', 'draw')).toBe('Victoire 501e');
    expect(verdict('major_defeat', 'minor_victory')).toBe('Défaite');
    expect(verdict('minor_victory', 'minor_defeat')).toBe('Match nul');
    expect(campaignVerdict(campaignProgress([ev('a', 1)], today))).toBeNull();
  });
});

describe('countdownLabel', () => {
  const now = new Date(2026, 10, 16, 14, 0).getTime();
  const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
  it('formule le délai selon la proximité', () => {
    expect(countdownLabel(at(16, 13), now)).toEqual({ text: 'En cours', soon: true });
    expect(countdownLabel(at(16, 14, 25), now).text).toBe('dans 25 min');
    expect(countdownLabel(at(16, 21), now).text).toBe('ce soir à 21 h');
    expect(countdownLabel(at(16, 16, 30), now).text).toBe("aujourd'hui à 16 h30");
    expect(countdownLabel(at(17, 21), now).text).toBe('demain à 21 h');
    expect(countdownLabel(at(19, 18), now)).toEqual({ text: 'dans 3 j 4 h', soon: false });
  });
});

describe('daysUntil', () => {
  it('formule le délai en jours', () => {
    expect(daysUntil(new Date(2026, 10, 16, 21).toISOString(), today)).toBe("aujourd'hui");
    expect(daysUntil(new Date(2026, 10, 17, 21).toISOString(), today)).toBe('demain');
    expect(daysUntil(new Date(2026, 10, 21, 21).toISOString(), today)).toBe('dans 5 jours');
  });
});
