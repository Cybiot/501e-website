import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, ApiError } from '../../core/api.service';
import { PoleDocument } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';

interface DocForm {
  id: string | null;
  category: string;
  title: string;
  description: string;
  url: string;
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/**
 * Documents d'organisation d'un pôle : liens externes rangés par catégorie.
 * Page à part entière (Police militaire, entrées passées par les données de route) ou bloc d'une page (Staff Toccoa).
 */
@Component({
  selector: 'app-pole-documents',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, IconComponent],
  templateUrl: './pole-documents.component.html',
  styleUrls: ['../admin/admin.css', './orga.css', './mp.css'],
})
export class PoleDocumentsComponent {
  /** Base de l'API du pôle (ex. /gestion/police-militaire). */
  readonly base = input.required<string>();
  // Les valeurs par défaut passent par un transform : en page routée, withComponentInputBinding()
  // affecte `undefined` aux inputs absents des données de route (la valeur par défaut serait écrasée).
  /** Collection de documents sous la base (ex. « documents-pvt » pour les documents des Pvt). */
  readonly collection = input('documents', { transform: (v: string | undefined) => v ?? 'documents' });
  readonly heading = input('Documents du pôle', { transform: (v: string | undefined) => v ?? 'Documents du pôle' });
  /** Titre principal de la page (h1) ou bloc d'une page (h2). */
  readonly level = input<'h1' | 'h2', 'h1' | 'h2' | undefined>('h1', { transform: (v) => v ?? 'h1' });
  readonly intro = input('', { transform: (v: string | undefined) => v ?? '' });

  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  protected readonly docs = signal<PoleDocument[] | null>(null);
  protected readonly filter = signal('');
  protected readonly editing = signal<DocForm | null>(null);
  protected readonly saving = signal(false);

  /** Catégories existantes (suggestions du formulaire), dans l'ordre d'affichage. */
  protected readonly categories = computed(() => [...new Set((this.docs() ?? []).map((d) => d.category))]);

  /** Catégorie choisie dans le filtre ('' : toutes). Ignorée si elle n'existe plus (dernier document retiré). */
  protected readonly categoryFilter = signal('');
  protected readonly activeCategory = computed(() => {
    const c = this.categoryFilter();
    return this.categories().includes(c) ? c : '';
  });

  /** Documents regroupés par catégorie, filtrés par la catégorie choisie et la recherche. */
  protected readonly groups = computed(() => {
    const q = normalize(this.filter().trim());
    const category = this.activeCategory();
    const groups = new Map<string, PoleDocument[]>();
    for (const d of this.docs() ?? []) {
      if (category && d.category !== category) continue;
      if (q && !normalize(`${d.category} ${d.title} ${d.description ?? ''}`).includes(q)) continue;
      groups.set(d.category, [...(groups.get(d.category) ?? []), d]);
    }
    return [...groups].map(([category, items]) => ({ category, items }));
  });

  constructor() {
    effect(() => {
      if (this.base()) void this.load();
    });
  }

  protected async load() {
    try {
      this.docs.set(await this.api.get<PoleDocument[]>(`${this.base()}/${this.collection()}`));
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.load());
    }
  }

  protected create(category = '') {
    this.editing.set({ id: null, category, title: '', description: '', url: '' });
  }

  protected edit(d: PoleDocument) {
    this.editing.set({ id: d.id, category: d.category, title: d.title, description: d.description ?? '', url: d.url });
  }

  protected patch(p: Partial<DocForm>) {
    this.editing.update((f) => (f ? { ...f, ...p } : f));
  }

  protected async save() {
    const f = this.editing();
    if (!f) return;
    const body = { category: f.category, title: f.title, description: f.description, url: f.url };
    this.saving.set(true);
    try {
      if (f.id) await this.api.patch(`${this.base()}/${this.collection()}/${f.id}`, body);
      else await this.api.post(`${this.base()}/${this.collection()}`, body);
      this.toast.success(f.id ? 'Document mis à jour.' : 'Document ajouté.');
      this.editing.set(null);
      await this.load();
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(d: PoleDocument) {
    if (!confirm(`Retirer le document « ${d.title} » ?`)) return;
    try {
      await this.api.delete(`${this.base()}/${this.collection()}/${d.id}`);
      this.toast.success('Document retiré.');
      this.docs.update((list) => list?.filter((x) => x.id !== d.id) ?? list);
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  /** Échange le document avec son voisin de la même catégorie, puis enregistre l'ordre complet. */
  protected async move(d: PoleDocument, delta: -1 | 1) {
    const list = [...(this.docs() ?? [])];
    const sameCategory = list.filter((x) => x.category === d.category);
    const neighbour = sameCategory[sameCategory.indexOf(d) + delta];
    if (!neighbour) return;
    const i = list.indexOf(d);
    const j = list.indexOf(neighbour);
    [list[i], list[j]] = [list[j]!, list[i]!];
    const previous = this.docs();
    this.docs.set(list);
    try {
      await this.api.put(`${this.base()}/${this.collection()}/order`, { ids: list.map((x) => x.id) });
    } catch (err) {
      this.docs.set(previous);
      this.toast.error((err as ApiError).message);
    }
  }

  protected host(url: string) {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  }
}
