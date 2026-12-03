import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SeoService } from '../../core/seo.service';
import { IconComponent } from '../../shared/icon.component';

/** Gestion du pôle Orga event : events et campagnes (/api/gestion/orga-event). */
@Component({
  selector: 'app-orga-event-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  template: `
    <div class="orga container">
      <header>
        <p class="stamp">Gestion du pôle</p>
        <div class="row row--between">
          <p class="orga__title"><app-icon name="calendar" [size]="22" /> Orga event</p>
          <a class="btn btn--ghost btn--sm" routerLink="/evenements"><app-icon name="eye" [size]="14" /> Voir la page publique</a>
        </div>
      </header>
      <nav class="orga__tabs" aria-label="Orga event">
        @for (l of links; track l.path) {
          <a [routerLink]="l.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" ariaCurrentWhenActive="page"
            ><app-icon [name]="l.icon" [size]="16" /> {{ l.label }}</a
          >
        }
      </nav>
      <router-outlet />
    </div>
  `,
  styles: `
    .orga {
      padding-block: var(--space-6) var(--space-8);
    }
    .orga__title {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: var(--space-3) 0 var(--space-4);
      font-family: var(--font-display);
      font-size: var(--fs-lg);
      font-weight: 600;
    }
    .orga__tabs {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
      border-bottom: 1px solid var(--border);
      margin-bottom: var(--space-5);
    }
    .orga__tabs a {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-2) var(--space-3);
      color: var(--text-muted);
      text-decoration: none;
      font-size: var(--fs-sm);
      font-weight: 500;
    }
    .orga__tabs a:hover {
      color: var(--text);
    }
    .orga__tabs a.active {
      color: var(--text);
      box-shadow: inset 0 -2px 0 var(--gold);
    }
  `,
})
export class OrgaEventLayout {
  protected readonly links = [
    { path: '/gestion/orga-event', icon: 'crosshair', label: 'Events' },
    { path: '/gestion/orga-event/campagnes', icon: 'flag', label: 'Campagnes' },
  ];
  constructor() {
    inject(SeoService).set({ title: 'Orga event', path: '/gestion/orga-event', noindex: true });
  }
}
