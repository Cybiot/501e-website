import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { CAMPAIGN_STATUS_LABELS, CampaignSummary, EventSummary } from '../../core/models';
import { SeoService } from '../../core/seo.service';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { IconComponent } from '../../shared/icon.component';
import {
  CampaignExplainerComponent,
  CampaignGaugeComponent,
  campaignProgress,
  CampaignStepsComponent,
  campaignVerdict,
  CountdownComponent,
} from './campaign-ui';
import { JournalStackComponent } from './journal-stack.component';
import { EventCardComponent } from './event-card.component';

/** Liste publique : campagnes, puis events à venir et passés. */
@Component({
  selector: 'app-events-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    BreadcrumbComponent,
    IconComponent,
    EventCardComponent,
    CampaignExplainerComponent,
    CampaignGaugeComponent,
    CampaignStepsComponent,
    CountdownComponent,
    JournalStackComponent,
  ],
  template: `
    <div class="container">
      <header class="page-header ev-header">
        <div class="ev-header__main">
          <app-breadcrumb [items]="[{ label: 'Events' }]" />
          <p class="eyebrow" style="margin-top: var(--space-5)">Parties inter-communautés</p>
          <div class="row row--between" style="align-items: flex-end">
            <h1 style="margin: 0">Events &amp; campagnes</h1>
            @if (auth.canManagePole('orga-event')) {
              <a class="btn btn--sm" routerLink="/gestion/orga-event"><app-icon name="settings" [size]="14" /> Gérer les events</a>
            }
          </div>
          <p>Les parties organisées avec d'autres communautés, seules ou au sein de campagnes de plusieurs semaines.</p>
        </div>
        <!-- Journal des 1 à 3 campagnes au journal le plus récent. -->
        <app-journal-stack class="ev-header__journal" [campaigns]="campaigns()" />
      </header>

      @if (state() === 'loading') {
        <div class="ev-grid">
          @for (i of [1, 2, 3, 4]; track i) {
            <div class="skeleton" style="aspect-ratio: 3 / 1"></div>
          }
        </div>
      } @else if (state() === 'error') {
        <div class="empty">
          <app-icon name="alert-triangle" [size]="32" />
          <p>Impossible de charger les events.</p>
          <button type="button" class="btn" (click)="load()">Réessayer</button>
        </div>
      } @else {
        @if (campaigns().length) {
          <section class="ev-section" aria-labelledby="campaigns-title">
            <h2 id="campaigns-title">Campagnes</h2>
            @if (!auth.isMember()) {
              <app-campaign-explainer class="ev-section" style="display: block; margin-bottom: var(--space-5)" />
            }
            @if (ongoing().length) {
              <div class="cp-features">
                @for (f of ongoing(); track f.campaign.id) {
                  @let c = f.campaign;
                  @let p = f.progress;
                  <a class="cp-feature" [routerLink]="['/evenements/campagnes', c.id]">
                    @if (c.imageUrl) {
                      <img class="cp-feature__img" [src]="c.imageUrl" alt="" loading="lazy" />
                    } @else {
                      <span class="cp-feature__fallback" aria-hidden="true"><app-icon name="flag" [size]="96" /></span>
                    }
                    <span class="cp-feature__shade" aria-hidden="true"></span>
                    <div class="cp-feature__top">
                      <span class="badge badge--success">{{ statusLabels[c.status] }}</span>
                      @if (p.next; as n) {
                        <span class="cp-feature__countdown">
                          <app-icon name="clock" [size]="14" /> Prochaine opération <app-countdown [at]="n.startsAt" />
                        </span>
                      }
                    </div>
                    <div class="cp-feature__body">
                      <span class="cp-feature__eyebrow">Campagne · opération {{ p.played }} sur {{ p.total }}</span>
                      <h3 class="cp-feature__name">{{ c.name }}</h3>
                      @if (c.description) {
                        <p class="cp-feature__desc">{{ c.description }}</p>
                      }
                      <div class="cp-feature__stats">
                        @if (f.events.length) {
                          <app-campaign-steps [events]="f.events" [nextId]="p.next?.id ?? null" />
                        }
                        @if (p.decided) {
                          <app-campaign-gauge class="cp-feature__gauge" [balance]="p.balance" [compact]="true" />
                        }
                      </div>
                      <span class="cp-feature__more">Suivre la campagne <app-icon name="arrow-right" [size]="16" /></span>
                    </div>
                  </a>
                }
              </div>
            }
            @if (finished().length) {
              <h3 class="cp-archives-title">Campagnes terminées</h3>
              <div class="cp-archives">
                @for (f of finished(); track f.campaign.id) {
                  @let c = f.campaign;
                  @let v = f.verdict;
                  <a
                    class="card card--interactive cp-archive"
                    [class.cp-archive--decided]="!!v"
                    [style.--verdict]="v?.color"
                    [routerLink]="['/evenements/campagnes', c.id]"
                  >
                    <span class="cp-archive__thumb">
                      @if (c.imageUrl) {
                        <img [src]="c.imageUrl" alt="" loading="lazy" />
                      } @else {
                        <app-icon name="flag" [size]="20" />
                      }
                    </span>
                    <span class="cp-archive__text">
                      <span class="cp-archive__name">{{ c.name }}</span>
                      <span class="small muted">
                        {{ c.eventsCount }} opération{{ c.eventsCount > 1 ? 's' : '' }}
                        @if (f.progress.decided) {
                          · {{ f.progress.victories }} V · {{ f.progress.draws }} N · {{ f.progress.defeats }} D
                        }
                      </span>
                      @if (v) {
                        <span class="cp-archive__verdict">{{ v.label }}</span>
                      }
                    </span>
                  </a>
                }
              </div>
            }
          </section>
        }

        <section class="ev-section" aria-labelledby="upcoming-title">
          <h2 id="upcoming-title">À venir</h2>
          <div class="ev-grid">
            @for (e of upcoming(); track e.id) {
              <app-event-card [event]="e" />
            } @empty {
              <div class="empty"><app-icon name="calendar" [size]="32" /><p>Aucun event programmé pour le moment.</p></div>
            }
          </div>
        </section>

        @if (past().length) {
          <section class="ev-section" aria-labelledby="past-title">
            <h2 id="past-title">Events passés</h2>
            <div class="ev-grid">
              @for (e of past(); track e.id) {
                <app-event-card [event]="e" />
              }
            </div>
          </section>
        }
      }
    </div>
  `,
  styleUrl: './events.css',
})
export class EventsPage {
  private readonly api = inject(Api);
  protected readonly auth = inject(AuthService);
  protected readonly events = signal<EventSummary[]>([]);
  protected readonly campaigns = signal<CampaignSummary[]>([]);
  protected readonly statusLabels = CAMPAIGN_STATUS_LABELS;
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');

  /** Un event reste « à venir » toute la journée où il a lieu. */
  private readonly startOfToday = (() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  })();
  protected readonly upcoming = computed(() =>
    this.events()
      .filter((e) => new Date(e.startsAt).getTime() >= this.startOfToday)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
  );
  /** Chaque campagne avec ses events (dans l'ordre de la campagne), son avancement et son bilan. */
  private readonly withProgress = computed(() =>
    this.campaigns().map((campaign) => {
      const events = this.events()
        .filter((e) => e.campaign?.id === campaign.id)
        .sort(
          (a, b) =>
            (a.campaign?.position ?? Infinity) - (b.campaign?.position ?? Infinity) ||
            a.startsAt.localeCompare(b.startsAt),
        );
      const progress = campaignProgress(events, this.startOfToday);
      return { campaign, events, progress, verdict: campaignVerdict(progress) };
    }),
  );
  /** Campagnes en cours, mises en avant. */
  protected readonly ongoing = computed(() => this.withProgress().filter((f) => f.campaign.status === 'ongoing'));
  /** Campagnes terminées, avec leur dénouement. */
  protected readonly finished = computed(() => this.withProgress().filter((f) => f.campaign.status === 'finished'));
  protected readonly past = computed(() => this.events().filter((e) => new Date(e.startsAt).getTime() < this.startOfToday));

  constructor() {
    inject(SeoService).set({
      title: 'Events & campagnes',
      description: 'Les events inter-communautés de la 501e sur Squad 44 : campagnes, parties à venir et comptes rendus.',
      path: '/evenements',
    });
    void this.load();
  }

  protected async load() {
    this.state.set('loading');
    try {
      const [events, campaigns] = await Promise.all([
        this.api.get<EventSummary[]>('/events'),
        this.api.get<CampaignSummary[]>('/campaigns'),
      ]);
      this.events.set(events);
      this.campaigns.set(campaigns);
      this.state.set('ready');
    } catch {
      this.state.set('error');
    }
  }
}
