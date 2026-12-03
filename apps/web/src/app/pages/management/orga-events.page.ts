import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import {
  CampaignSummary,
  EVENT_OUTCOMES,
  EventOutcome,
  EventParticipant,
  EventSummary,
  ManagedEvent,
  outcomeOf,
} from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { AvatarComponent } from '../../shared/avatar.component';
import { IconComponent } from '../../shared/icon.component';
import { ImageFieldComponent } from './image-field.component';
import { choiceOf, fromLocalInput, ImageChoice, toLocalInput } from './orga-forms';

const API = '/gestion/orga-event';

/** Valeur du filtre de campagne pour les events hors campagne. */
const STANDALONE = '__standalone__';

/** Colonnes triables du tableau des events. */
type SortKey = 'date' | 'name' | 'campaign' | 'participants';

const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

const normalize =(s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Lien en cours d'édition ; `key` sert au suivi de la liste. */
interface VideoForm {
  key: number;
  title: string;
  url: string;
}
interface DocumentForm extends VideoForm {
  membersOnly: boolean;
}
let linkKey = 0;

interface EventForm {
  id: string | null;
  name: string;
  /** Valeur d'un <input type="datetime-local"> (heure locale). */
  startsAt: string;
  description: string;
  campaignId: string;
  videos: VideoForm[];
  documents: DocumentForm[];
  outcome: EventOutcome | null;
  participants: EventParticipant[];
  image: ImageChoice | null;
  scoreboard: ImageChoice | null;
}

/** Gestion des events : liste, création, modification (participants, liens, images) et suppression. */
@Component({
  selector: 'app-orga-events-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, RouterLink, AvatarComponent, IconComponent, ImageFieldComponent],
  templateUrl: './orga-events.page.html',
  styleUrls: ['../admin/admin.css', './orga.css'],
})
export class OrgaEventsPage {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  protected readonly events = signal<EventSummary[] | null>(null);
  protected readonly campaigns = signal<CampaignSummary[]>([]);
  protected readonly editing = signal<EventForm | null>(null);
  protected readonly saving = signal(false);
  protected readonly memberResults = signal<EventParticipant[]>([]);
  protected memberQuery = '';
  protected readonly outcomes = EVENT_OUTCOMES;
  protected readonly outcomeOf = outcomeOf;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  // --- Filtres de la liste ----------------------------------------------------------------------

  protected readonly STANDALONE = STANDALONE;
  /** Recherche textuelle sur le nom de l'event et celui de sa campagne (sans accents ni casse). */
  protected readonly query = signal('');
  /** '' : toutes les campagnes ; STANDALONE : hors campagne ; sinon l'id d'une campagne. */
  protected readonly campaignFilter = signal('');

  protected readonly filtered = computed(() => {
    const events = this.events() ?? [];
    const terms = normalize(this.query().trim()).split(/\s+/).filter(Boolean);
    const campaign = this.campaignFilter();
    return events.filter((e) => {
      if (campaign === STANDALONE ? e.campaign : campaign && e.campaign?.id !== campaign)
        return false;
      if (!terms.length) return true;
      const haystack = normalize(`${e.name} ${e.campaign?.name ?? ''}`);
      return terms.every((t) => haystack.includes(t));
    });
  });

  // --- Tri de la liste ----------------------------------------------------------------------------

  protected readonly sortColumns: readonly { key: SortKey; label: string }[] = [
    { key: 'date', label: 'Date' },
    { key: 'name', label: 'Event' },
    { key: 'campaign', label: 'Campagne' },
    { key: 'participants', label: 'Participants' },
  ];

  /** Colonne triée et sens ; par défaut, les events les plus récents d'abord. */
  protected readonly sort = signal<{ key: SortKey; dir: 1 | -1 }>({ key: 'date', dir: -1 });

  protected readonly sorted = computed(() => {
    const { key, dir } = this.sort();
    const byDate = (a: EventSummary, b: EventSummary) => a.startsAt.localeCompare(b.startsAt);
    const compare: Record<SortKey, (a: EventSummary, b: EventSummary) => number> = {
      date: byDate,
      name: (a, b) => collator.compare(a.name, b.name),
      // Standalone en dernier dans l'ordre croissant ; dans une campagne, l'ordre de la campagne.
      campaign: (a, b) =>
        (a.campaign ? 0 : 1) - (b.campaign ? 0 : 1) ||
        collator.compare(a.campaign?.name ?? '', b.campaign?.name ?? '') ||
        (a.campaign?.position ?? 0) - (b.campaign?.position ?? 0),
      participants: (a, b) => a.participantsCount - b.participantsCount,
    };
    return [...this.filtered()].sort((a, b) => dir * (compare[key](a, b) || byDate(a, b)));
  });

  /** Clic sur un en-tête : inverse le sens si la colonne est déjà triée, sinon trie dessus. */
  protected sortBy(key: SortKey) {
    const current = this.sort();
    this.sort.set(
      current.key === key
        ? { key, dir: current.dir === 1 ? -1 : 1 }
        : // Dates et nombres : du plus grand au plus petit d'abord ; textes : de A à Z.
          { key, dir: key === 'date' || key === 'participants' ? -1 : 1 },
    );
  }

  protected ariaSort(key: SortKey) {
    const { key: k, dir } = this.sort();
    return k !== key ? 'none' : dir === 1 ? 'ascending' : 'descending';
  }

  protected readonly hasFilters = computed(() => !!this.query().trim() || !!this.campaignFilter());

  protected resetFilters() {
    this.query.set('');
    this.campaignFilter.set('');
  }

  constructor() {
    void this.load();
  }

  protected async load() {
    try {
      const [events, campaigns] = await Promise.all([
        this.api.get<EventSummary[]>(`${API}/events`),
        this.api.get<CampaignSummary[]>(`${API}/campaigns`),
      ]);
      this.events.set(events);
      this.campaigns.set(campaigns);
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.load());
    }
  }

  protected create() {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    d.setHours(21, 0, 0, 0);
    this.memberQuery = '';
    this.memberResults.set([]);
    this.editing.set({
      id: null,
      name: '',
      startsAt: toLocalInput(d.toISOString()),
      description: '',
      campaignId: '',
      videos: [],
      documents: [],
      outcome: null,
      participants: [],
      image: null,
      scoreboard: null,
    });
  }

  protected async edit(summary: EventSummary) {
    try {
      const e = await this.api.get<ManagedEvent>(`${API}/events/${summary.id}`);
      this.memberQuery = '';
      this.memberResults.set([]);
      this.editing.set({
        id: e.id,
        name: e.name,
        startsAt: toLocalInput(e.startsAt),
        description: e.description ?? '',
        campaignId: e.campaign?.id ?? '',
        videos: e.videos.map((v) => ({ key: ++linkKey, title: v.title ?? '', url: v.url })),
        documents: e.documents.map((d) => ({
          key: ++linkKey,
          title: d.title,
          url: d.url,
          membersOnly: d.membersOnly,
        })),
        outcome: e.outcome,
        participants: e.participants,
        image: choiceOf(e.imageId, e.imageUrl),
        scoreboard: choiceOf(e.scoreboardId, e.scoreboardUrl),
      });
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  protected patch(p: Partial<EventForm>) {
    this.editing.update((f) => (f ? { ...f, ...p } : f));
  }

  // --- Vidéos et documents ---------------------------------------------------------------------

  protected addVideo() {
    this.editing.update((f) =>
      f ? { ...f, videos: [...f.videos, { key: ++linkKey, title: '', url: '' }] } : f,
    );
  }

  protected patchVideo(key: number, p: Partial<VideoForm>) {
    this.editing.update((f) =>
      f ? { ...f, videos: f.videos.map((v) => (v.key === key ? { ...v, ...p } : v)) } : f,
    );
  }

  protected removeVideo(key: number) {
    this.editing.update((f) => (f ? { ...f, videos: f.videos.filter((v) => v.key !== key) } : f));
  }

  protected addDocument() {
    this.editing.update((f) =>
      f
        ? {
            ...f,
            documents: [...f.documents, { key: ++linkKey, title: '', url: '', membersOnly: true }],
          }
        : f,
    );
  }

  protected patchDocument(key: number, p: Partial<DocumentForm>) {
    this.editing.update((f) =>
      f ? { ...f, documents: f.documents.map((d) => (d.key === key ? { ...d, ...p } : d)) } : f,
    );
  }

  protected removeDocument(key: number) {
    this.editing.update((f) =>
      f ? { ...f, documents: f.documents.filter((d) => d.key !== key) } : f,
    );
  }

  // --- Participants -----------------------------------------------------------------------------

  protected onMemberInput(q: string) {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(async () => {
      try {
        this.memberResults.set(
          await this.api.get<EventParticipant[]>(`${API}/members/search`, { q }),
        );
      } catch {
        this.memberResults.set([]);
      }
    }, 200);
  }

  protected addParticipant(m: EventParticipant) {
    this.editing.update((f) =>
      f && !f.participants.some((p) => p.id === m.id)
        ? {
            ...f,
            participants: [...f.participants, m].sort((a, b) =>
              a.displayName.localeCompare(b.displayName, 'fr'),
            ),
          }
        : f,
    );
    this.memberQuery = '';
    this.memberResults.set([]);
  }

  protected removeParticipant(id: string) {
    this.editing.update((f) =>
      f ? { ...f, participants: f.participants.filter((p) => p.id !== id) } : f,
    );
  }

  protected isParticipant(id: string) {
    return this.editing()?.participants.some((p) => p.id === id) ?? false;
  }

  // --- Enregistrement ---------------------------------------------------------------------------

  protected async save() {
    const f = this.editing();
    if (!f) return;
    const startsAt = fromLocalInput(f.startsAt);
    if (!startsAt) {
      this.toast.error('Indique la date et l’heure de l’event.');
      return;
    }
    if (f.videos.some((v) => !v.url.trim())) {
      this.toast.error('Chaque vidéo a besoin d’un lien.');
      return;
    }
    if (f.documents.some((d) => !d.title.trim() || !d.url.trim())) {
      this.toast.error('Chaque document a besoin d’un titre et d’un lien.');
      return;
    }
    const body = {
      name: f.name,
      startsAt,
      description: f.description,
      campaignId: f.campaignId || null,
      videos: f.videos.map(({ title, url }) => ({ title, url })),
      documents: f.documents.map(({ title, url, membersOnly }) => ({ title, url, membersOnly })),
      outcome: f.outcome,
      participantIds: f.participants.map((p) => p.id),
      imageId: f.image?.id ?? null,
      scoreboardId: f.scoreboard?.id ?? null,
    };

    this.saving.set(true);
    try {
      if (f.id) await this.api.patch(`${API}/events/${f.id}`, body);
      else await this.api.post(`${API}/events`, body);
      this.toast.success(f.id ? 'Event mis à jour.' : 'Event créé.');
      this.editing.set(null);
      await this.load();
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(e: EventSummary) {
    if (!confirm(`Supprimer définitivement l’event « ${e.name} » ?`)) return;
    try {
      await this.api.delete(`${API}/events/${e.id}`);
      this.toast.success('Event supprimé.');
      await this.load();
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }
}
