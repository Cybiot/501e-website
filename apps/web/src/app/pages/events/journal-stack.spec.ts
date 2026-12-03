import { describe, expect, it } from 'vitest';
import { CampaignSummary } from '../../core/models';
import { journalRatio, latestJournals } from './journal-stack.component';

const campaign = (id: string, publishedOn: string | null): CampaignSummary => ({
  id,
  name: id,
  description: null,
  status: 'ongoing',
  imageUrl: null,
  eventsCount: 0,
  journalCount: publishedOn ? 1 : 0,
  latestJournal: publishedOn
    ? { id: `j-${id}`, title: id, description: null, publishedOn, imageUrl: '', width: null, height: null }
    : null,
});

describe('latestJournals', () => {
  it('garde les 3 campagnes au journal le plus récent, la plus récente d’abord', () => {
    const items = latestJournals([
      campaign('a', '2026-11-05'),
      campaign('sans-journal', null),
      campaign('b', '2026-11-11'),
      campaign('c', '2026-10-01'),
      campaign('d', '2026-11-09'),
    ]);
    expect(items.map((i) => i.campaign?.id)).toEqual(['b', 'd', 'a']);
  });

  it('aucune campagne avec journal : rien à afficher', () => {
    expect(latestJournals([campaign('a', null)])).toEqual([]);
  });
});

describe('journalRatio', () => {
  it('suit les proportions de l’image, bornées entre 2:3 et le carré', () => {
    expect(journalRatio({ width: 1414, height: 2000 })).toBeCloseTo(0.707, 3);
    expect(journalRatio({ width: 1149, height: 1369 })).toBeCloseTo(0.839, 3);
    expect(journalRatio({ width: 500, height: 2000 })).toBe(0.62);
    expect(journalRatio({ width: 2000, height: 1000 })).toBe(1);
    expect(journalRatio({ width: null, height: null })).toBeCloseTo(0.707, 3);
  });
});
