import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, ApiError } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { CYCLE_STARTING_LABEL, currentStepIndex, TrainingCycle, TrainingStep } from '../../core/training';
import { IconComponent } from '../../shared/icon.component';

const API = '/gestion/toccoa';

interface StepForm {
  id: string | null;
  name: string;
  recruitText: string;
  /** Un point par ligne. */
  recruitPoints: string;
  staffText: string;
}

/**
 * Cycle de formation : entraînement en cours (affiché aux Pvt sur « Ma progression ») et liste des
 * entraînements (ajout, suppression, ordre, textes côté Pvt et côté Staff).
 */
@Component({
  selector: 'app-toccoa-cycle-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, IconComponent],
  styleUrls: ['../admin/admin.css', './orga.css', './toccoa.css'],
  template: `
    <div class="row row--between">
      <h1 class="admin-title">Cycle de formation</h1>
      <button type="button" class="btn btn--primary btn--sm" (click)="create()"><app-icon name="plus" [size]="14" /> Ajouter un entraînement</button>
    </div>
    <p class="small muted tc-intro">
      Indique où en est le cycle et gère ses entraînements. Avant le premier entraînement, le cycle est « {{ startingLabel }} ».
      Le texte « côté Pvt » est affiché aux recrues sur « Ma progression » ; la fiche « côté Staff » est consultable dans l’onglet Informations.
      @if (cycle()?.updatedAt; as at) {
        Étape mise à jour le {{ at | date: 'd MMMM y à HH:mm' }}.
      }
    </p>

    @if (cycle(); as c) {
      <ol class="tc-stages">
        <li class="tc-stage" [class.tc-stage--current]="current() === -1">
          <span class="tc-stage__num"><app-icon name="flag" [size]="14" /></span>
          <div class="tc-stage__body">
            <h3>{{ startingLabel }}</h3>
            <p class="small muted">Avant le premier entraînement du cycle.</p>
          </div>
          @if (current() === -1) {
            <span class="badge badge--gold">Étape actuelle</span>
          } @else {
            <button type="button" class="btn btn--ghost btn--sm" [disabled]="busy()" (click)="select(null)">Définir comme étape actuelle</button>
          }
        </li>
        @for (s of c.steps; track s.id; let i = $index, first = $first, last = $last) {
          <li class="tc-stage" [class.tc-stage--current]="i === current()" [class.tc-stage--done]="i < current()">
            <span class="tc-stage__num">
              @if (i < current()) {
                <app-icon name="check" [size]="14" />
              } @else {
                {{ i + 1 }}
              }
            </span>
            <div class="tc-stage__body">
              <h3>{{ s.name }}</h3>
              @if (s.recruitText) {
                <p class="small muted">{{ s.recruitText }}</p>
              } @else {
                <p class="small muted"><em>Pas encore de description côté Pvt.</em></p>
              }
              <div class="tc-stage__actions">
                @if (i === current()) {
                  <span class="badge badge--gold">Étape actuelle</span>
                } @else {
                  <button type="button" class="btn btn--ghost btn--sm" [disabled]="busy()" (click)="select(s)">Définir comme étape actuelle</button>
                }
                <span class="tc-stage__tools">
                  <button type="button" class="btn btn--ghost btn--sm" [disabled]="first || busy()" (click)="move(i, -1)" [attr.aria-label]="'Monter ' + s.name"><app-icon class="flip" name="chevron-down" [size]="14" /></button>
                  <button type="button" class="btn btn--ghost btn--sm" [disabled]="last || busy()" (click)="move(i, 1)" [attr.aria-label]="'Descendre ' + s.name"><app-icon name="chevron-down" [size]="14" /></button>
                  <button type="button" class="btn btn--ghost btn--sm" (click)="edit(s)" [attr.aria-label]="'Modifier ' + s.name"><app-icon name="pencil" [size]="14" /></button>
                  <button type="button" class="btn btn--ghost btn--sm" [disabled]="busy()" (click)="remove(s)" [attr.aria-label]="'Supprimer ' + s.name"><app-icon name="trash" [size]="14" /></button>
                </span>
              </div>
            </div>
          </li>
        }
      </ol>
      @if (!c.steps.length) {
        <div class="empty">
          <app-icon name="list" [size]="32" />
          <p>Aucun entraînement dans le cycle. Ajoute le premier.</p>
        </div>
      }
    } @else {
      <div class="skeleton" style="height: 320px"></div>
    }

    @if (editing(); as f) {
      <div class="modal-backdrop" (click)="editing.set(null)">
        <div class="modal modal--wide" role="dialog" aria-modal="true" aria-labelledby="step-form-title" (click)="$event.stopPropagation()">
          <h2 id="step-form-title">{{ f.id ? 'Modifier l’entraînement' : 'Nouvel entraînement' }}</h2>
          <form class="orga-form" (submit)="$event.preventDefault(); save()">
            <div class="field">
              <label for="step-name">Nom</label>
              <input id="step-name" class="input" required maxlength="80" name="name" placeholder="MS Kit, Bleusaille…" [ngModel]="f.name" (ngModelChange)="patch({ name: $event })" />
            </div>
            <fieldset class="orga-fieldset">
              <legend>Côté Pvt (« Ma progression »)</legend>
              <div class="field">
                <label for="step-recruit">Description</label>
                <textarea id="step-recruit" class="textarea" rows="3" maxlength="1000" name="recruitText" placeholder="Donne envie aux recrues de participer !" [ngModel]="f.recruitText" (ngModelChange)="patch({ recruitText: $event })"></textarea>
              </div>
              <div class="field">
                <label for="step-points">Points abordés</label>
                <textarea id="step-points" class="textarea" rows="4" name="recruitPoints" [ngModel]="f.recruitPoints" (ngModelChange)="patch({ recruitPoints: $event })"></textarea>
                <span class="field__hint">Un point par ligne, affichés en liste aux Pvt.</span>
              </div>
            </fieldset>
            <fieldset class="orga-fieldset">
              <legend>Côté Staff (onglet Informations)</legend>
              <div class="field">
                <label for="step-staff">Fiche de l’entraînement</label>
                <textarea id="step-staff" class="textarea" rows="8" maxlength="4000" name="staffText" placeholder="Déroulé, ateliers, points à préparer, consignes…" [ngModel]="f.staffText" (ngModelChange)="patch({ staffText: $event })"></textarea>
                <span class="field__hint">Les retours à la ligne sont conservés.</span>
              </div>
            </fieldset>
            <div class="modal__actions">
              <button type="button" class="btn btn--ghost" (click)="editing.set(null)">Annuler</button>
              <button type="submit" class="btn btn--primary" [disabled]="busy() || !f.name.trim()">
                @if (busy()) {
                  <app-icon name="loader" class="spin" [size]="14" />
                }
                {{ f.id ? 'Enregistrer' : 'Ajouter' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
})
export class ToccoaCyclePage {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  protected readonly startingLabel = CYCLE_STARTING_LABEL;
  protected readonly cycle = signal<TrainingCycle | null>(null);
  protected readonly editing = signal<StepForm | null>(null);
  protected readonly busy = signal(false);
  protected readonly current = computed(() => {
    const c = this.cycle();
    return c ? currentStepIndex(c) : -1;
  });

  constructor() {
    void this.load();
  }

  protected async load() {
    try {
      this.cycle.set(await this.api.get<TrainingCycle>(`${API}/cycle`));
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.load());
    }
  }

  private async run(action: () => Promise<void>) {
    this.busy.set(true);
    try {
      await action();
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected select(s: TrainingStep | null) {
    return this.run(async () => {
      const res = await this.api.put<{ currentStepId: string | null; updatedAt: string }>(`${API}/cycle`, { currentStepId: s?.id ?? null });
      this.cycle.update((c) => (c ? { ...c, ...res } : c));
      this.toast.success(`Cycle de formation : ${s?.name ?? this.startingLabel}.`);
    });
  }

  protected create() {
    this.editing.set({ id: null, name: '', recruitText: '', recruitPoints: '', staffText: '' });
  }

  protected edit(s: TrainingStep) {
    this.editing.set({
      id: s.id,
      name: s.name,
      recruitText: s.recruitText,
      recruitPoints: s.recruitPoints.join('\n'),
      staffText: s.staffText,
    });
  }

  protected patch(p: Partial<StepForm>) {
    this.editing.update((f) => (f ? { ...f, ...p } : f));
  }

  protected save() {
    const f = this.editing();
    if (!f) return;
    const body = {
      name: f.name,
      recruitText: f.recruitText,
      recruitPoints: f.recruitPoints.split('\n').map((p) => p.trim()).filter(Boolean),
      staffText: f.staffText,
    };
    return this.run(async () => {
      if (f.id) await this.api.patch(`${API}/etapes/${f.id}`, body);
      else await this.api.post(`${API}/etapes`, body);
      this.toast.success(f.id ? 'Entraînement mis à jour.' : 'Entraînement ajouté.');
      this.editing.set(null);
      await this.load();
    });
  }

  protected remove(s: TrainingStep) {
    const current = this.cycle()?.currentStepId === s.id;
    const warning = current ? ` C’est l’étape actuelle : le cycle repassera « ${this.startingLabel} ».` : '';
    if (!confirm(`Supprimer l’entraînement « ${s.name} » ?${warning}`)) return;
    return this.run(async () => {
      await this.api.delete(`${API}/etapes/${s.id}`);
      this.toast.success('Entraînement supprimé.');
      await this.load();
    });
  }

  /** Échange l'entraînement avec son voisin, puis enregistre l'ordre complet. */
  protected move(i: number, delta: -1 | 1) {
    const previous = this.cycle();
    if (!previous) return;
    const steps = [...previous.steps];
    const j = i + delta;
    if (!steps[i] || !steps[j]) return;
    [steps[i], steps[j]] = [steps[j]!, steps[i]!];
    this.cycle.set({ ...previous, steps });
    return this.run(async () => {
      try {
        await this.api.put(`${API}/etapes/order`, { ids: steps.map((s) => s.id) });
      } catch (err) {
        this.cycle.set(previous);
        throw err;
      }
    });
  }
}
