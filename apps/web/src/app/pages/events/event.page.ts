import { DatePipe, DOCUMENT, isPlatformServer } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  PLATFORM_ID,
  RESPONSE_INIT,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { EventDetail, outcomeOf } from '../../core/models';
import { SeoService } from '../../core/seo.service';
import { AvatarComponent } from '../../shared/avatar.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { IconComponent } from '../../shared/icon.component';
import { CountdownComponent } from './campaign-ui';
import { CalendarEvent, googleCalendarUrl, icsHref, videoEmbed } from './event-ui';

/** Fiche d'un event : infos, liens, tableau des scores, participants et place dans la campagne. */
@Component({
  selector: 'app-event-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, AvatarComponent, BreadcrumbComponent, IconComponent, CountdownComponent],
  template: `
    <div class="container">
      @if (state() === 'notfound') {
        <div class="empty" style="margin-top: var(--space-6)">
          <app-icon name="flag" [size]="36" />
          <h1 style="font-size: var(--fs-2xl)">Event introuvable</h1>
          <a class="btn" routerLink="/evenements">Voir les events</a>
        </div>
      } @else if (state() === 'error') {
        <div class="empty" style="margin-top: var(--space-6)">
          <app-icon name="alert-triangle" [size]="32" />
          <p>Impossible de charger l'event.</p>
          <button type="button" class="btn" (click)="load(id())">Réessayer</button>
        </div>
      } @else {
        <header class="page-header">
          <app-breadcrumb [items]="crumbs()" />
          @if (event(); as e) {
            <p class="eyebrow" style="margin-top: var(--space-5)">
              {{ e.campaign ? 'Campagne ' + e.campaign.name + (e.campaign.position ? ' · event n°' + e.campaign.position : '') : 'Event standalone' }}
            </p>
            <h1>{{ e.name }}</h1>
            <ul class="ev-facts">
              <li class="ev-fact"><app-icon name="calendar" [size]="16" /> {{ e.startsAt | date: 'EEEE d MMMM y' }}</li>
              <li class="ev-fact"><app-icon name="clock" [size]="16" /> {{ e.startsAt | date: 'HH:mm' }}</li>
              @if (upcoming()) {
                <li class="ev-fact ev-fact--accent"><app-icon name="target" [size]="16" /> <app-countdown [at]="e.startsAt" /></li>
              }
              @if (outcome(); as o) {
                <li class="ev-fact ev-outcome" [style.--outcome]="o.color">
                  <span class="ev-outcome__dot" aria-hidden="true"></span> {{ o.label }}
                </li>
              }
            </ul>
            @if (upcoming() && calendar(); as cal) {
              <div class="row ev-cal">
                <a class="btn btn--gold btn--sm" [href]="cal.ics" [attr.download]="cal.file">
                  <app-icon name="download" [size]="14" /> Ajouter à mon agenda
                </a>
                <a class="btn btn--sm" [href]="cal.google" target="_blank" rel="noopener noreferrer">
                  <app-icon name="calendar" [size]="14" /> Google Agenda <app-icon name="external" [size]="12" />
                </a>
              </div>
            }
          } @else {
            <div class="skeleton" style="height: 48px; width: 320px; margin-top: var(--space-5)"></div>
          }
        </header>

        @if (event(); as e) {
          @if (e.imageUrl) {
            <div class="ev-hero"><img [src]="e.imageUrl" [alt]="'Visuel de ' + e.name" /></div>
          }
          <div class="ev-layout" [class.ev-layout--past]="!upcoming()">
            <article class="ev-main">
              @if (e.description) {
                <p class="ev-desc">{{ e.description }}</p>
              }

              @if (e.documents.length || e.videos.length || e.hiddenDocuments) {
                <section class="ev-block" aria-labelledby="ev-links">
                  <h2 id="ev-links"><app-icon name="file-text" [size]="18" /> Ressources</h2>
                  @for (v of videos(); track v.id) {
                    @if (v.embed; as player) {
                      <figure class="ev-video-item">
                        <div class="ev-video">
                          <iframe
                            [src]="player.src"
                            [title]="v.label + ' – ' + e.name"
                            loading="lazy"
                            allow="encrypted-media; picture-in-picture; fullscreen"
                            allowfullscreen
                            referrerpolicy="strict-origin-when-cross-origin"
                          ></iframe>
                        </div>
                        <figcaption class="ev-video-item__caption">
                          <span>{{ v.label }}</span>
                          <a class="btn btn--ghost btn--sm" [href]="v.url" target="_blank" rel="noopener noreferrer">
                            Ouvrir la vidéo <app-icon name="external" [size]="14" />
                          </a>
                        </figcaption>
                      </figure>
                    }
                  }
                  <div class="row ev-actions">
                    @for (d of e.documents; track d.id) {
                      <a class="btn" [href]="d.url" target="_blank" rel="noopener noreferrer">
                        <app-icon name="file-text" [size]="16" /> {{ d.title }}
                        @if (d.membersOnly) {
                          <span class="badge"><app-icon name="lock" [size]="12" /> Membres</span>
                        }
                        <app-icon name="external" [size]="14" />
                      </a>
                    }
                    @for (v of videos(); track v.id) {
                      @if (!v.embed) {
                        <a class="btn" [href]="v.url" target="_blank" rel="noopener noreferrer">
                          <app-icon name="eye" [size]="16" /> {{ v.label }}
                          <app-icon name="external" [size]="14" />
                        </a>
                      }
                    }
                  </div>
                  @if (e.hiddenDocuments) {
                    <p class="ev-notice" style="margin-top: var(--space-3)">
                      <app-icon name="lock" [size]="16" />
                      {{ e.hiddenDocuments }} document{{ e.hiddenDocuments > 1 ? 's' : '' }} de l'event réservé{{ e.hiddenDocuments > 1 ? 's' : '' }} aux membres de la 501e.
                    </p>
                  }
                </section>
              }

              @if (e.scoreboardUrl) {
                <section class="ev-block ev-block--scores" aria-labelledby="ev-scores">
                  <h2 id="ev-scores"><app-icon name="target" [size]="18" /> Tableau des scores final</h2>
                  <button type="button" class="ev-figure" (click)="openLightbox()" aria-haspopup="dialog">
                    <img [src]="e.scoreboardUrl" alt="Tableau des scores final" loading="lazy" />
                    <span class="ev-figure__hint"><app-icon name="search" [size]="14" /> Agrandir</span>
                  </button>
                </section>
                <dialog
                  #lightbox
                  class="ev-lightbox"
                  aria-label="Tableau des scores final"
                  (click)="onLightboxClick($event)"
                  (close)="zoomed.set(false)"
                >
                  <div class="ev-lightbox__bar">
                    <button type="button" class="btn btn--sm" (click)="zoomed.set(!zoomed())" [attr.aria-pressed]="zoomed()">
                      <app-icon name="search" [size]="14" /> {{ zoomed() ? "Ajuster à l'écran" : 'Taille réelle' }}
                    </button>
                    <a class="btn btn--sm" [href]="e.scoreboardUrl" target="_blank" rel="noopener">
                      <app-icon name="external" [size]="14" /> Ouvrir
                    </a>
                    <button type="button" class="btn btn--sm btn--icon" (click)="closeLightbox()" aria-label="Fermer">
                      <app-icon name="x" [size]="18" />
                    </button>
                  </div>
                  <div class="ev-lightbox__stage" [class.is-zoomed]="zoomed()">
                    <img [src]="e.scoreboardUrl" alt="Tableau des scores final" (click)="zoomed.set(!zoomed())" />
                  </div>
                </dialog>
              }

              <section class="ev-block" aria-labelledby="ev-people">
                <h2 id="ev-people"><app-icon name="users" [size]="18" /> Participants de la 501e</h2>
                @if (e.participants.length) {
                  <ul class="ev-people">
                    @for (p of e.participants; track p.id) {
                      <li>
                        <a [routerLink]="['/membres', p.id]">
                          <app-avatar [src]="p.avatarUrl" [name]="p.displayName" [size]="32" [alt]="false" />
                          <span class="small">
                            @if (p.rank) {
                              <span class="muted">{{ p.rank.abbreviation }}</span>
                            }
                            {{ p.displayName }}
                          </span>
                        </a>
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="muted small">Aucun participant renseigné.</p>
                }
              </section>

              @if (prev() || next()) {
                <nav class="ev-pager" aria-label="Events de la campagne">
                  @if (prev(); as p) {
                    <a class="ev-pager__link" [routerLink]="['/evenements', p.id]" rel="prev">
                      <span class="small muted"><app-icon name="chevron-left" [size]="14" /> Event précédent</span>
                      <span class="ev-pager__name">{{ p.name }}</span>
                      <span class="small muted">{{ p.startsAt | date: 'd MMM y' }}</span>
                    </a>
                  } @else {
                    <span></span>
                  }
                  @if (next(); as n) {
                    <a class="ev-pager__link ev-pager__link--next" [routerLink]="['/evenements', n.id]" rel="next">
                      <span class="small muted">Event suivant <app-icon name="chevron-right" [size]="14" /></span>
                      <span class="ev-pager__name">{{ n.name }}</span>
                      <span class="small muted">{{ n.startsAt | date: 'd MMM y' }}</span>
                    </a>
                  }
                </nav>
              }
            </article>

            @if (e.campaign; as c) {
              <aside class="card ev-aside" aria-labelledby="ev-campaign">
                <p class="eyebrow">Campagne</p>
                <h2 id="ev-campaign" style="font-size: var(--fs-lg)">
                  <a [routerLink]="['/evenements/campagnes', c.id]">{{ c.name }}</a>
                </h2>
                <ol class="ev-timeline">
                  @for (s of c.events; track s.id; let i = $index) {
                    <li>
                      @if (s.id === e.id) {
                        <span class="current" aria-current="page">
                          <span class="ev-step">{{ s.position ?? i + 1 }}</span>
                          <span class="ev-timeline__text"><span>{{ s.name }}</span><span class="small muted">{{ s.startsAt | date: 'd MMM y' }}</span></span>
                        </span>
                      } @else {
                        <a [routerLink]="['/evenements', s.id]">
                          <span class="ev-step">{{ s.position ?? i + 1 }}</span>
                          <span class="ev-timeline__text"><span>{{ s.name }}</span><span class="small muted">{{ s.startsAt | date: 'd MMM y' }}</span></span>
                        </a>
                      }
                    </li>
                  }
                </ol>
              </aside>
            }
          </div>
        }
      }
    </div>
  `,
  styleUrl: './events.css',
})
export class EventPage {
  private readonly api = inject(Api);
  private readonly seo = inject(SeoService);
  private readonly auth = inject(AuthService);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });
  private readonly server = isPlatformServer(inject(PLATFORM_ID));
  private readonly sanitizer = inject(DomSanitizer);
  private readonly location = inject(DOCUMENT).location;
  private readonly lightbox = viewChild<ElementRef<HTMLDialogElement>>('lightbox');

  readonly id = input.required<string>();
  protected readonly event = signal<EventDetail | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'error' | 'notfound'>('loading');
  protected readonly zoomed = signal(false);
  protected readonly outcome = computed(() => outcomeOf(this.event()?.outcome));
  /** À venir toute la journée où il a lieu, comme sur la liste des events. */
  protected readonly upcoming = computed(() => {
    const e = this.event();
    if (!e) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return new Date(e.startsAt).getTime() >= today.getTime();
  });
  protected readonly calendar = computed(() => {
    const e = this.event();
    if (!e) return null;
    const ev: CalendarEvent = { ...e, url: `${this.location.origin}/evenements/${e.id}` };
    const slug =
      e.name
        .normalize('NFD')
        .replace(/[^\w]+/g, '-')
        .replace(/^-|-$/g, '')
        .toLowerCase() || 'event';
    // Lien data: généré ici (non saisi par un utilisateur) : sinon Angular le préfixe de « unsafe: ».
    return { ics: this.sanitizer.bypassSecurityTrustUrl(icsHref(ev)), google:googleCalendarUrl(ev), file: `${slug}.ics` };
  });
  /**
   * Vidéos du point de vue de l'admin, avec leur libellé et, pour YouTube / Twitch, un lecteur intégré
   * dont l'URL est reconstruite à partir d'un identifiant validé.
   */
  protected readonly videos = computed(() => {
    const list = this.event()?.videos ?? [];
    return list.map((v, i) => {
      const player = videoEmbed(v.url, this.location.hostname);
      return {
        ...v,
        label:
          v.title ||
          (list.length > 1 ? `Vidéo du point de vue de l'admin n°${i + 1}` : "Vidéo du point de vue de l'admin"),
        embed: player ? { ...player, src: this.sanitizer.bypassSecurityTrustResourceUrl(player.src) } : null,
      };
    });
  });
  /** Events voisins dans la campagne (ordre renvoyé par l'API). */
  private readonly siblings = computed(() => {
    const e = this.event();
    const list = e?.campaign?.events ?? [];
    const i = list.findIndex((s) => s.id === e?.id);
    return i < 0 ? { prev: null, next: null } : { prev: list[i - 1] ?? null, next: list[i + 1] ?? null };
  });
  protected readonly prev = computed(() => this.siblings().prev);
  protected readonly next = computed(() => this.siblings().next);
  protected readonly crumbs = computed(() => {
    const e = this.event();
    return [
      { label: 'Events', link: '/evenements' },
      ...(e?.campaign ? [{ label: e.campaign.name, link: `/evenements/campagnes/${e.campaign.id}` }] : []),
      { label: e?.name ?? 'Event' },
    ];
  });

  constructor() {
    effect(() => {
      const id = this.id();
      // Rechargé à la connexion : un membre voit les documents réservés.
      this.auth.isMember();
      untracked(() => void this.load(id));
    });
  }

  protected openLightbox() {
    this.lightbox()?.nativeElement.showModal();
  }

  protected closeLightbox() {
    this.lightbox()?.nativeElement.close();
  }

  /** Un clic sur le fond (hors image et barre d'outils) ferme la visionneuse ; Échap est géré par <dialog>. */
  protected onLightboxClick(ev: MouseEvent) {
    const t = ev.target as HTMLElement;
    if (t === ev.currentTarget || t.classList.contains('ev-lightbox__stage')) this.closeLightbox();
  }

  protected async load(id: string) {
    if (this.event()?.id !== id) this.event.set(null);
    this.state.set('loading');
    try {
      const e = await this.api.get<EventDetail>(`/events/${encodeURIComponent(id)}`);
      this.event.set(e);
      this.state.set('ready');
      this.seo.set({
        title: e.name,
        description: e.description?.slice(0, 160) || `Event de la 501e du ${new Date(e.startsAt).toLocaleDateString('fr-FR')}.`,
        path: `/evenements/${e.id}`,
        image: e.imageUrl ?? undefined,
      });
    } catch (err) {
      if ((err as ApiError).status === 404) {
        if (this.server && this.responseInit) this.responseInit.status = 404;
        this.seo.set({ title: 'Event introuvable', path: `/evenements/${id}`, noindex: true });
        this.state.set('notfound');
      } else {
        this.state.set('error');
      }
    }
  }
}
