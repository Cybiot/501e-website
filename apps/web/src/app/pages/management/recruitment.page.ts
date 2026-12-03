import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import { SeoService } from '../../core/seo.service';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';

const API = '/gestion/recrutement';

/** Personne recrutée, inscrite par un recruteur. */
interface Registration {
  id: string;
  rpName: string;
  playHours: number;
  discordId: string;
  age: number;
  createdAt: string;
  recruitedBy: { id: string; displayName: string } | null;
  /** Compte du site correspondant à l'identifiant Discord. */
  member: { id: string; displayName: string } | null;
}

interface RegistrationForm {
  id: string | null;
  rpName: string;
  playHours: number | null;
  discordId: string;
  age: number | null;
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Gestion du pôle Recrutement : inscription des personnes recrutées (/api/gestion/recrutement). */
@Component({
  selector: 'app-recruitment-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, RouterLink, IconComponent],
  styleUrls: ['../admin/admin.css', './orga.css'],
  template: `
    <div class="container recr">
      <header>
        <p class="stamp">Gestion du pôle</p>
        <p class="recr__title"><app-icon name="users" [size]="22" /> Recrutement</p>
      </header>

      <div class="row row--between">
        <h1 class="admin-title">Recrues inscrites</h1>
        <button type="button" class="btn btn--primary btn--sm" (click)="create()"><app-icon name="plus" [size]="14" /> Inscrire une recrue</button>
      </div>
      <p class="small muted" style="margin-top: 0">
        Inscris chaque personne recrutée avec son nom RP, ses heures de jeu, son identifiant Discord et son âge. Ces informations sont visibles
        du pôle Recrutement et de l’état-major uniquement.
      </p>

      @if (rows() === null) {
        <div class="skeleton" style="height: 240px"></div>
      } @else if (rows()!.length === 0) {
        <div class="empty">
          <app-icon name="users" [size]="32" />
          <p>Aucune recrue inscrite pour l’instant.</p>
        </div>
      } @else {
        <div class="recr__toolbar">
          <div class="input-icon">
            <app-icon name="search" [size]="16" />
            <input class="input" type="search" placeholder="Rechercher (nom RP, Discord, recruteur)…" aria-label="Rechercher une recrue" [ngModel]="filter()" (ngModelChange)="filter.set($event)" />
          </div>
          <span class="small muted">{{ rows()!.length }} recrue{{ rows()!.length > 1 ? 's' : '' }}</span>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th scope="col">Nom RP</th>
                <th scope="col">Discord</th>
                <th scope="col">Heures de jeu</th>
                <th scope="col">Âge</th>
                <th scope="col">Inscription</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (r of visible(); track r.id) {
                <tr>
                  <td>
                    <strong>{{ r.rpName }}</strong>
                    @if (r.member) {
                      <br /><a class="small" [routerLink]="['/membres', r.member.id]"><app-icon name="user" [size]="12" /> Fiche du site</a>
                    }
                  </td>
                  <td class="mono small">{{ r.discordId }}</td>
                  <td>{{ r.playHours }} h</td>
                  <td>{{ r.age }} ans</td>
                  <td class="small">
                    {{ r.createdAt | date: 'd MMM y' }}
                    @if (r.recruitedBy) {
                      <br /><span class="muted">par {{ r.recruitedBy.displayName }}</span>
                    }
                  </td>
                  <td class="table__actions">
                    <button type="button" class="btn btn--ghost btn--sm" (click)="edit(r)" [attr.aria-label]="'Modifier ' + r.rpName"><app-icon name="pencil" [size]="14" /></button>
                    <button type="button" class="btn btn--ghost btn--sm" (click)="remove(r)" [attr.aria-label]="'Supprimer ' + r.rpName"><app-icon name="trash" [size]="14" /></button>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6" class="muted">Aucune recrue ne correspond à « {{ filter() }} ».</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>

    @if (editing(); as f) {
      <div class="modal-backdrop" (click)="editing.set(null)">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="recr-form-title" (click)="$event.stopPropagation()">
          <h2 id="recr-form-title">{{ f.id ? 'Modifier l’inscription' : 'Inscrire une recrue' }}</h2>
          <form class="orga-form" (submit)="$event.preventDefault(); save()">
            <div class="field">
              <label for="recr-name">Nom RP</label>
              <input id="recr-name" class="input" required maxlength="60" name="rpName" placeholder="Pvt. Hoobler" [ngModel]="f.rpName" (ngModelChange)="patch({ rpName: $event })" />
            </div>
            <div class="field">
              <label for="recr-discord">Identifiant Discord</label>
              <input id="recr-discord" class="input mono" required maxlength="40" name="discordId" autocomplete="off" placeholder="123456789012345678 ou nom.utilisateur" [ngModel]="f.discordId" (ngModelChange)="patch({ discordId: $event })" />
              <span class="field__hint">Identifiant numérique (clic droit sur le profil → « Copier l’identifiant ») ou nom d’utilisateur.</span>
            </div>
            <div class="recr__pair">
              <div class="field">
                <label for="recr-hours">Heures de jeu</label>
                <input id="recr-hours" class="input" type="number" required min="0" max="100000" step="1" name="playHours" [ngModel]="f.playHours" (ngModelChange)="patch({ playHours: $event })" />
              </div>
              <div class="field">
                <label for="recr-age">Âge</label>
                <input id="recr-age" class="input" type="number" required min="13" max="99" step="1" name="age" [ngModel]="f.age" (ngModelChange)="patch({ age: $event })" />
              </div>
            </div>
            <div class="modal__actions">
              <button type="button" class="btn btn--ghost" (click)="editing.set(null)">Annuler</button>
              <button type="submit" class="btn btn--primary" [disabled]="saving() || !valid(f)">
                @if (saving()) {
                  <app-icon name="loader" class="spin" [size]="14" />
                }
                {{ f.id ? 'Enregistrer' : 'Inscrire' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
  styles: `
    .recr {
      padding-block: var(--space-6) var(--space-8);
    }
    .recr__title {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: var(--space-3) 0 var(--space-4);
      font-family: var(--font-display);
      font-size: var(--fs-lg);
      font-weight: 600;
    }
    .recr__toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
      margin-bottom: var(--space-4);
    }
    .recr__toolbar .input-icon {
      flex: 1 1 260px;
    }
    .recr__pair {
      display: grid;
      gap: var(--space-3);
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    }
  `,
})
export class RecruitmentPage {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  protected readonly rows = signal<Registration[] | null>(null);
  protected readonly filter = signal('');
  protected readonly editing = signal<RegistrationForm | null>(null);
  protected readonly saving = signal(false);

  protected readonly visible = computed(() => {
    const q = normalize(this.filter().trim());
    return (this.rows() ?? []).filter(
      (r) => !q || normalize(`${r.rpName} ${r.discordId} ${r.recruitedBy?.displayName ?? ''}`).includes(q),
    );
  });

  constructor() {
    inject(SeoService).set({ title: 'Recrutement', path: '/gestion/recrutement', noindex: true });
    void this.load();
  }

  protected async load() {
    try {
      this.rows.set(await this.api.get<Registration[]>(`${API}/recrues`));
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.load());
    }
  }

  protected create() {
    this.editing.set({ id: null, rpName: '', playHours: null, discordId: '', age: null });
  }

  protected edit(r: Registration) {
    this.editing.set({ id: r.id, rpName: r.rpName, playHours: r.playHours, discordId: r.discordId, age: r.age });
  }

  protected patch(p: Partial<RegistrationForm>) {
    this.editing.update((f) => (f ? { ...f, ...p } : f));
  }

  protected valid(f: RegistrationForm) {
    return !!f.rpName.trim() && !!f.discordId.trim() && f.playHours !== null && f.age !== null;
  }

  protected async save() {
    const f = this.editing();
    if (!f || !this.valid(f)) return;
    const body = { rpName: f.rpName, playHours: f.playHours, discordId: f.discordId, age: f.age };
    this.saving.set(true);
    try {
      if (f.id) await this.api.patch(`${API}/recrues/${f.id}`, body);
      else await this.api.post(`${API}/recrues`, body);
      this.toast.success(f.id ? 'Inscription mise à jour.' : 'Recrue inscrite.');
      this.editing.set(null);
      await this.load();
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(r: Registration) {
    if (!confirm(`Supprimer l’inscription de « ${r.rpName} » ?`)) return;
    try {
      await this.api.delete(`${API}/recrues/${r.id}`);
      this.toast.success('Inscription supprimée.');
      this.rows.update((list) => list?.filter((x) => x.id !== r.id) ?? list);
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }
}
