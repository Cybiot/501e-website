import { DatePipe, isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import content from '../../../content/accueil.json';
import { Api } from '../../core/api.service';
import { TPipe } from '../../core/i18n';
import { CampaignDetail, CampaignSummary, Featured, medalLabel } from '../../core/models';
import { SeoService } from '../../core/seo.service';
import { CountUpComponent } from '../../shared/count-up.component';
import { IconComponent } from '../../shared/icon.component';
import { InsigniaComponent } from '../../shared/insignia.component';
import { MemberPlaqueComponent } from '../../shared/member-plaque.component';
import { RevealDirective } from '../../shared/reveal.directive';
import { ValuesListComponent } from '../../shared/values-list.component';
import { CampaignProgress, campaignProgress, CampaignRecordComponent, daysUntil } from '../events/campaign-ui';
import { DROP_SCENE, DropClock, DropSceneDirective } from './drop-scene';

/** Années révolues depuis une date « AAAA-MM-JJ » (anniversaire compris). */
function fullYearsSince(isoDate: string, now = new Date()) {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const beforeAnniversary = now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d);
  return now.getFullYear() - y - (beforeAnniversary ? 1 : 0);
}

@Component({
  selector: 'app-home-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    RouterLink,
    CampaignRecordComponent,
    TPipe,
    IconComponent,
    InsigniaComponent,
    CountUpComponent,
    MemberPlaqueComponent,
    RevealDirective,
    DropSceneDirective,
    ValuesListComponent,
  ],
  templateUrl: './home.page.html',
  styleUrl: './home.page.css',
})
export class HomePage {
  private readonly api = inject(Api);
  protected readonly c = content;
  protected readonly label = medalLabel;
  protected readonly drop = DROP_SCENE;
  protected readonly dropReady = signal(false);
  protected readonly dropClock: DropClock = { start: null };
  protected readonly years = fullYearsSince(content.founding.date);
  protected readonly featured = signal<Featured[] | null>(null);
  protected readonly parallax = signal(0);
  /** Campagne en cours mise en avant (la première de la liste) ; null : rien à montrer. */
  protected readonly campaign = signal<{ detail: CampaignDetail; progress: CampaignProgress } | null>(null);
  protected readonly daysUntil = daysUntil;

  constructor() {
    inject(SeoService).set({ title: '501e - FR Roleplay Community', path: '/' });
    this.api
      .get<Featured[]>('/members/featured')
      .then((f) => this.featured.set(f))
      .catch(() => this.featured.set([]));
    void this.loadCampaign();

    // Scène révélée après l'hydratation, une fois le largage lancé par DropSceneDirective.
    afterNextRender(() => this.dropReady.set(true));

    // Parallaxe légère sur le hero (désactivée si l'utilisateur réduit les animations).
    if (
      isPlatformBrowser(inject(PLATFORM_ID)) &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const onScroll = () => this.parallax.set(Math.min(window.scrollY, 800) * 0.25);
      window.addEventListener('scroll', onScroll, { passive: true });
      inject(DestroyRef).onDestroy(() => window.removeEventListener('scroll', onScroll));
    }
  }

  /** Bloc facultatif : en cas d'erreur ou sans campagne en cours, la section n'est pas affichée. */
  private async loadCampaign() {
    try {
      const campaigns = await this.api.get<CampaignSummary[]>('/campaigns');
      const ongoing = campaigns.find((c) => c.status === 'ongoing' && c.eventsCount > 0);
      if (!ongoing) return;
      const detail = await this.api.get<CampaignDetail>(`/campaigns/${encodeURIComponent(ongoing.id)}`);
      this.campaign.set({ detail, progress: campaignProgress(detail.events) });
    } catch {
      // Non bloquant pour l'accueil.
    }
  }
}
