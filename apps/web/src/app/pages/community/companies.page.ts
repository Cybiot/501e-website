import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import companies from '../../../content/compagnies.json';
import content from '../../../content/communaute.json';
import { Api } from '../../core/api.service';
import { PoleSummary } from '../../core/models';
import { poleIcon } from '../../core/management-poles';
import { SeoService } from '../../core/seo.service';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { IconComponent } from '../../shared/icon.component';
import { RevealDirective } from '../../shared/reveal.directive';

/** Hors compagnies de combat : affichés après elles, dans cet ordre. */
const SUPPORT_SLUGS = ['etat-major', 'camp-toccoa'];

/** Compagnies (dont l'État-major et le camp Toccoa) puis, sous une barre, les pôles transverses. */
@Component({
  selector: 'app-companies-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, NgTemplateOutlet, IconComponent, BreadcrumbComponent, RevealDirective],
  template: `
    <div class="container">
      <header class="page-header">
        <app-breadcrumb [items]="[{ label: 'Compagnies & Pôles' }]" />
        <p class="eyebrow" style="margin-top: var(--space-5)">Organisation du régiment</p>
        <h1>Compagnies &amp; Pôles</h1>
        <p>{{ intro }}</p>
      </header>

      <section class="section section--tight" aria-labelledby="companies-title">
        <h2 class="companies__title" id="companies-title">Compagnies</h2>
        <div class="grid" style="--min: 220px">
          @for (co of companies; track co.slug; let i = $index) {
            <ng-container *ngTemplateOutlet="card; context: { $implicit: co, delay: i * 80 }" />
          }
        </div>
      </section>

      @if (poles().length) {
        <hr class="companies__sep" />
        <section class="section section--tight" aria-labelledby="poles-title">
          <h2 class="companies__title" id="poles-title">Pôles</h2>
          <div class="grid" style="--min: 220px">
            @for (p of poles(); track p.id; let i = $index) {
              <a class="card card--interactive company" [routerLink]="['/compagnies/poles', p.id]" [appReveal]="i * 80">
                <span class="pole__icon" aria-hidden="true"><app-icon [name]="poleIcon(p.name)" [size]="64" /></span>
                <h2 class="company__name">{{ p.name }}</h2>
                <p class="company__unit mono small">Pôle · {{ p.memberCount }} membre{{ p.memberCount > 1 ? 's' : '' }}</p>
                @if (p.description) {
                  <p class="muted small" style="margin: 0">{{ p.description }}</p>
                }
                <span class="company__more small">Voir le pôle <app-icon name="arrow-right" [size]="14" /></span>
              </a>
            }
          </div>
        </section>
      }
    </div>

    <ng-template #card let-co let-delay="delay">
      <a class="card card--interactive company" [routerLink]="['/compagnies', co.slug]" [appReveal]="delay">
        <img
          class="company__logo"
          [src]="'/logo/compagnies/' + co.slug + '-320.webp'"
          [srcset]="'/logo/compagnies/' + co.slug + '-160.webp 160w, /logo/compagnies/' + co.slug + '-320.webp 320w'"
          sizes="160px"
          alt=""
          width="160"
          height="160"
          loading="lazy"
        />
        <h2 class="company__name">{{ co.name }}</h2>
        <p class="company__unit mono small">{{ co.unit }}</p>
        <p class="company__motto small">« {{ co.motto }} »</p>
        <p class="muted small" style="margin: 0">{{ co.summary }}</p>
        <span class="company__more small">Voir la compagnie <app-icon name="arrow-right" [size]="14" /></span>
      </a>
    </ng-template>
  `,
  styles: `
    .companies__sep {
      border: 0;
      border-top: 1px solid var(--border-strong);
      margin: var(--space-4) 0;
    }
    .companies__title {
      margin: 0 0 var(--space-5);
      font-size: var(--fs-xl);
    }
    .company {
      color: inherit;
      text-decoration: none;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .company__logo {
      width: 140px;
      height: 140px;
      object-fit: contain;
      margin-bottom: var(--space-4);
      filter: drop-shadow(0 6px 14px rgb(0 0 0 / 0.35));
    }
    .pole__icon {
      display: grid;
      place-items: center;
      width: 140px;
      height: 140px;
      margin-bottom: var(--space-4);
      border-radius: 50%;
      background: var(--gold-soft);
      border: 1px solid rgb(var(--gold-rgb) / 0.35);
      color: var(--gold-text);
    }
    .company__name {
      margin: 0 0 var(--space-1);
      font-size: var(--fs-lg);
    }
    .company__unit {
      color: var(--gold-text);
      margin: 0 0 var(--space-2);
    }
    .company__motto {
      font-style: italic;
      color: var(--text-muted);
      margin: 0 0 var(--space-3);
    }
    .company__more {
      margin-top: auto;
      padding-top: var(--space-4);
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      color: var(--olive-text);
      font-weight: 600;
    }
  `,
})
export class CompaniesPage {
  /** Compagnies de combat puis État-major et camp Toccoa ; les pôles en dessous, sous une barre. */
  protected readonly companies = [
    ...companies.filter((c) => !SUPPORT_SLUGS.includes(c.slug)),
    ...SUPPORT_SLUGS.map((slug) => companies.find((c) => c.slug === slug)).filter((c) => !!c),
  ];
  protected readonly intro = content.organisation.companies.text;
  /** Pôles transverses (Recruteur, Staff Toccoa…), sous les compagnies. */
  protected readonly poles = signal<PoleSummary[]>([]);
  protected readonly poleIcon = poleIcon;
  constructor() {
    inject(Api)
      .get<PoleSummary[]>('/poles')
      .then((p) => this.poles.set(p))
      .catch(() => undefined);
    inject(SeoService).set({
      title: 'Compagnies & Pôles',
      description:
        'Les compagnies de la 501e (Steel Hawk, Blood Wall, Sledge Hammer, État-major, camp Toccoa) et ses pôles.',
      path: '/compagnies',
    });
  }
}
