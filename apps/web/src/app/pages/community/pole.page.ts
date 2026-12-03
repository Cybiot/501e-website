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
import { Api, ApiError } from '../../core/api.service';
import { PoleRoster, PoleSummary } from '../../core/models';
import { poleIcon } from '../../core/management-poles';
import { SeoService } from '../../core/seo.service';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { IconComponent } from '../../shared/icon.component';
import { RosterComponent } from '../../shared/roster.component';

/** Fiche d'un pôle (Recruteur, Staff Toccoa…) : description et effectif, responsable en tête. */
@Component({
  selector: 'app-pole-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, BreadcrumbComponent, IconComponent, RosterComponent],
  template: `
    <div class="container">
      @if (state() === 'notfound') {
        <div class="empty" style="margin-top: var(--space-6)">
          <app-icon name="flag" [size]="36" />
          <h1 style="font-size: var(--fs-2xl)">Pôle introuvable</h1>
          <a class="btn" routerLink="/compagnies">Voir les compagnies</a>
        </div>
      } @else {
        <div class="page-header" style="padding-bottom: 0">
          <app-breadcrumb
            [items]="[{ label: 'Compagnies & Pôles', link: '/compagnies' }, { label: pole()?.name ?? 'Pôle' }]"
          />
        </div>

        <div class="layout">
          <article class="main">
            <header class="hero">
              <span class="hero__icon" aria-hidden="true"><app-icon [name]="poleIcon(pole()?.name ?? '')" [size]="72" /></span>
              <div>
                <p class="eyebrow">Pôle</p>
                @if (pole(); as p) {
                  <h1>{{ p.name }}</h1>
                } @else {
                  <div class="skeleton" style="height: 48px; width: 260px"></div>
                }
              </div>
            </header>
            @if (pole()?.description; as d) {
              <p class="lead-text">{{ d }}</p>
            }

            <nav class="others" aria-label="Compagnies et autres pôles">
              @for (o of companies; track o.slug) {
                <a class="others__item card card--interactive" [routerLink]="['/compagnies', o.slug]">
                  <img [src]="'/logo/compagnies/' + o.slug + '-160.webp'" alt="" width="48" height="48" loading="lazy" />
                  <span class="others__text">
                    <span class="others__name">{{ o.name }}</span>
                    <span class="small muted">{{ o.unit }}</span>
                  </span>
                </a>
              }
              @if (otherPoles().length) {
                <hr class="others__sep" />
              }
              @for (o of otherPoles(); track o.id) {
                <a class="others__item card card--interactive" [routerLink]="['/compagnies/poles', o.id]">
                  <span class="others__icon" aria-hidden="true"><app-icon [name]="poleIcon(o.name)" [size]="24" /></span>
                  <span class="others__text">
                    <span class="others__name">{{ o.name }}</span>
                    <span class="small muted">Pôle</span>
                  </span>
                </a>
              }
            </nav>
          </article>

          <aside class="roster card" aria-labelledby="roster-title">
            <app-roster [roster]="pole()" [state]="rosterState()" (retry)="load(id())" />
          </aside>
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
    .hero__icon,
    .others__icon {
      display: grid;
      place-items: center;
      flex-shrink: 0;
      border-radius: 50%;
      background: var(--gold-soft);
      border: 1px solid rgb(var(--gold-rgb) / 0.35);
      color: var(--gold-text);
    }
    .hero__icon {
      width: 160px;
      height: 160px;
    }
    .others__icon {
      width: 48px;
      height: 48px;
    }
    .hero h1 {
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
    .others__text {
      display: flex;
      flex-direction: column;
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
export class PolePage {
  private readonly api = inject(Api);
  private readonly seo = inject(SeoService);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });
  private readonly server = isPlatformServer(inject(PLATFORM_ID));

  readonly id = input.required<string>();
  protected readonly companies = companies;
  protected readonly pole = signal<PoleRoster | null>(null);
  protected readonly poles = signal<PoleSummary[]>([]);
  protected readonly poleIcon = poleIcon;
  protected readonly otherPoles = computed(() => this.poles().filter((p) => p.id !== this.id()));
  protected readonly state = signal<'loading' | 'ready' | 'error' | 'notfound'>('loading');
  protected readonly rosterState = computed(() => {
    const s = this.state();
    return s === 'notfound' ? 'error' : s;
  });

  constructor() {
    this.api
      .get<PoleSummary[]>('/poles')
      .then((p) => this.poles.set(p))
      .catch(() => undefined);
    effect(() => {
      const id = this.id();
      untracked(() => void this.load(id));
    });
  }

  protected async load(id: string) {
    this.state.set('loading');
    this.pole.set(null);
    try {
      const p = await this.api.get<PoleRoster>(`/poles/${encodeURIComponent(id)}`);
      this.pole.set(p);
      this.state.set('ready');
      this.seo.set({
        title: `${p.name} — Pôle`,
        description: p.description || `Le pôle ${p.name} de la 501e et ses membres.`,
        path: `/compagnies/poles/${p.id}`,
      });
    } catch (err) {
      if ((err as ApiError).status === 404) {
        if (this.server && this.responseInit) this.responseInit.status = 404;
        this.seo.set({ title: 'Pôle introuvable', path: `/compagnies/poles/${id}`, noindex: true });
        this.state.set('notfound');
      } else {
        this.state.set('error');
      }
    }
  }
}
