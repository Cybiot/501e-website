import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { APTITUDE_STATUS_LABELS, Aptitude, AptitudeStatus, Recruit } from '../../core/training';
import { AvatarComponent } from '../../shared/avatar.component';
import { IconComponent } from '../../shared/icon.component';

const API = '/gestion/toccoa';

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Évaluation des Pvt : chaque aptitude est « Acquise » ou « En cours d'acquisition » (clic pour basculer). */
@Component({
  selector: 'app-toccoa-recruits-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, IconComponent, AvatarComponent],
  styleUrls: ['../admin/admin.css', './toccoa.css'],
  template: `
    <h1 class="admin-title">Évaluation des Pvt</h1>
    <p class="small muted tc-intro">
      Clique sur l’état d’une aptitude pour la passer de « En cours d’acquisition » à « Acquise » (et inversement). Chaque Pvt
      voit ses aptitudes sur sa page « Ma progression ».
    </p>

    @if (recruits() === null || aptitudes() === null) {
      <div class="stack">
        @for (i of [1, 2]; track i) {
          <div class="skeleton" style="height: 160px"></div>
        }
      </div>
    } @else if (aptitudes()!.length === 0) {
      <div class="empty">
        <app-icon name="list" [size]="32" />
        <p>Aucune aptitude à évaluer. <a routerLink="/gestion/toccoa/aptitudes">Ajoute des aptitudes</a> pour commencer.</p>
      </div>
    } @else if (recruits()!.length === 0) {
      <div class="empty">
        <app-icon name="users" [size]="32" />
        <p>Aucun Pvt pour l’instant.</p>
      </div>
    } @else {
      <div class="tc-toolbar">
        <div class="input-icon">
          <app-icon name="search" [size]="16" />
          <input class="input" type="search" placeholder="Rechercher un Pvt…" aria-label="Rechercher un Pvt" [ngModel]="filter()" (ngModelChange)="filter.set($event)" />
        </div>
        <span class="small muted">{{ recruits()!.length }} Pvt</span>
      </div>
      <div class="tc-recruits">
        @for (r of visible(); track r.id) {
          <section class="tc-recruit" [attr.aria-label]="r.displayName">
            <div class="tc-recruit__head">
              <app-avatar [src]="r.avatarUrl" [name]="r.displayName" [size]="36" [alt]="false" />
              <a class="tc-recruit__name" [routerLink]="['/membres', r.id]">{{ r.rank?.abbreviation }} {{ r.displayName }}</a>
              <span class="tc-progress" [attr.aria-label]="acquiredCount(r) + ' aptitudes acquises sur ' + aptitudes()!.length">
                <span class="tc-progress__bar"><span [style.width.%]="(acquiredCount(r) / aptitudes()!.length) * 100"></span></span>
                {{ acquiredCount(r) }}/{{ aptitudes()!.length }}
              </span>
            </div>
            <ul class="tc-aptitudes">
              @for (a of aptitudes(); track a.id) {
                @let status = statusOf(r, a);
                <li class="tc-aptitude" [class.tc-aptitude--acquired]="status === 'acquired'">
                  <span>{{ a.name }}</span>
                  <button
                    type="button"
                    class="tc-status"
                    [class.tc-status--acquired]="status === 'acquired'"
                    [disabled]="saving().has(r.id + a.id)"
                    [attr.aria-label]="a.name + ' : ' + labels[status] + '. Changer l’état'"
                    (click)="toggle(r, a)"
                  >
                    <app-icon [name]="status === 'acquired' ? 'check-circle' : 'clock'" [size]="12" /> {{ labels[status] }}
                  </button>
                </li>
              }
            </ul>
          </section>
        } @empty {
          <p class="muted">Aucun Pvt ne correspond à « {{ filter() }} ».</p>
        }
      </div>
    }
  `,
})
export class ToccoaRecruitsPage {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  protected readonly labels = APTITUDE_STATUS_LABELS;
  protected readonly recruits = signal<Recruit[] | null>(null);
  protected readonly aptitudes = signal<Aptitude[] | null>(null);
  protected readonly filter = signal('');
  /** Évaluations en cours d'enregistrement (Pvt + aptitude). */
  protected readonly saving = signal(new Set<string>());

  protected readonly visible = computed(() => {
    const q = normalize(this.filter().trim());
    return (this.recruits() ?? []).filter((r) => !q || normalize(r.displayName).includes(q));
  });

  constructor() {
    void this.load();
  }

  protected async load() {
    try {
      const [recruits, aptitudes] = await Promise.all([
        this.api.get<Recruit[]>(`${API}/recrues`),
        this.api.get<Aptitude[]>(`${API}/aptitudes`),
      ]);
      this.recruits.set(recruits);
      this.aptitudes.set(aptitudes);
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.load());
    }
  }

  protected statusOf(r: Recruit, a: Aptitude): AptitudeStatus {
    return r.aptitudes[a.id] ?? 'in_progress';
  }

  protected acquiredCount(r: Recruit) {
    return (this.aptitudes() ?? []).filter((a) => r.aptitudes[a.id] === 'acquired').length;
  }

  private setStatus(recruitId: string, aptitudeId: string, status: AptitudeStatus) {
    this.recruits.update((list) =>
      list?.map((x) => (x.id === recruitId ? { ...x, aptitudes: { ...x.aptitudes, [aptitudeId]: status } } : x)) ?? list,
    );
  }

  private setSaving(key: string, on: boolean) {
    this.saving.update((s) => {
      const next = new Set(s);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  protected async toggle(r: Recruit, a: Aptitude) {
    const previous = this.statusOf(r, a);
    const status: AptitudeStatus = previous === 'acquired' ? 'in_progress' : 'acquired';
    const key = r.id + a.id;
    this.setStatus(r.id, a.id, status);
    this.setSaving(key, true);
    try {
      await this.api.put(`${API}/recrues/${r.id}/aptitudes/${a.id}`, { status });
    } catch (err) {
      this.setStatus(r.id, a.id, previous);
      this.toast.error((err as ApiError).message);
    } finally {
      this.setSaving(key, false);
    }
  }
}
