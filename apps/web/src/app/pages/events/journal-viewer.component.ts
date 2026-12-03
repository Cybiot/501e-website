import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { JournalEdition } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

/** Édition affichée dans la visionneuse, avec sa campagne quand elle n'est pas évidente (page Events). */
export interface JournalViewerItem {
  edition: JournalEdition;
  campaign?: { id: string; name: string };
}

/**
 * Visionneuse du journal : l'image en grand, son titre, sa date et sa description.
 * Plusieurs éditions : navigation précédente / suivante (boutons ou flèches du clavier).
 */
@Component({
  selector: 'app-journal-viewer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, IconComponent],
  template: `
    <dialog
      #dialog
      class="ev-lightbox jr-viewer"
      [attr.aria-label]="current() ? 'Journal : ' + current()!.edition.title : 'Journal'"
      (click)="onClick($event)"
      (keydown)="onKey($event)"
      (close)="index.set(null)"
    >
      @if (current(); as it) {
        <div class="ev-lightbox__bar">
          @if (items().length > 1) {
            <span class="jr-viewer__count small mono">{{ index()! + 1 }} / {{ items().length }}</span>
          }
          <div class="jr-viewer__zoom" role="group" aria-label="Zoom">
            <button type="button" class="btn btn--sm btn--icon" (click)="zoomBy(1 / ZOOM_STEP)" [disabled]="!canZoomOut()" aria-label="Dézoomer">
              <app-icon name="minus" [size]="14" />
            </button>
            <button type="button" class="btn btn--sm jr-viewer__pct mono" (click)="fit()" [disabled]="zoom() === null" title="Ajuster à l'écran">
              {{ zoomPct() }} %
            </button>
            <button type="button" class="btn btn--sm btn--icon" (click)="zoomBy(ZOOM_STEP)" [disabled]="!canZoomIn()" aria-label="Zoomer">
              <app-icon name="plus" [size]="14" />
            </button>
          </div>
          <a class="btn btn--sm" [href]="it.edition.imageUrl" target="_blank" rel="noopener">
            <app-icon name="external" [size]="14" /> Ouvrir l'image
          </a>
          <button type="button" class="btn btn--sm btn--icon" (click)="close()" aria-label="Fermer">
            <app-icon name="x" [size]="18" />
          </button>
        </div>
        <div class="jr-viewer__body">
          @if (items().length > 1) {
            <button type="button" class="btn btn--icon jr-viewer__nav" (click)="step(-1)" aria-label="Édition précédente">
              <app-icon name="chevron-left" [size]="22" />
            </button>
          }
          <div
            #stage
            class="ev-lightbox__stage jr-viewer__stage"
            [class.is-zoomed]="zoom() !== null"
            (wheel)="onWheel($event)"
          >
            <img
              #img
              [src]="it.edition.imageUrl"
              [alt]="it.edition.title"
              [style.width.px]="zoomedWidth()"
              (load)="onImgLoad()"
              (click)="toggleZoom()"
            />
          </div>
          @if (items().length > 1) {
            <button type="button" class="btn btn--icon jr-viewer__nav" (click)="step(1)" aria-label="Édition suivante">
              <app-icon name="chevron-right" [size]="22" />
            </button>
          }
        </div>
        <div class="jr-viewer__caption">
          <p class="eyebrow" style="margin: 0">
            Le journal · {{ it.edition.publishedOn | date: 'd MMMM y' : 'UTC' }}
          </p>
          <h2 class="jr-viewer__title">{{ it.edition.title }}</h2>
          @if (it.edition.description) {
            <p class="jr-viewer__desc">{{ it.edition.description }}</p>
          }
          @if (it.campaign; as c) {
            <a class="btn btn--sm" [routerLink]="['/evenements/campagnes', c.id]" fragment="journal" (click)="close()">
              <app-icon name="flag" [size]="14" /> {{ c.name }} : toutes les éditions
            </a>
          }
        </div>
      }
    </dialog>
  `,
  styleUrls: ['./events.css', './journal.css'],
})
export class JournalViewerComponent {
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly img = viewChild<ElementRef<HTMLImageElement>>('img');
  private readonly injector = inject(Injector);

  protected readonly ZOOM_STEP = 1.25;
  private readonly MAX_ZOOM = 4;

  readonly items = input.required<JournalViewerItem[]>();
  protected readonly index = signal<number | null>(null);
  protected readonly current = computed(() => {
    const i = this.index();
    return i === null ? null : (this.items()[i] ?? null);
  });

  /** Échelle par rapport à la taille réelle de l'image ; null = ajustée à l'écran. */
  protected readonly zoom = signal<number | null>(null);
  /** Échelle de l'image quand elle est ajustée à l'écran (≤ 1). */
  private readonly fitScale = signal(1);
  private readonly naturalWidth = signal(0);

  protected readonly zoomPct = computed(() => Math.round((this.zoom() ?? this.fitScale()) * 100));
  protected readonly zoomedWidth = computed(() => {
    const z = this.zoom();
    return z === null || !this.naturalWidth() ? null : Math.round(this.naturalWidth() * z);
  });
  protected readonly canZoomOut = computed(() => this.zoom() !== null);
  protected readonly canZoomIn = computed(() => (this.zoom() ?? this.fitScale()) < this.MAX_ZOOM);

  open(index: number) {
    this.index.set(index);
    this.zoom.set(null);
    const el = this.dialog().nativeElement;
    if (!el.open) el.showModal();
  }

  protected close() {
    this.dialog().nativeElement.close();
  }

  protected step(delta: number) {
    const n = this.items().length;
    const i = this.index();
    if (i === null || n < 2) return;
    this.zoom.set(null);
    this.index.set((i + delta + n) % n);
  }

  protected onKey(ev: KeyboardEvent) {
    if (ev.key === 'ArrowLeft' && this.zoom() === null) this.step(-1);
    else if (ev.key === 'ArrowRight' && this.zoom() === null) this.step(1);
    else if (ev.key === '+' || ev.key === '=') this.zoomBy(this.ZOOM_STEP);
    else if (ev.key === '-') this.zoomBy(1 / this.ZOOM_STEP);
    else if (ev.key === '0') this.fit();
    else return;
    ev.preventDefault();
  }

  protected onImgLoad() {
    const img = this.img()?.nativeElement;
    if (!img) return;
    this.naturalWidth.set(img.naturalWidth);
    this.measureFit();
  }

  @HostListener('window:resize')
  protected measureFit() {
    const img = this.img()?.nativeElement;
    if (!img || !img.naturalWidth || this.zoom() !== null) return;
    this.fitScale.set(Math.min(1, img.clientWidth / img.naturalWidth));
  }

  protected fit() {
    this.zoom.set(null);
  }

  /** Clic sur l'image : bascule entre « ajustée à l'écran » et un agrandissement (taille réelle au moins). */
  protected toggleZoom() {
    if (this.zoom() !== null) this.fit();
    else this.setZoom(Math.max(1, this.fitScale() * 2));
  }

  /** Ctrl + molette (ou pincement sur pavé tactile) : zoom centré sur le pointeur. */
  protected onWheel(ev: WheelEvent) {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    this.zoomBy(ev.deltaY < 0 ? this.ZOOM_STEP : 1 / this.ZOOM_STEP, ev);
  }

  protected zoomBy(factor: number, anchor?: { clientX: number; clientY: number }) {
    this.measureFit();
    this.setZoom((this.zoom() ?? this.fitScale()) * factor, anchor);
  }

  /** Applique un zoom en gardant fixe le point visé (pointeur, sinon centre de la vue). */
  private setZoom(next: number, anchor?: { clientX: number; clientY: number }) {
    const stage = this.stage()?.nativeElement;
    const img = this.img()?.nativeElement;
    if (!stage || !img || !img.naturalWidth) return;
    if (next <= this.fitScale() + 1e-3) return this.fit();
    next = Math.min(next, this.MAX_ZOOM);

    const s = stage.getBoundingClientRect();
    const r = img.getBoundingClientRect();
    const px = anchor ? anchor.clientX - s.left : s.width / 2;
    const py = anchor ? anchor.clientY - s.top : s.height / 2;
    // Position relative (0–1) du point visé sur l'image avant le zoom.
    const rx = r.width ? (px + s.left - r.left) / r.width : 0.5;
    const ry = r.height ? (py + s.top - r.top) / r.height : 0.5;

    this.zoom.set(next);
    afterNextRender(
      () => {
        const nr = img.getBoundingClientRect();
        stage.scrollLeft += nr.left + rx * nr.width - (s.left + px);
        stage.scrollTop += nr.top + ry * nr.height - (s.top + py);
      },
      { injector: this.injector },
    );
  }

  /** Un clic sur le fond (hors image, légende et boutons) ferme la visionneuse ; Échap est géré par <dialog>. */
  protected onClick(ev: MouseEvent) {
    const t = ev.target as HTMLElement;
    if (t === ev.currentTarget || t.classList.contains('ev-lightbox__stage') || t.classList.contains('jr-viewer__body'))
      this.close();
  }
}
