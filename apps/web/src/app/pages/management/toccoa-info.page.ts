import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { CYCLE_STARTING_LABEL, currentStepIndex, TrainingCycle } from '../../core/training';
import { IconComponent } from '../../shared/icon.component';
import { PoleDocumentsComponent } from './pole-documents.component';

const API = '/gestion/toccoa';

/** Informations du Staff Toccoa : documents du pôle et fiches des entraînements du cycle de formation. */
@Component({
  selector: 'app-toccoa-info-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, PoleDocumentsComponent],
  styleUrls: ['../admin/admin.css', './toccoa.css'],
  template: `
    <h1 class="admin-title">Informations</h1>
    <p class="small muted tc-intro">Documents du pôle et fiches des entraînements, visibles du Staff Toccoa et de l’état-major.</p>

    <section class="tc-section" aria-label="Documents du pôle">
      <app-pole-documents
        [base]="api"
        level="h2"
        heading="Documents"
        intro="Trames d’entraînement, règlement du camp, supports de cours… Tous les liens utiles au Staff Toccoa."
      />
    </section>

    <section class="tc-section" aria-labelledby="tc-cycle-title">
      <div class="row row--between">
        <h2 id="tc-cycle-title" class="admin-title">Le cycle de formation</h2>
        <a class="btn btn--ghost btn--sm" routerLink="/gestion/toccoa/cycle"><app-icon name="pencil" [size]="14" /> Modifier le cycle</a>
      </div>
      <p class="small muted tc-intro">
        Nous fonctionnons par cycles de formation entrecoupés d’une à deux semaines, avec une pause pendant les vacances d’été et à Noël.
        @if (cycle(); as c) {
          Étape actuelle : <strong>{{ current() === -1 ? startingLabel : c.steps[current()]?.name }}</strong>.
        }
      </p>

      @if (cycle(); as c) {
        <ol class="tc-stages">
          @for (s of c.steps; track s.id; let i = $index) {
            <li class="tc-stage" [class.tc-stage--current]="i === current()">
              <span class="tc-stage__num">{{ i + 1 }}</span>
              <div class="tc-stage__body">
                <h3>
                  {{ s.name }}
                  @if (i === current()) {
                    <span class="badge badge--gold">Étape actuelle</span>
                  }
                </h3>
                @if (s.staffText) {
                  <p class="tc-staff-text">{{ s.staffText }}</p>
                } @else {
                  <p class="small muted"><em>Pas encore de fiche pour le Staff.</em></p>
                }
              </div>
            </li>
          } @empty {
            <p class="muted">Aucun entraînement dans le cycle.</p>
          }
        </ol>
      } @else {
        <div class="skeleton" style="height: 320px"></div>
      }
    </section>
  `,
})
export class ToccoaInfoPage {
  private readonly http = inject(Api);
  private readonly toast = inject(ToastService);

  protected readonly api = API;
  protected readonly startingLabel = CYCLE_STARTING_LABEL;
  protected readonly cycle = signal<TrainingCycle | null>(null);
  protected readonly current = computed(() => {
    const c = this.cycle();
    return c ? currentStepIndex(c) : -1;
  });

  constructor() {
    void this.load();
  }

  protected async load() {
    try {
      this.cycle.set(await this.http.get<TrainingCycle>(`${API}/cycle`));
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.load());
    }
  }
}
