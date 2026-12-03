import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import {
  MILITARY_RECORD_KINDS,
  MILITARY_RECORD_LABELS,
  MilitaryDossier,
  MilitaryRecordEntry,
  MilitaryRecordKind,
  MilitaryRecordMessage,
  MilitaryRecordStatus,
  medalLabel,
} from '../../core/models';
import { SeoService } from '../../core/seo.service';
import { ToastService } from '../../core/toast.service';
import { AvatarComponent } from '../../shared/avatar.component';
import { IconComponent } from '../../shared/icon.component';
import { MpThreadComponent } from './mp-thread.component';

const API = '/gestion/police-militaire';

interface EntryForm {
  id: string | null;
  kind: MilitaryRecordKind;
  status: MilitaryRecordStatus;
  title: string;
  body: string;
  url: string;
  /** Valeur d'un <input type="date"> (AAAA-MM-JJ). */
  date: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Fiche d'analyse d'un soldat : dossier militaire (affaires datées, chacune avec son fil de messages et
 * de captures), médailles, historique des grades, responsabilités, pseudo et rôles Discord (lecture seule).
 */
@Component({
  selector: 'app-mp-dossier-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, RouterLink, AvatarComponent, IconComponent, MpThreadComponent],
  templateUrl: './mp-dossier.page.html',
  styleUrls: ['../admin/admin.css', './orga.css', './mp.css'],
})
export class MpDossierPage {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly seo = inject(SeoService);

  /** Paramètre de route :id (withComponentInputBinding). */
  readonly id = input<string>('');

  protected readonly kinds = MILITARY_RECORD_KINDS;
  protected readonly labels = MILITARY_RECORD_LABELS;
  protected readonly medalLabel = medalLabel;

  protected readonly state = signal<'loading' | 'ready' | 'notfound' | 'error'>('loading');
  protected readonly dossier = signal<MilitaryDossier | null>(null);
  /** Filtre : une nature d'affaire, ou les affaires en cours. */
  protected readonly kindFilter = signal<MilitaryRecordKind | 'open' | null>(null);
  protected readonly editing = signal<EntryForm | null>(null);
  protected readonly saving = signal(false);
  /** Affaires dont le fil est déplié (les affaires en cours le sont à l'ouverture de la fiche). */
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());

  protected readonly meId = computed(() => this.auth.me().user?.id ?? null);
  /** Personne ne tient son propre dossier (règle appliquée aussi par l'API). */
  protected readonly ownRecord = computed(() => this.meId() === this.id());

  protected readonly counts = computed(() => {
    const counts: Record<MilitaryRecordKind | 'open', number> = { open: 0, note: 0, warning: 0, sanction: 0 };
    for (const e of this.dossier()?.entries ?? []) counts[e.status === 'open' ? 'open' : e.kind]++;
    return counts;
  });

  protected readonly entries = computed(() => {
    const k = this.kindFilter();
    const all = this.dossier()?.entries ?? [];
    if (k === 'open') return all.filter((e) => e.status === 'open');
    return k ? all.filter((e) => e.status === 'closed' && e.kind === k) : all;
  });

  constructor() {
    effect(() => {
      const id = this.id();
      if (id) void this.load(id);
    });
  }

  protected async load(id = this.id()) {
    this.state.set('loading');
    try {
      const d = await this.api.get<MilitaryDossier>(`${API}/dossiers/${id}`);
      this.dossier.set(d);
      this.expanded.set(new Set(d.entries.filter((e) => e.status === 'open').map((e) => e.id)));
      this.state.set('ready');
      this.seo.set({ title: `Dossier — ${d.member.displayName}`, noindex: true });
    } catch (err) {
      this.state.set((err as ApiError).status === 404 ? 'notfound' : 'error');
    }
  }

  // --- Entrées du dossier --------------------------------------------------------------------------

  protected create(kind: MilitaryRecordKind = 'note') {
    this.editing.set({ id: null, kind, status: 'open', title: '', body: '', url: '', date: toDateInput(new Date()) });
  }

  /** Modification d'une affaire ; `status: 'closed'` pour la clore (choix de la nature retenue). */
  protected edit(e: MilitaryRecordEntry, status: MilitaryRecordStatus = e.status) {
    this.editing.set({
      id: e.id,
      kind: e.kind,
      status,
      title: e.title,
      body: e.body ?? '',
      url: e.url ?? '',
      date: toDateInput(new Date(e.occurredAt)),
    });
  }

  protected toggle(id: string) {
    this.expanded.update((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected setMessages(entryId: string, messages: MilitaryRecordMessage[]) {
    const d = this.dossier();
    if (d) this.setEntries(d.entries.map((e) => (e.id === entryId ? { ...e, messages } : e)));
  }

  protected screenshots(e: MilitaryRecordEntry) {
    return e.messages.reduce((n, m) => n + m.attachments.length, 0);
  }

  protected patch(p: Partial<EntryForm>) {
    this.editing.update((f) => (f ? { ...f, ...p } : f));
  }

  protected async save() {
    const f = this.editing();
    const d = this.dossier();
    if (!f || !d) return;
    // Date des faits à midi (heure locale) : stable quel que soit le fuseau du lecteur.
    const occurredAt = new Date(`${f.date}T12:00:00`);
    if (Number.isNaN(occurredAt.getTime())) {
      this.toast.error('Date des faits invalide.');
      return;
    }
    const body = { kind: f.kind, status: f.status, title: f.title, body: f.body, url: f.url, occurredAt: occurredAt.toISOString() };
    this.saving.set(true);
    try {
      if (f.id) {
        const updated = await this.api.patch<MilitaryRecordEntry>(`${API}/entries/${f.id}`, body);
        this.setEntries(d.entries.map((e) => (e.id === updated.id ? updated : e)));
      } else {
        const created = await this.api.post<MilitaryRecordEntry>(`${API}/dossiers/${d.member.id}/entries`, body);
        this.setEntries([created, ...d.entries]);
        // Nouvelle affaire en cours : son fil s'ouvre pour y verser messages et captures.
        if (created.status === 'open') this.expanded.update((s) => new Set(s).add(created.id));
      }
      this.toast.success(f.id ? 'Affaire mise à jour.' : f.status === 'open' ? 'Affaire ouverte : alimente son fil ci-dessous.' : 'Entrée ajoutée au dossier.');
      this.editing.set(null);
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(e: MilitaryRecordEntry) {
    if (!confirm(`Supprimer définitivement l’entrée « ${e.title} » du dossier ?`)) return;
    try {
      await this.api.delete(`${API}/entries/${e.id}`);
      this.setEntries((this.dossier()?.entries ?? []).filter((x) => x.id !== e.id));
      this.toast.success('Entrée supprimée.');
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  /** Entrées triées par date des faits, la plus récente d'abord. */
  private setEntries(entries: MilitaryRecordEntry[]) {
    const sorted = [...entries].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt));
    this.dossier.update((d) => (d ? { ...d, entries: sorted } : d));
  }

  // --- Affichage -----------------------------------------------------------------------------------

  /** Couleur d'un rôle Discord (0 : couleur par défaut). */
  protected roleColor(color: number) {
    return color ? `#${color.toString(16).padStart(6, '0')}` : 'var(--text-faint)';
  }

  protected async copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.toast.success('Copié dans le presse-papiers.');
    } catch {
      this.toast.error('Copie impossible.');
    }
  }
}
