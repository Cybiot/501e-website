import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SeoService } from '../../core/seo.service';
import { IconComponent } from '../../shared/icon.component';

/** Gestion du pôle Police militaire : documents du pôle et dossiers militaires (/api/gestion/police-militaire). */
@Component({
  selector: 'app-military-police-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  template: `
    <div class="mp container">
      <header>
        <p class="stamp">Gestion du pôle</p>
        <p class="mp__title"><app-icon name="shield" [size]="22" /> Police militaire</p>
      </header>
      <nav class="mp__tabs" aria-label="Police militaire">
        @for (l of links; track l.path) {
          <a [routerLink]="l.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: l.exact }" ariaCurrentWhenActive="page"
            ><app-icon [name]="l.icon" [size]="16" /> {{ l.label }}</a
          >
        }
      </nav>
      <router-outlet />
    </div>
  `,
  styles: `
    .mp {
      padding-block: var(--space-6) var(--space-8);
    }
    .mp__title {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: var(--space-3) 0 var(--space-4);
      font-family: var(--font-display);
      font-size: var(--fs-lg);
      font-weight: 600;
    }
    .mp__tabs {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
      border-bottom: 1px solid var(--border);
      margin-bottom: var(--space-5);
    }
    .mp__tabs a {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-2) var(--space-3);
      color: var(--text-muted);
      text-decoration: none;
      font-size: var(--fs-sm);
      font-weight: 500;
    }
    .mp__tabs a:hover {
      color: var(--text);
    }
    .mp__tabs a.active {
      color: var(--text);
      box-shadow: inset 0 -2px 0 var(--gold);
    }
  `,
})
export class MilitaryPoliceLayout {
  protected readonly links = [
    { path: '/gestion/police-militaire', icon: 'book', label: 'Documents du pôle', exact: true },
    { path: '/gestion/police-militaire/dossiers', icon: 'file-text', label: 'Dossiers militaires', exact: false },
  ];
  constructor() {
    inject(SeoService).set({ title: 'Police militaire', path: '/gestion/police-militaire', noindex: true });
  }
}
