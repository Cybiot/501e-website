import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SeoService } from '../../core/seo.service';
import { IconComponent } from '../../shared/icon.component';

/** Gestion du pôle Staff Toccoa : évaluation des Pvt, cycle de formation, aptitudes et informations (/api/gestion/toccoa). */
@Component({
  selector: 'app-toccoa-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  template: `
    <div class="tc container">
      <header>
        <p class="stamp">Gestion du pôle</p>
        <p class="tc__title"><app-icon name="graduation" [size]="22" /> Staff Toccoa</p>
      </header>
      <nav class="tc__tabs" aria-label="Staff Toccoa">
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
    .tc {
      padding-block: var(--space-6) var(--space-8);
    }
    .tc__title {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: var(--space-3) 0 var(--space-4);
      font-family: var(--font-display);
      font-size: var(--fs-lg);
      font-weight: 600;
    }
    .tc__tabs {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
      border-bottom: 1px solid var(--border);
      margin-bottom: var(--space-5);
    }
    .tc__tabs a {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-2) var(--space-3);
      color: var(--text-muted);
      text-decoration: none;
      font-size: var(--fs-sm);
      font-weight: 500;
    }
    .tc__tabs a:hover {
      color: var(--text);
    }
    .tc__tabs a.active {
      color: var(--text);
      box-shadow: inset 0 -2px 0 var(--gold);
    }
  `,
})
export class ToccoaLayout {
  protected readonly links = [
    { path: '/gestion/toccoa', icon: 'users', label: 'Évaluation des Pvt', exact: true },
    { path: '/gestion/toccoa/cycle', icon: 'flag', label: 'Cycle de formation', exact: true },
    { path: '/gestion/toccoa/aptitudes', icon: 'list', label: 'Aptitudes', exact: true },
    { path: '/gestion/toccoa/documents-pvt', icon: 'file-text', label: 'Documents des Pvt', exact: true },
    { path: '/gestion/toccoa/informations', icon: 'book', label: 'Informations', exact: true },
  ];
  constructor() {
    inject(SeoService).set({ title: 'Staff Toccoa', path: '/gestion/toccoa', noindex: true });
  }
}
