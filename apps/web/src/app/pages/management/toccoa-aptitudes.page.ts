import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, ApiError } from '../../core/api.service';
import { ToastService } from '../../core/toast.service';
import { Aptitude } from '../../core/training';
import { IconComponent } from '../../shared/icon.component';

const API = '/gestion/toccoa';

/** Aptitudes évaluées chez les Pvt : ordre d'affichage, ajout, renommage et suppression. */
@Component({
  selector: 'app-toccoa-aptitudes-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, IconComponent],
  styleUrls: ['../admin/admin.css', './toccoa.css'],
  template: `
    <h1 class="admin-title">Aptitudes</h1>
    <p class="small muted tc-intro">
      Les aptitudes sont affichées dans cet ordre au Staff et aux Pvt. Supprimer une aptitude efface aussi son évaluation chez tous les Pvt.
    </p>

    @if (aptitudes() === null) {
      <div class="skeleton" style="height: 320px"></div>
    } @else {
      @if (aptitudes()!.length) {
        <ol class="tc-list">
          @for (a of aptitudes(); track a.id; let i = $index, first = $first, last = $last) {
            <li>
              <span class="tc-list__pos">{{ i + 1 }}</span>
              <span class="tc-list__name">
                @if (renaming()?.id === a.id) {
                  <form class="row" (submit)="$event.preventDefault(); saveRename()">
                    <input class="input" name="rename" maxlength="80" required aria-label="Nouveau nom" [ngModel]="renaming()!.name" (ngModelChange)="renaming.set({ id: a.id, name: $event })" />
                    <button type="submit" class="btn btn--primary btn--sm" [disabled]="busy() || !renaming()!.name.trim()">Enregistrer</button>
                    <button type="button" class="btn btn--ghost btn--sm" (click)="renaming.set(null)">Annuler</button>
                  </form>
                } @else {
                  {{ a.name }}
                }
              </span>
              @if (renaming()?.id !== a.id) {
                <button type="button" class="btn btn--ghost btn--sm" [disabled]="first || busy()" (click)="move(i, -1)" [attr.aria-label]="'Monter ' + a.name"><app-icon class="flip" name="chevron-down" [size]="14" /></button>
                <button type="button" class="btn btn--ghost btn--sm" [disabled]="last || busy()" (click)="move(i, 1)" [attr.aria-label]="'Descendre ' + a.name"><app-icon name="chevron-down" [size]="14" /></button>
                <button type="button" class="btn btn--ghost btn--sm" (click)="renaming.set({ id: a.id, name: a.name })" [attr.aria-label]="'Renommer ' + a.name"><app-icon name="pencil" [size]="14" /></button>
                <button type="button" class="btn btn--ghost btn--sm" [disabled]="busy()" (click)="remove(a)" [attr.aria-label]="'Supprimer ' + a.name"><app-icon name="trash" [size]="14" /></button>
              }
            </li>
          }
        </ol>
      } @else {
        <div class="empty">
          <app-icon name="list" [size]="32" />
          <p>Aucune aptitude. Ajoute la première ci-dessous.</p>
        </div>
      }

      <form class="tc-add" (submit)="$event.preventDefault(); add()">
        <input class="input" name="name" maxlength="80" placeholder="Aptitude à…" aria-label="Nom de la nouvelle aptitude" [ngModel]="newName()" (ngModelChange)="newName.set($event)" />
        <button type="submit" class="btn btn--primary btn--sm" [disabled]="busy() || !newName().trim()"><app-icon name="plus" [size]="14" /> Ajouter une aptitude</button>
      </form>
    }
  `,
})
export class ToccoaAptitudesPage {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  protected readonly aptitudes = signal<Aptitude[] | null>(null);
  protected readonly newName = signal('');
  protected readonly renaming = signal<{ id: string; name: string } | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    void this.load();
  }

  protected async load() {
    try {
      this.aptitudes.set(await this.api.get<Aptitude[]>(`${API}/aptitudes`));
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

  protected add() {
    const name = this.newName().trim();
    if (!name) return;
    return this.run(async () => {
      const created = await this.api.post<Aptitude>(`${API}/aptitudes`, { name });
      this.aptitudes.update((list) => [...(list ?? []), created]);
      this.newName.set('');
      this.toast.success('Aptitude ajoutée.');
    });
  }

  protected saveRename() {
    const r = this.renaming();
    if (!r?.name.trim()) return;
    return this.run(async () => {
      const updated = await this.api.patch<Aptitude>(`${API}/aptitudes/${r.id}`, { name: r.name.trim() });
      this.aptitudes.update((list) => list?.map((a) => (a.id === updated.id ? updated : a)) ?? list);
      this.renaming.set(null);
      this.toast.success('Aptitude renommée.');
    });
  }

  protected remove(a: Aptitude) {
    if (!confirm(`Supprimer l’aptitude « ${a.name} » ? Son évaluation sera effacée chez tous les Pvt.`)) return;
    return this.run(async () => {
      await this.api.delete(`${API}/aptitudes/${a.id}`);
      this.aptitudes.update((list) => list?.filter((x) => x.id !== a.id) ?? list);
      this.toast.success('Aptitude supprimée.');
    });
  }

  /** Échange l'aptitude avec sa voisine, puis enregistre l'ordre complet. */
  protected move(i: number, delta: -1 | 1) {
    const previous = this.aptitudes();
    const list = [...(previous ?? [])];
    const j = i + delta;
    if (!list[i] || !list[j]) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    this.aptitudes.set(list);
    return this.run(async () => {
      try {
        await this.api.put(`${API}/aptitudes/order`, { ids: list.map((a) => a.id) });
      } catch (err) {
        this.aptitudes.set(previous);
        throw err;
      }
    });
  }
}
