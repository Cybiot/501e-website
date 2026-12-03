import { isPlatformServer } from '@angular/common';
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
import companies from '../../../content/compagnies.json';
import { Api } from '../../core/api.service';
import { CompanyRoster, PoleSummary } from '../../core/models';
import { SeoService } from '../../core/seo.service';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { IconComponent } from '../../shared/icon.component';
import { RosterComponent } from '../../shared/roster.component';

/** Fiche d'une compagnie : présentation (contenu statique) et effectif groupé par platoon (API). */
@Component({
  selector: 'app-company-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, BreadcrumbComponent, IconComponent, RosterComponent],
  template: `
    <div class="container">
      @if (company(); as co) {
        <div class="page-header" style="padding-bottom: 0">
          <app-breadcrumb
            [items]="[{ label: 'Compagnies & Pôles', link: '/compagnies' }, { label: co.name }]"
          />
        </div>

        <div class="layout">
          <article class="main">
            <header class="hero">
              <img
                class="hero__logo"
                [src]="'/logo/compagnies/' + co.slug + '-320.webp'"
                [alt]="'Insigne de la compagnie ' + co.name"
                width="320"
                height="320"
              />
              <div>
                <p class="eyebrow">{{ co.unit }}</p>
                <h1>{{ co.name }}</h1>
                <p class="motto">« {{ co.motto }} »</p>
              </div>
            </header>
            @for (p of co.description; track $index) {
              <p class="lead-text">{{ p }}</p>
            }

            <nav class="others" aria-label="Autres compagnies et pôles">
              @for (o of others(); track o.slug) {
                <a
                  class="others__item card card--interactive"
                  [routerLink]="['/compagnies', o.slug]"
                >
                  <img
                    [src]="'/logo/compagnies/' + o.slug + '-160.webp'"
                    alt=""
                    width="48"
                    height="48"
                    loading="lazy"
                  />
                  <span>
                    <span class="others__name">{{ o.name }}</span>
                    <span class="small muted">{{ o.unit }}</span>
                  </span>
                </a>
              }
              @if (poles().length) {
                <hr class="others__sep" />
              }
              @for (p of poles(); track p.id) {
                <a class="others__item card card--interactive" [routerLink]="['/compagnies/poles', p.id]">
                  <span class="others__icon" aria-hidden="true"><app-icon name="shield" [size]="24" /></span>
                  <span>
                    <span class="others__name">{{ p.name }}</span>
                    <span class="small muted">Pôle</span>
                  </span>
                </a>
              }
            </nav>
          </article>

          <aside class="roster card" aria-labelledby="roster-title">
            <app-roster [roster]="roster()" [state]="state()" (retry)="load(co.slug)" />
          </aside>
        </div>
      } @else {
        <div class="empty" style="margin-top: var(--space-6)">
          <app-icon name="flag" [size]="36" />
          <h1 style="font-size: var(--fs-2xl)">Compagnie introuvable</h1>
          <a class="btn" routerLink="/compagnies">Voir les compagnies</a>
        </div>
      }
    </div>
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-6);
      padding-block: var(--space-6) var(--space-8);
    }
    @media (min-width: 960px) {
      .layout {
        grid-template-columns: minmax(0, 1fr) 400px;
        align-items: start;
      }
      .roster {
        position: sticky;
        top: calc(var(--header-h) + var(--space-4));
        max-height: calc(100vh - var(--header-h) - var(--space-6));
        overflow-y: auto;
      }
    }
    .hero {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-5);
      margin-bottom: var(--space-5);
    }
    .hero__logo {
      width: 160px;
      height: 160px;
      object-fit: contain;
      filter: drop-shadow(0 8px 18px rgb(0 0 0 / 0.4));
    }
    .hero h1 {
      margin: 0 0 var(--space-2);
    }
    .motto {
      font-family: var(--font-display);
      font-style: italic;
      color: var(--gold-text);
      font-size: var(--fs-lg);
      margin: 0;
    }
    .lead-text {
      max-width: 70ch;
    }
    .others {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
      gap: var(--space-3);
      margin-top: var(--space-6);
    }
    .others__item {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-3);
      color: inherit;
      text-decoration: none;
    }
    .others__item img {
      object-fit: contain;
      flex-shrink: 0;
    }
    .others__item > span:last-child {
      display: flex;
      flex-direction: column;
    }
    .others__icon {
      display: grid;
      place-items: center;
      flex-shrink: 0;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: var(--gold-soft);
      border: 1px solid rgb(var(--gold-rgb) / 0.35);
      color: var(--gold-text);
    }
    .others__sep {
      grid-column: 1 / -1;
      border: 0;
      border-top: 1px solid var(--border-strong);
      margin: var(--space-2) 0;
    }
    .others__name {
      font-weight: 600;
    }
  `,
})
export class CompanyPage {
  private readonly api = inject(Api);
  private readonly seo = inject(SeoService);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });
  private readonly server = isPlatformServer(inject(PLATFORM_ID));

  readonly slug = input.required<string>();
  protected readonly company = computed(
    () => companies.find((c) => c.slug === this.slug()) ?? null,
  );
  protected readonly others = computed(() => companies.filter((c) => c.slug !== this.slug()));
  protected readonly roster = signal<CompanyRoster | null>(null);
  protected readonly poles = signal<PoleSummary[]>([]);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');

  constructor() {
    this.api
      .get<PoleSummary[]>('/poles')
      .then((p) => this.poles.set(p))
      .catch(() => undefined);
    effect(() => {
      const co = this.company();
      const slug = this.slug();
      untracked(() => {
        if (!co) {
          if (this.server && this.responseInit) this.responseInit.status = 404;
          this.seo.set({
            title: 'Compagnie introuvable',
            path: `/compagnies/${slug}`,
            noindex: true,
          });
          return;
        }
        this.seo.set({
          title: `${co.name} — ${co.unit}`,
          description: co.summary,
          path: `/compagnies/${co.slug}`,
          image: `/logo/compagnies/${co.slug}-320.webp`,
        });
        void this.load(co.slug);
      });
    });
  }

  protected async load(slug: string) {
    this.state.set('loading');
    this.roster.set(null);
    try {
      this.roster.set(await this.api.get<CompanyRoster>(`/companies/${encodeURIComponent(slug)}`));
      this.state.set('ready');
    } catch {
      this.state.set('error');
    }
  }
}
