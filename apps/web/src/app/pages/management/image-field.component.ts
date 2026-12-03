import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, ApiError } from '../../core/api.service';
import { LibraryImage } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';
import { ImageChoice, MAX_IMAGE_BYTES } from './orga-forms';

const API = '/gestion/orga-event/images';

/**
 * Champ image des formulaires Orga event : aperçu de l'image choisie et bibliothèque de toutes
 * les images déjà enregistrées. Toute image envoyée depuis la bibliothèque y est conservée.
 */
@Component({
  selector: 'app-image-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, IconComponent],
  template: `
    <div class="orga-image">
      <span class="label">{{ label() }} (facultatif)</span>
      <button type="button" class="orga-image__preview" (click)="open()" [attr.aria-label]="'Choisir : ' + label()">
        @if (value(); as v) {
          <img [src]="v.url" alt="" />
        } @else {
          <app-icon [name]="icon()" [size]="28" />
        }
      </button>
      <div class="row" style="gap: var(--space-1)">
        <button type="button" class="btn btn--sm" (click)="open()"><app-icon name="image" [size]="14" /> {{ value() ? 'Changer' : 'Choisir' }}</button>
        @if (value()) {
          <button type="button" class="btn btn--ghost btn--sm" (click)="valueChange.emit(null)"><app-icon name="x" [size]="14" /> Retirer</button>
        }
      </div>
    </div>

    @if (picking()) {
      <div class="modal-backdrop" (click)="picking.set(false)">
        <div class="modal modal--wide library" role="dialog" aria-modal="true" aria-labelledby="library-title" (click)="$event.stopPropagation()">
          <div class="row row--between">
            <h2 id="library-title" style="margin: 0">Bibliothèque d'images</h2>
            <label class="btn btn--primary btn--sm" [class.disabled]="uploading()">
              @if (uploading()) {
                <app-icon name="loader" class="spin" [size]="14" />
              } @else {
                <app-icon name="upload" [size]="14" />
              }
              Ajouter des images
              <input class="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp" (change)="upload($event)" [disabled]="uploading()" />
            </label>
          </div>
          <p class="small muted">Choisis l'image « {{ label() }} ». JPG, PNG ou WebP, 5 Mo max. ; chaque image envoyée reste dans la bibliothèque (images publiques).</p>
          <div class="input-icon" style="margin-bottom: var(--space-3)">
            <app-icon name="search" [size]="16" />
            <input class="input" placeholder="Filtrer par nom…" aria-label="Filtrer les images par nom" [(ngModel)]="query" [ngModelOptions]="{ standalone: true }" (ngModelChange)="filter.set($event)" />
          </div>

          @if (images() === null) {
            <div class="library__grid">
              @for (i of [1, 2, 3, 4]; track i) {
                <div class="skeleton" style="aspect-ratio: 4 / 3"></div>
              }
            </div>
          } @else if (!filtered().length) {
            <div class="empty">
              <app-icon name="image" [size]="32" />
              <p>{{ images()!.length ? 'Aucune image ne correspond.' : 'La bibliothèque est vide : ajoute une première image.' }}</p>
            </div>
          } @else {
            <ul class="library__grid" role="listbox" [attr.aria-label]="'Images pour : ' + label()">
              @for (img of filtered(); track img.id) {
                <li class="library__item" [class.selected]="img.id === value()?.id">
                  <button
                    type="button"
                    class="library__pick"
                    role="option"
                    [attr.aria-selected]="img.id === value()?.id"
                    (click)="pick(img)"
                    [title]="img.name"
                  >
                    <img [src]="img.url" alt="" loading="lazy" />
                    <span class="library__name">{{ img.name }}</span>
                    <span class="library__meta">
                      {{ img.createdAt | date: 'dd/MM/yyyy' }}
                      · {{ img.usedBy ? 'utilisée ' + img.usedBy + '×' : 'inutilisée' }}
                    </span>
                  </button>
                  @if (!img.usedBy) {
                    <button type="button" class="library__delete" (click)="remove(img)" [attr.aria-label]="'Supprimer ' + img.name" title="Supprimer de la bibliothèque">
                      <app-icon name="trash" [size]="14" />
                    </button>
                  }
                </li>
              }
            </ul>
          }
          <div class="modal__actions">
            <button type="button" class="btn btn--ghost" (click)="picking.set(false)">Fermer</button>
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './orga.css',
})
export class ImageFieldComponent {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  readonly label = input.required<string>();
  readonly icon = input('image');
  readonly value = input<ImageChoice | null>(null);
  readonly valueChange = output<ImageChoice | null>();

  protected readonly picking = signal(false);
  protected readonly uploading = signal(false);
  protected readonly images = signal<LibraryImage[] | null>(null);
  protected readonly filter = signal('');
  protected query = '';
  protected readonly filtered = computed(() => {
    const q = this.filter().trim().toLocaleLowerCase('fr');
    const all = this.images() ?? [];
    return q ? all.filter((i) => i.name.toLocaleLowerCase('fr').includes(q)) : all;
  });

  protected open() {
    this.query = '';
    this.filter.set('');
    this.picking.set(true);
    void this.load();
  }

  private async load() {
    try {
      this.images.set(await this.api.get<LibraryImage[]>(API));
    } catch (err) {
      this.toast.error((err as ApiError).message);
      this.picking.set(false);
    }
  }

  protected pick(img: LibraryImage) {
    this.valueChange.emit({ id: img.id, url: img.url });
    this.picking.set(false);
  }

  protected async upload(e: Event) {
    const inputEl = e.target as HTMLInputElement;
    const files = Array.from(inputEl.files ?? []);
    inputEl.value = '';
    if (!files.length) return;
    const tooBig = files.filter((f) => f.size > MAX_IMAGE_BYTES);
    if (tooBig.length) {
      this.toast.error(`Image trop lourde (5 Mo maximum) : ${tooBig.map((f) => f.name).join(', ')}.`);
      return;
    }
    if (files.length > 10) {
      this.toast.error('10 images maximum par envoi.');
      return;
    }
    const form = new FormData();
    for (const f of files) form.append('files', f);
    this.uploading.set(true);
    try {
      const added = await this.api.upload<LibraryImage[]>(API, form);
      this.toast.success(added.length > 1 ? `${added.length} images ajoutées à la bibliothèque.` : 'Image ajoutée à la bibliothèque.');
      // Une seule image envoyée : choisie directement.
      if (added.length === 1) this.pick(added[0]!);
      else await this.load();
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.uploading.set(false);
    }
  }

  protected async remove(img: LibraryImage) {
    if (!confirm(`Supprimer définitivement « ${img.name} » de la bibliothèque ?`)) return;
    try {
      await this.api.delete(`${API}/${img.id}`);
      this.images.update((list) => list?.filter((i) => i.id !== img.id) ?? null);
      if (this.value()?.id === img.id) this.valueChange.emit(null);
      this.toast.success('Image supprimée.');
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }
}
