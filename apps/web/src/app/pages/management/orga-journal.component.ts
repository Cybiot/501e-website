import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, ApiError } from '../../core/api.service';
import { JournalEdition } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';

/** Taille maximale d'une image d'édition (contrôlée aussi par l'API). */
const MAX_JOURNAL_BYTES = 10 * 1024 * 1024;

interface EditionForm {
  id: string | null;
  title: string;
  description: string;
  publishedOn: string;
  /** Image actuelle (modification) ; remplacée si un fichier est choisi. */
  imageUrl: string | null;
  file: File | null;
  /** Aperçu local du fichier choisi. */
  previewUrl: string | null;
}

/** Date du jour au format AAAA-MM-JJ (fuseau du navigateur). */
function today() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Journal d'une campagne : éditions (image, titre, description, date de parution).
 * Chaque action est enregistrée immédiatement, indépendamment du formulaire de la campagne.
 */
@Component({
  selector: 'app-orga-journal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, IconComponent],
  template: `
    <div class="modal-backdrop" (click)="close()">
      <div
        class="modal modal--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="journal-title"
        (click)="$event.stopPropagation()"
      >
        <div class="row row--between">
          <h2 id="journal-title" style="margin: 0">
            <app-icon name="newspaper" [size]="18" /> Le journal · {{ campaign().name }}
          </h2>
          @if (!form()) {
            <button type="button" class="btn btn--primary btn--sm" (click)="create()">
              <app-icon name="plus" [size]="14" /> Nouvelle édition
            </button>
          }
        </div>

        @if (form(); as f) {
          <form class="orga-form" style="margin-top: var(--space-4)" (submit)="$event.preventDefault(); save()">
            <h3 style="margin-top: 0">{{ f.id ? 'Modifier l’édition' : 'Nouvelle édition' }}</h3>
            <div class="jr-form">
              <div class="orga-image">
                <span class="label">Image{{ f.id ? '' : ' (obligatoire)' }}</span>
                <label class="orga-image__preview jr-form__preview">
                  @if (f.previewUrl ?? f.imageUrl; as src) {
                    <img [src]="src" alt="" />
                  } @else {
                    <app-icon name="newspaper" [size]="28" />
                  }
                  <input
                    class="sr-only"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    (change)="pickFile($event)"
                    aria-label="Image de l’édition"
                  />
                </label>
                <span class="field__hint">JPG, PNG ou WebP, 10 Mo max.</span>
              </div>
              <div>
                <div class="field">
                  <label for="jr-title">Titre</label>
                  <input
                    id="jr-title"
                    class="input"
                    required
                    maxlength="120"
                    name="title"
                    [ngModel]="f.title"
                    (ngModelChange)="patch({ title: $event })"
                  />
                </div>
                <div class="field">
                  <label for="jr-date">Date de parution</label>
                  <input
                    id="jr-date"
                    class="input"
                    type="date"
                    required
                    name="publishedOn"
                    [ngModel]="f.publishedOn"
                    (ngModelChange)="patch({ publishedOn: $event })"
                  />
                  <span class="field__hint">Classe les éditions et les journaux mis en avant sur la page Events.</span>
                </div>
                <div class="field">
                  <label for="jr-desc">Description (facultatif)</label>
                  <textarea
                    id="jr-desc"
                    class="textarea"
                    rows="4"
                    maxlength="2000"
                    name="description"
                    [ngModel]="f.description"
                    (ngModelChange)="patch({ description: $event })"
                  ></textarea>
                </div>
              </div>
            </div>
            <div class="modal__actions">
              <button type="button" class="btn btn--ghost" (click)="cancel()">Annuler</button>
              <button
                type="submit"
                class="btn btn--primary"
                [disabled]="saving() || !f.title.trim() || !f.publishedOn || (!f.id && !f.file)"
              >
                @if (saving()) {
                  <app-icon name="loader" class="spin" [size]="14" />
                }
                {{ f.id ? 'Enregistrer' : 'Publier l’édition' }}
              </button>
            </div>
          </form>
        } @else {
          <p class="small muted">
            Les éditions sont publiques. Le dernier journal des trois campagnes au journal le plus récent est mis en
            avant en haut de la page Events.
          </p>
          @if (editions() === null) {
            <div class="skeleton" style="height: 120px"></div>
          } @else {
            <ul class="order-list">
              @for (e of editions(); track e.id) {
                <li>
                  <img class="thumb jr-thumb" [src]="e.imageUrl" alt="" width="48" height="64" />
                  <span class="order-list__name">
                    <strong>{{ e.title }}</strong><br />
                    <span class="small muted mono">{{ e.publishedOn | date: 'dd/MM/yyyy' : 'UTC' }}</span>
                  </span>
                  <button type="button" class="btn btn--sm" (click)="edit(e)">
                    <app-icon name="pencil" [size]="14" /> Modifier
                  </button>
                  <button type="button" class="btn btn--danger btn--sm" (click)="remove(e)" aria-label="Supprimer l’édition">
                    <app-icon name="trash" [size]="14" />
                  </button>
                </li>
              } @empty {
                <li class="small muted">Aucune édition pour le moment.</li>
              }
            </ul>
          }
          <div class="modal__actions">
            <button type="button" class="btn" (click)="close()">Fermer</button>
          </div>
        }
      </div>
    </div>
  `,
  styleUrls: ['../admin/admin.css', './orga.css'],
  styles: `
    .jr-form {
      display: grid;
      grid-template-columns: 180px minmax(0, 1fr);
      gap: var(--space-4);
    }
    .jr-form__preview {
      aspect-ratio: 3 / 4;
      cursor: pointer;
    }
    .jr-form__preview img {
      object-fit: contain;
    }
    .jr-thumb {
      object-fit: cover;
      flex: none;
    }
    @media (max-width: 600px) {
      .jr-form {
        grid-template-columns: minmax(0, 1fr);
      }
      .jr-form .orga-image {
        max-width: 180px;
      }
    }
  `,
})
export class OrgaJournalComponent implements OnInit {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  readonly campaign = input.required<{ id: string; name: string }>();
  /** Fermeture ; `true` si le journal a changé (la liste des campagnes est à rafraîchir). */
  readonly closed = output<boolean>();

  protected readonly editions = signal<JournalEdition[] | null>(null);
  protected readonly form = signal<EditionForm | null>(null);
  protected readonly saving = signal(false);
  private changed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.revokePreview());
  }

  ngOnInit() {
    void this.load();
  }

  private get base() {
    return `/gestion/orga-event/campaigns/${encodeURIComponent(this.campaign().id)}/journal`;
  }

  private async load() {
    try {
      this.editions.set(await this.api.get<JournalEdition[]>(this.base));
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  protected create() {
    this.setForm({
      id: null,
      title: '',
      description: '',
      publishedOn: today(),
      imageUrl: null,
      file: null,
      previewUrl: null,
    });
  }

  protected edit(e: JournalEdition) {
    this.setForm({
      id: e.id,
      title: e.title,
      description: e.description ?? '',
      publishedOn: e.publishedOn,
      imageUrl: e.imageUrl,
      file: null,
      previewUrl: null,
    });
  }

  protected cancel() {
    this.setForm(null);
  }

  protected patch(p: Partial<EditionForm>) {
    this.form.update((f) => (f ? { ...f, ...p } : f));
  }

  protected pickFile(ev: Event) {
    const el = ev.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    if (file.size > MAX_JOURNAL_BYTES) {
      this.toast.error('Image trop lourde (10 Mo maximum).');
      return;
    }
    this.revokePreview();
    this.patch({ file, previewUrl: URL.createObjectURL(file) });
  }

  protected async save() {
    const f = this.form();
    if (!f) return;
    const body = new FormData();
    body.append('title', f.title);
    body.append('description', f.description);
    body.append('publishedOn', f.publishedOn);
    if (f.file) body.append('files', f.file);
    this.saving.set(true);
    try {
      if (f.id) await this.api.upload(`${this.base}/${encodeURIComponent(f.id)}`, body, 'PATCH');
      else await this.api.upload(this.base, body);
      this.toast.success(f.id ? 'Édition mise à jour.' : 'Édition publiée.');
      this.changed = true;
      this.setForm(null);
      await this.load();
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(e: JournalEdition) {
    if (!confirm(`Supprimer l’édition « ${e.title} » ? Son image est supprimée définitivement.`)) return;
    try {
      await this.api.delete(`${this.base}/${encodeURIComponent(e.id)}`);
      this.toast.success('Édition supprimée.');
      this.changed = true;
      this.editions.update((list) => list?.filter((x) => x.id !== e.id) ?? null);
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  /** Signale à la page si le journal a changé. */
  close() {
    this.closed.emit(this.changed);
  }

  private setForm(f: EditionForm | null) {
    this.revokePreview();
    this.form.set(f);
  }

  private revokePreview() {
    const url = this.form()?.previewUrl;
    if (url) URL.revokeObjectURL(url);
  }
}
