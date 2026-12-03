import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CampaignSummary } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';
import { JournalViewerComponent, JournalViewerItem } from './journal-viewer.component';

/**
 * Proportions (largeur / hauteur) d'une édition, bornées : du format 2:3 au format carré.
 * Sans dimensions connues : format A4.
 */
export function journalRatio(e: { width: number | null; height: number | null }) {
  const r = e.width && e.height ? e.width / e.height : 1 / Math.SQRT2;
  return Math.min(1, Math.max(0.62, r));
}

/** Position de chaque journal dans la pile : le plus récent devant, puis à gauche, puis à droite. */
const POSITIONS = ['front', 'left', 'right'] as const;

/**
 * Dernier journal des 1 à 3 campagnes au journal le plus récent, en pile : le plus récent devant,
 * le deuxième à gauche et le troisième à droite, inclinés et en partie cachés par le premier.
 */
export function latestJournals(campaigns: CampaignSummary[], max = 3): JournalViewerItem[] {
  return campaigns
    .filter((c) => !!c.latestJournal)
    .sort((a, b) => b.latestJournal!.publishedOn.localeCompare(a.latestJournal!.publishedOn))
    .slice(0, max)
    .map((c) => ({ edition: c.latestJournal!, campaign: { id: c.id, name: c.name } }));
}

@Component({
  selector: 'app-journal-stack',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, IconComponent, JournalViewerComponent],
  template: `
    @if (items().length) {
      <section class="jr-stack" aria-labelledby="jr-stack-title">
        <p id="jr-stack-title" class="eyebrow jr-stack__title"><app-icon name="newspaper" [size]="14" /> Le journal</p>
        <div class="jr-stack__deck" [style.--deck-ratio]="deckRatio()">
          @for (it of items(); track it.edition.id; let i = $index) {
            <button
              type="button"
              [class]="'jr-card jr-card--' + positions[i]"
              [style.aspect-ratio]="ratio(it.edition)"
              (click)="viewer.open(i)"
              aria-haspopup="dialog"
              [attr.aria-label]="
                'Journal de la campagne ' + it.campaign!.name + ' : ' + it.edition.title + ', paru le ' + (it.edition.publishedOn | date: 'd MMMM y' : 'UTC')
              "
              [title]="it.campaign!.name + ' — ' + it.edition.title"
            >
              <img [src]="it.edition.imageUrl" alt="" [attr.loading]="i ? 'lazy' : null" />
            </button>
          }
        </div>
        @if (items()[0]; as top) {
          <p class="jr-stack__caption small">
            <strong>{{ top.edition.title }}</strong>
            <span class="muted"> · {{ top.campaign!.name }} · {{ top.edition.publishedOn | date: 'dd/MM/yy' : 'UTC' }}</span>
          </p>
        }
      </section>
      <app-journal-viewer #viewer [items]="items()" />
    }
  `,
  styleUrl: './journal.css',
})
export class JournalStackComponent {
  readonly campaigns = input.required<CampaignSummary[]>();
  protected readonly items = computed(() => latestJournals(this.campaigns()));
  protected readonly positions = POSITIONS;
  protected readonly ratio = journalRatio;
  /** La pile est aussi haute que le journal le plus allongé. */
  protected readonly deckRatio = computed(() => Math.min(...this.items().map((it) => journalRatio(it.edition))));
}
