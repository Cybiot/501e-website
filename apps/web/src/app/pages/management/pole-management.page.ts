import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { MANAGEMENT_POLES } from '../../core/management-poles';
import { SeoService } from '../../core/seo.service';
import { IconComponent } from '../../shared/icon.component';

/** Page de gestion d'un pôle — contenu à venir. */
@Component({
  selector: 'app-pole-management-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    <div class="container management">
      @if (pole(); as p) {
        <p class="stamp">Gestion du pôle</p>
        <h1><app-icon [name]="p.icon" [size]="32" /> {{ p.label }}</h1>
        <p class="muted management__wip">
          <app-icon name="clock" [size]="18" /> En cours de développement
        </p>
      }
    </div>
  `,
  styles: `
    .management {
      padding-block: var(--space-9);
      text-align: center;
    }
    .management h1 {
      display: inline-flex;
      align-items: center;
      gap: var(--space-3);
    }
    .management__wip {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
    }
  `,
})
export class PoleManagementPage {
  /** Paramètre de route :slug (withComponentInputBinding). */
  readonly slug = input<string>('');
  readonly pole = computed(() => MANAGEMENT_POLES.find((p) => p.slug === this.slug()));

  constructor() {
    const seo = inject(SeoService);
    effect(() => {
      const p = this.pole();
      if (p) seo.set({ title: `Gestion — ${p.label}`, noindex: true });
    });
  }
}
