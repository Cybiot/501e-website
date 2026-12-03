import { DatePipe, isPlatformServer } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  PLATFORM_ID,
  RESPONSE_INIT,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { CAMPAIGN_STATUS_LABELS, CampaignDetail, outcomeOf } from '../../core/models';
import { SeoService } from '../../core/seo.service';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { IconComponent } from '../../shared/icon.component';
import {
  CampaignExplainerComponent,
  CampaignJoinCtaComponent,
  campaignProgress,
  CampaignRecordComponent,
  daysUntil,
} from './campaign-ui';
import { EventCardComponent } from './event-card.component';
import { journalRatio } from './journal-stack.component';
import { JournalViewerComponent } from './journal-viewer.component';

/** Fiche d'une campagne : events dans l'ordre, carte des opérations, comptes rendus et stratégie. */
@Component({
  selector: 'app-campaign-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    RouterLink,
    BreadcrumbComponent,
    IconComponent,
    EventCardComponent,
    CampaignExplainerComponent,
    CampaignRecordComponent,
    CampaignJoinCtaComponent,
    JournalViewerComponent,
  ],
  template: `
    <div class="container">
      @if (state() === 'notfound') {
        <div class="empty" style="margin-top: var(--space-6)">
          <app-icon name="flag" [size]="36" />
          <h1 style="font-size: var(--fs-2xl)">Campagne introuvable</h1>
          <a class="btn" routerLink="/evenements">Voir les events</a>
        </div>
      } @else if (state() === 'error') {
        <div class="empty" style="margin-top: var(--space-6)">
          <app-icon name="alert-triangle" [size]="32" />
          <p>Impossible de charger la campagne.</p>
          <button type="button" class="btn" (click)="load(id())">Réessayer</button>
        </div>
      } @else {
        <header class="page-header">
          <app-breadcrumb [items]="[{ label: 'Events', link: '/evenements' }, { label: campaign()?.name ?? 'Campagne' }]" />
          <p class="eyebrow" style="margin-top: var(--space-5)">Campagne</p>
          @if (campaign(); as c) {
            <h1>{{ c.name }}</h1>
            <span class="ev-date">
              <span class="badge" [class.badge--success]="c.status === 'ongoing'">{{ statusLabels[c.status] }}</span>
              {{ c.eventsCount }} event{{ c.eventsCount > 1 ? 's' : '' }}
            </span>
          } @else {
            <div class="skeleton" style="height: 48px; width: 320px"></div>
          }
        </header>

        @if (campaign(); as c) {
          @if (c.imageUrl) {
            <div class="ev-hero"><img [src]="c.imageUrl" [alt]="'Visuel de la campagne ' + c.name" /></div>
          }
          @if (c.description) {
            <p class="ev-desc">{{ c.description }}</p>
          }

          @if (!auth.isMember()) {
            <app-campaign-explainer class="ev-section" />
          }

          @if (progress(); as p) {
            <div class="cp-status ev-section">
              <section class="card" aria-labelledby="cp-progress">
                <h2 id="cp-progress" class="cp-status__title"><app-icon name="flag" [size]="18" /> Avancement</h2>
                <p class="cp-status__big mono">
                  {{ p.played }}<span class="muted"> / {{ p.total }}</span>
                </p>
                <p class="small muted" style="margin: 0">opération{{ p.played > 1 ? 's' : '' }} jouée{{ p.played > 1 ? 's' : '' }}</p>
                <div class="cp-progress" aria-hidden="true">
                  <span [style.width.%]="p.total ? (p.played / p.total) * 100 : 0"></span>
                </div>
                @if (p.next; as n) {
                  <a class="cp-next" [routerLink]="['/evenements', n.id]">
                    <app-icon name="calendar" [size]="16" />
                    <span>
                      <strong>Prochaine opération {{ daysUntil(n.startsAt) }}</strong>
                      <span class="small muted cp-next__name">{{ n.name }} · {{ n.startsAt | date: 'EEE d MMM · HH:mm' }}</span>
                    </span>
                  </a>
                } @else if (c.status === 'finished') {
                  <p class="small muted cp-next">Campagne terminée.</p>
                }
              </section>
              <section class="card" aria-labelledby="cp-record">
                <h2 id="cp-record" class="cp-status__title"><app-icon name="target" [size]="18" /> Bilan de la 501e</h2>
                <app-campaign-record [progress]="p" />
              </section>
            </div>
          }

          @if (c.journal.length) {
            <section id="journal" class="ev-block ev-section" aria-labelledby="cp-journal">
              <h2 id="cp-journal"><app-icon name="newspaper" [size]="18" /> Le journal</h2>
              <ul class="jr-list">
                @for (j of c.journal; track j.id; let i = $index) {
                  <li>
                    <button type="button" class="jr-item" (click)="viewer.open(i)" aria-haspopup="dialog">
                      <span class="jr-item__media" [style.aspect-ratio]="journalRatio(j)"><img [src]="j.imageUrl" [alt]="j.title" loading="lazy" /></span>
                      <span class="small muted mono">{{ j.publishedOn | date: 'dd/MM/yyyy' : 'UTC' }}</span>
                      <span class="jr-item__title">{{ j.title }}</span>
                      @if (j.description) {
                        <span class="jr-item__desc small muted">{{ j.description }}</span>
                      }
                    </button>
                  </li>
                }
              </ul>
            </section>
            <app-journal-viewer #viewer [items]="journalItems()" />
          }

          <section class="ev-block ev-section" aria-labelledby="cp-events">
            <h2 id="cp-events"><app-icon name="list" [size]="18" /> Events de la campagne</h2>
            @if (c.events.length) {
              <!-- Fil conducteur : relie les events dans l'ordre de la campagne. -->
              <ol class="ev-thread">
                @for (e of c.events; track e.id; let i = $index) {
                  @let o = outcomeOf(e.outcome);
                  @let isNext = e.id === progress()?.next?.id;
                  <li [class.ev-thread__next]="isNext">
                    <span
                      class="ev-thread__step"
                      [class.ev-thread__step--done]="!!o"
                      [style.--outcome]="o?.color"
                      [attr.title]="o?.label"
                      aria-hidden="true"
                      >{{ e.campaign?.position ?? i + 1 }}</span
                    >
                    @if (isNext) {
                      <span class="ev-thread__tag" aria-hidden="true">Prochaine opération</span>
                    }
                    <span class="sr-only">Event {{ e.campaign?.position ?? i + 1 }}{{ isNext ? ', prochaine opération' : '' }} :</span>
                    <app-event-card [event]="e" [showCampaign]="false" />
                  </li>
                }
              </ol>
            } @else {
              <p class="muted">Aucun event pour le moment.</p>
            }
          </section>

          @if (c.mapUrl) {
            <section class="ev-block ev-section" aria-labelledby="cp-map">
              <h2 id="cp-map"><app-icon name="map" [size]="18" /> Carte des opérations</h2>
              <a class="ev-figure" [href]="c.mapUrl" target="_blank" rel="noopener" title="Ouvrir la carte en grand">
                <img [src]="c.mapUrl" [alt]="'Carte des opérations de la campagne ' + c.name" loading="lazy" />
              </a>
            </section>
          }

          @if (c.confidentialMapUrl) {
            <section class="ev-block ev-section" aria-labelledby="cp-map-secret">
              <h2 id="cp-map-secret">
                <app-icon name="lock" [size]="18" /> Carte des opérations confidentielle
                <span class="badge" style="margin-left: var(--space-2)"><app-icon name="lock" [size]="12" /> Membres</span>
              </h2>
              <a class="ev-figure" [href]="c.confidentialMapUrl" target="_blank" rel="noopener" title="Ouvrir la carte en grand">
                <img [src]="c.confidentialMapUrl" [alt]="'Carte des opérations confidentielle de la campagne ' + c.name" loading="lazy" />
              </a>
            </section>
          } @else if (c.confidentialMapHidden) {
            <p class="ev-notice ev-section">
              <app-icon name="lock" [size]="16" /> Une carte des opérations confidentielle est réservée aux membres de la 501e.
            </p>
          }

          @if (c.reports.length || c.strategies.length || c.hiddenDocuments) {
            <div class="grid ev-section" style="--min: 300px">
              @for (group of [{ title: 'Comptes rendus', icon: 'book', docs: c.reports }, { title: 'Stratégie en cours', icon: 'compass', docs: c.strategies }]; track group.title) {
                @if (group.docs.length) {
                  <section class="card">
                    <h2 style="font-size: var(--fs-lg); display: flex; gap: var(--space-2); align-items: center">
                      <app-icon [name]="group.icon" [size]="18" /> {{ group.title }}
                    </h2>
                    <ul class="ev-links">
                      @for (d of group.docs; track d.id) {
                        <li>
                          <a [href]="d.url" target="_blank" rel="noopener noreferrer">
                            <app-icon name="file-text" [size]="16" /> {{ d.title }} <app-icon name="external" [size]="14" />
                          </a>
                          @if (d.membersOnly) {
                            <span class="badge" style="margin-left: var(--space-2)"><app-icon name="lock" [size]="12" /> Membres</span>
                          }
                        </li>
                      }
                    </ul>
                  </section>
                }
              }
              @if (c.hiddenDocuments) {
                <p class="ev-notice">
                  <app-icon name="lock" [size]="16" />
                  {{ c.hiddenDocuments }} document{{ c.hiddenDocuments > 1 ? 's' : '' }} réservé{{ c.hiddenDocuments > 1 ? 's' : '' }} aux membres de la 501e.
                </p>
              }
            </div>
          }

          <app-campaign-join-cta class="ev-section" [next]="c.status === 'ongoing' ? (progress()?.next ?? null) : null" />
        }
      }
    </div>
  `,
  styleUrls: ['./events.css', './journal.css'],
})
export class CampaignPage {
  private readonly api = inject(Api);
  private readonly seo = inject(SeoService);
  protected readonly auth = inject(AuthService);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });
  private readonly server = isPlatformServer(inject(PLATFORM_ID));

  readonly id = input.required<string>();
  protected readonly campaign = signal<CampaignDetail | null>(null);
  protected readonly statusLabels = CAMPAIGN_STATUS_LABELS;
  protected readonly outcomeOf = outcomeOf;
  protected readonly daysUntil = daysUntil;
  protected readonly journalRatio = journalRatio;
  /** Avancement et bilan, recalculés à partir des events de la campagne. */
  protected readonly progress = computed(() => {
    const c = this.campaign();
    return c && c.events.length ? campaignProgress(c.events) : null;
  });
  protected readonly state = signal<'loading' | 'ready' | 'error' | 'notfound'>('loading');
  /** Éditions du journal pour la visionneuse (la campagne est déjà affichée : pas de lien vers elle). */
  protected readonly journalItems = computed(() => (this.campaign()?.journal ?? []).map((edition) => ({ edition })));

  constructor() {
    effect(() => {
      const id = this.id();
      // Rechargé à la connexion : un membre voit les documents réservés.
      this.auth.isMember();
      untracked(() => void this.load(id));
    });
  }

  protected async load(id: string) {
    if (this.campaign()?.id !== id) this.campaign.set(null);
    this.state.set('loading');
    try {
      const c = await this.api.get<CampaignDetail>(`/campaigns/${encodeURIComponent(id)}`);
      this.campaign.set(c);
      this.state.set('ready');
      this.seo.set({
        title: `${c.name} — Campagne`,
        description: c.description?.slice(0, 160) || `Campagne de la 501e : ${c.eventsCount} event(s).`,
        path: `/evenements/campagnes/${c.id}`,
        image: c.imageUrl ?? undefined,
      });
    } catch (err) {
      if ((err as ApiError).status === 404) {
        if (this.server && this.responseInit) this.responseInit.status = 404;
        this.seo.set({ title: 'Campagne introuvable', path: `/evenements/campagnes/${id}`, noindex: true });
        this.state.set('notfound');
      } else {
        this.state.set('error');
      }
    }
  }
}
