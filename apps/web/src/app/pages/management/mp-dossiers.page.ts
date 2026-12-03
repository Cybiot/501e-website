import { DatePipe, LowerCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import {
  MILITARY_RECORD_KINDS,
  MILITARY_RECORD_LABELS,
  MilitaryDossierSummary,
  MilitaryRecordKind,
  UnregisteredDiscordMember,
} from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { AvatarComponent } from '../../shared/avatar.component';
import { IconComponent } from '../../shared/icon.component';

const API = '/gestion/police-militaire';

type StatusFilter = 'active' | 'former' | 'all';
type KindFilter = MilitaryRecordKind | 'any' | 'open' | '';
type SortKey = 'name' | 'recent' | 'total' | 'rank';

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Rangement des dossiers militaires : tous les soldats, recherche par pseudo, filtres et tri. */
@Component({
  selector: 'app-mp-dossiers-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, LowerCasePipe, FormsModule, RouterLink, AvatarComponent, IconComponent],
  templateUrl: './mp-dossiers.page.html',
  styleUrls: ['../admin/admin.css', './mp.css'],
})
export class MpDossiersPage {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly kinds = MILITARY_RECORD_KINDS;
  protected readonly labels = MILITARY_RECORD_LABELS;

  protected readonly dossiers = signal<MilitaryDossierSummary[] | null>(null);

  // Filtres conservés dans l'URL : le retour depuis une fiche les retrouve.
  private readonly params = this.route.snapshot.queryParamMap;
  protected readonly q = signal(this.params.get('q') ?? '');
  protected readonly status = signal<StatusFilter>((this.params.get('statut') as StatusFilter) || 'active');
  protected readonly kind = signal<KindFilter>((this.params.get('type') as KindFilter) || '');
  protected readonly sort = signal<SortKey>((this.params.get('tri') as SortKey) || 'name');

  protected readonly stats = computed(() => {
    const list = (this.dossiers() ?? []).filter((d) => d.active);
    const counts = Object.fromEntries(this.kinds.map((k) => [k, list.reduce((n, d) => n + d.counts[k], 0)])) as Record<MilitaryRecordKind, number>;
    return {
      soldiers: list.length,
      withEntries: list.filter((d) => d.total > 0).length,
      open: list.reduce((n, d) => n + d.open, 0),
      counts,
    };
  });

  protected readonly results = computed(() => {
    const q = normalize(this.q().trim());
    const status = this.status();
    const kind = this.kind();
    const list = (this.dossiers() ?? []).filter(
      (d) =>
        (status === 'all' || d.active === (status === 'active')) &&
        (!kind || (kind === 'any' ? d.total > 0 : kind === 'open' ? d.open > 0 : d.counts[kind] > 0)) &&
        (!q || normalize(`${d.displayName} ${d.rank?.name ?? ''} ${d.company?.name ?? ''}`).includes(q)),
    );
    const byName = (a: MilitaryDossierSummary, b: MilitaryDossierSummary) => a.displayName.localeCompare(b.displayName, 'fr');
    const sorters: Record<SortKey, (a: MilitaryDossierSummary, b: MilitaryDossierSummary) => number> = {
      name: byName,
      recent: (a, b) => (b.lastEntryAt ?? '').localeCompare(a.lastEntryAt ?? '') || byName(a, b),
      total: (a, b) => b.counts.sanction - a.counts.sanction || b.counts.warning - a.counts.warning || b.total - a.total || byName(a, b),
      rank: (a, b) => (b.rank?.order ?? -1) - (a.rank?.order ?? -1) || byName(a, b),
    };
    return list.sort(sorters[this.sort()]);
  });

  // Membres Discord jamais connectés (aucune fiche) : ouverture d'un dossier à la demande.
  protected discordQuery = '';
  protected readonly discordResults = signal<UnregisteredDiscordMember[]>([]);
  protected readonly discordSearched = signal(false);
  protected readonly opening = signal(false);
  private discordTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    void this.load();
  }

  protected onDiscordInput(q: string) {
    this.discordSearched.set(false);
    clearTimeout(this.discordTimer);
    if (q.trim().length < 2) {
      this.discordResults.set([]);
      return;
    }
    this.discordTimer = setTimeout(async () => {
      try {
        this.discordResults.set(await this.api.get<UnregisteredDiscordMember[]>(`${API}/discord-members/search`, { q }));
      } catch {
        this.discordResults.set([]);
      }
      this.discordSearched.set(true);
    }, 300);
  }

  protected async openUnregistered(m: UnregisteredDiscordMember) {
    if (this.opening()) return;
    if (!confirm(`Ouvrir un dossier pour ${m.displayName} ? Une fiche minimale (pseudo et rôles Discord) sera créée sur le site.`)) return;
    this.opening.set(true);
    try {
      const { id } = await this.api.post<{ id: string }>(`${API}/discord-members/${encodeURIComponent(m.discordId)}`, {});
      void this.router.navigate([id], { relativeTo: this.route });
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.opening.set(false);
    }
  }

  protected async load() {
    try {
      this.dossiers.set(await this.api.get<MilitaryDossierSummary[]>(`${API}/dossiers`));
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.load());
    }
  }

  protected setFilter(key: 'q' | 'statut' | 'type' | 'tri', value: string) {
    if (key === 'q') this.q.set(value);
    if (key === 'statut') this.status.set(value as StatusFilter);
    if (key === 'type') this.kind.set(value as KindFilter);
    if (key === 'tri') this.sort.set(value as SortKey);
    const defaults: Record<string, string> = { q: '', statut: 'active', type: '', tri: 'name' };
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [key]: value === defaults[key] ? null : value },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Premier résultat : Entrée dans la recherche ouvre directement le dossier. */
  protected openFirst() {
    const first = this.results()[0];
    if (first) void this.router.navigate([first.id], { relativeTo: this.route });
  }
}
