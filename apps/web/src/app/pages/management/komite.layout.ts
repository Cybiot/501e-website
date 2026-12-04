import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SeoService } from '../../core/seo.service';
import { IconComponent } from '../../shared/icon.component';
import { KOMITE_MEDALS_SECTION, MEDALS_SECTION } from '../admin/medals-section';

/**
 * Gestion du Komité des médailles : reprend les pages Attribution, Annonce, Catalogue et Grades
 * de l'administration, branchées sur /api/gestion/komite-des-medailles.
 */
@Component({
  selector: 'app-komite-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  providers: [{ provide: MEDALS_SECTION, useValue: KOMITE_MEDALS_SECTION }],
  template: `
    <div class="komite container">
      <header class="komite__header">
        <p class="stamp">Gestion du pôle</p>
        <p class="komite__title"><app-icon name="award" [size]="22" /> Komité des médailles</p>
      </header>
      <nav class="komite__tabs" aria-label="Komité des médailles">
        @for (l of links; track l.path) {
          <a
            [routerLink]="l.path"
            routerLinkActive="active"
            [routerLinkActiveOptions]="{ exact: true }"
            ariaCurrentWhenActive="page"
            ><app-icon [name]="l.icon" [size]="16" /> {{ l.label }}</a
          >
        }
      </nav>
      <div class="komite__content">
        <router-outlet />
      </div>
    </div>
  `,
  styles: `
    .komite {
      padding-block: var(--space-6) var(--space-8);
    }
    .komite__title {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: var(--space-3) 0 var(--space-4);
      font-family: var(--font-display);
      font-size: var(--fs-lg);
      font-weight: 600;
    }
    .komite__tabs {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
      border-bottom: 1px solid var(--border);
      margin-bottom: var(--space-5);
    }
    .komite__tabs a {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-2) var(--space-3);
      color: var(--text-muted);
      text-decoration: none;
      font-size: var(--fs-sm);
      font-weight: 500;
    }
    .komite__tabs a:hover {
      color: var(--text);
    }
    .komite__tabs a.active {
      color: var(--text);
      box-shadow: inset 0 -2px 0 var(--gold);
    }
    .komite__content {
      min-width: 0;
    }
  `,
})
export class KomiteLayout {
  protected readonly links = [
    { path: KOMITE_MEDALS_SECTION.awards, icon: 'award', label: 'Attribution des médailles' },
    { path: KOMITE_MEDALS_SECTION.announcements, icon: 'send', label: 'Annonce Discord' },
    { path: KOMITE_MEDALS_SECTION.memberAwards, icon: 'users', label: 'Médailles d’un membre' },
    { path: KOMITE_MEDALS_SECTION.catalog, icon: 'list', label: 'Catalogue des médailles' },
    { path: KOMITE_MEDALS_SECTION.ranks, icon: 'shield', label: 'Promotions et grades' },
  ];
  constructor() {
    inject(SeoService).set({ title: 'Komité des médailles', path: KOMITE_MEDALS_SECTION.awards, noindex: true });
  }
}
