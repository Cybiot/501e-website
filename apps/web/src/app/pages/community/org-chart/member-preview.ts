import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injectable,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { IconComponent } from '../../../shared/icon.component';
import { MemberPage } from '../../members/member.page';

/** Membre affiché dans la popup de l'organigramme (fourni par app-org-chart). */
@Injectable()
export class MemberPreview {
  readonly id = signal<string | null>(null);
  open(id: string) {
    this.id.set(id);
  }
  close() {
    this.id.set(null);
  }
}

/**
 * Popup « fiche du membre » de l'organigramme : la page profil en mode intégré, chargée à la
 * demande, dans un `<dialog>` modal. Fermeture : bouton, touche Échap, clic sur le fond, ou toute
 * navigation (bouton « Voir la page du profil », lien vers la compagnie…).
 */
@Component({
  selector: 'app-member-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, MemberPage],
  template: `
    <dialog
      #dialog
      class="mp"
      aria-label="Fiche du membre"
      (close)="preview.close()"
      (click)="onClick($event)"
    >
      @if (preview.id(); as id) {
        <div class="mp__panel">
          <div class="mp__bar">
            <a class="btn btn--sm" [routerLink]="['/membres', id]">
              Voir la page du profil <app-icon name="arrow-right" [size]="14" />
            </a>
            <button
              type="button"
              class="btn btn--ghost btn--icon"
              aria-label="Fermer"
              title="Fermer (Échap)"
              autofocus
              (click)="dialog.close()"
            >
              <app-icon name="x" [size]="20" />
            </button>
          </div>
          <div class="mp__body">
            @defer (on immediate) {
              <app-member-page [id]="id" [embedded]="true" />
            } @placeholder {
              <div class="skeleton" style="height: 320px"></div>
            }
          </div>
        </div>
      }
    </dialog>
  `,
  styles: `
    .mp {
      width: min(960px, calc(100vw - 2 * var(--space-4)));
      max-width: none;
      max-height: calc(100dvh - 2 * var(--space-4));
      padding: 0;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      box-shadow: 0 24px 60px rgb(0 0 0 / 0.5);
      overflow: hidden;
    }
    .mp[open] {
      display: flex;
      animation: mp-in 0.2s ease-out;
    }
    .mp::backdrop {
      background: rgb(0 0 0 / 0.7);
      backdrop-filter: blur(2px);
    }
    @keyframes mp-in {
      from {
        opacity: 0;
        transform: translateY(12px) scale(0.98);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .mp[open] {
        animation: none;
      }
    }
    .mp__panel {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-height: 0;
    }
    .mp__bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      padding: var(--space-3) var(--space-4);
      border-bottom: 1px solid var(--border);
      background: var(--surface-1);
    }
    .mp__body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: var(--space-5);
    }
    @media (max-width: 599px) {
      .mp {
        width: 100vw;
        max-height: 100dvh;
        height: 100dvh;
        border-radius: 0;
        border: 0;
      }
      .mp__body {
        padding: var(--space-4);
      }
    }
  `,
})
export class MemberPreviewComponent {
  protected readonly preview = inject(MemberPreview);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    const root = inject(DOCUMENT).documentElement;
    effect(() => {
      const open = !!this.preview.id();
      const d = this.dialog().nativeElement;
      if (open && !d.open) d.showModal();
      if (!open && d.open) d.close();
      // Pas de défilement de la page derrière la popup.
      root.style.overflow = open ? 'hidden' : '';
    });
    const sub = inject(Router).events.subscribe((e) => {
      if (e instanceof NavigationStart) this.preview.close();
    });
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      root.style.overflow = '';
    });
  }

  /** Un clic sur le fond (en dehors du panneau) ferme la popup ; Échap est géré par <dialog>. */
  protected onClick(ev: MouseEvent) {
    if (ev.target === ev.currentTarget) this.dialog().nativeElement.close();
  }
}
