import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import {
  CAMPAIGN_STATUS_LABELS,
  CampaignDocumentKind,
  CampaignStatus,
  CampaignSummary,
  EventSummary,
  ManagedCampaign,
} from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';
import { ImageFieldComponent } from './image-field.component';
import { OrgaJournalComponent } from './orga-journal.component';
import { choiceOf, ImageChoice } from './orga-forms';

const API = '/gestion/orga-event';

interface DocForm {
  /** Clé locale pour le suivi de la liste. */
  key: number;
  kind: CampaignDocumentKind;
  title: string;
  url: string;
  membersOnly: boolean;
}

interface CampaignForm {
  id: string | null;
  name: string;
  description: string;
  status: CampaignStatus;
  image: ImageChoice | null;
  map: ImageChoice | null;
  confidentialMap: ImageChoice | null;
  documents: DocForm[];
  /** Events de la campagne, dans l'ordre chronologique (modification seulement, lecture seule). */
  events: EventSummary[];
}

let docKey = 0;

/** Gestion des campagnes : infos, visuels et documents (liens) ; les events y sont ordonnés par date. */
@Component({
  selector: 'app-orga-campaigns-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, RouterLink, IconComponent, ImageFieldComponent, OrgaJournalComponent],
  templateUrl: './orga-campaigns.page.html',
  styleUrls: ['../admin/admin.css', './orga.css'],
})
export class OrgaCampaignsPage {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  protected readonly campaigns = signal<CampaignSummary[] | null>(null);
  protected readonly editing = signal<CampaignForm | null>(null);
  protected readonly saving = signal(false);
  /** Campagne dont le journal est ouvert. */
  protected readonly journalOf = signal<CampaignSummary | null>(null);
  protected readonly kindLabels: Record<CampaignDocumentKind, string> = {
    report: 'Compte rendu',
    strategy: 'Stratégie',
  };
  protected readonly statusLabels = CAMPAIGN_STATUS_LABELS;
  protected readonly statuses: CampaignStatus[] = ['ongoing', 'finished'];

  constructor() {
    void this.load();
  }

  protected async load() {
    try {
      this.campaigns.set(await this.api.get<CampaignSummary[]>(`${API}/campaigns`));
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.load());
    }
  }

  protected create() {
    this.editing.set({
      id: null,
      name: '',
      description: '',
      status: 'ongoing',
      image: null,
      map: null,
      confidentialMap: null,
      documents: [],
      events: [],
    });
  }

  protected async edit(summary: CampaignSummary) {
    try {
      const c = await this.api.get<ManagedCampaign>(`${API}/campaigns/${summary.id}`);
      this.editing.set({
        id: c.id,
        name: c.name,
        description: c.description ?? '',
        status: c.status,
        image: choiceOf(c.imageId, c.imageUrl),
        map: choiceOf(c.mapId, c.mapUrl),
        confidentialMap: choiceOf(c.confidentialMapId, c.confidentialMapUrl),
        documents: c.documents.map((d) => ({
          key: ++docKey,
          kind: d.kind,
          title: d.title,
          url: d.url,
          membersOnly: d.membersOnly,
        })),
        events: c.events,
      });
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  protected patch(p: Partial<CampaignForm>) {
    this.editing.update((f) => (f ? { ...f, ...p } : f));
  }

  /** Fermeture du journal : la liste est rechargée si des éditions ont changé (compteur). */
  protected async closeJournal(changed: boolean) {
    this.journalOf.set(null);
    if (changed) await this.load();
  }

  // --- Documents ----------------------------------------------------------------------------------

  protected addDocument(kind: CampaignDocumentKind) {
    this.editing.update((f) =>
      f
        ? {
            ...f,
            documents: [
              ...f.documents,
              { key: ++docKey, kind, title: '', url: '', membersOnly: true },
            ],
          }
        : f,
    );
  }

  protected patchDocument(key: number, p: Partial<DocForm>) {
    this.editing.update((f) =>
      f ? { ...f, documents: f.documents.map((d) => (d.key === key ? { ...d, ...p } : d)) } : f,
    );
  }

  protected removeDocument(key: number) {
    this.editing.update((f) =>
      f ? { ...f, documents: f.documents.filter((d) => d.key !== key) } : f,
    );
  }

  // --- Enregistrement -----------------------------------------------------------------------------

  protected async save() {
    const f = this.editing();
    if (!f) return;
    const incomplete = f.documents.find((d) => !d.title.trim() || !d.url.trim());
    if (incomplete) {
      this.toast.error('Chaque document a besoin d’un titre et d’un lien.');
      return;
    }
    const body = {
      name: f.name,
      description: f.description,
      status: f.status,
      documents: f.documents.map(({ kind, title, url, membersOnly }) => ({
        kind,
        title,
        url,
        membersOnly,
      })),
      imageId: f.image?.id ?? null,
      mapId: f.map?.id ?? null,
      confidentialMapId: f.confidentialMap?.id ?? null,
    };

    this.saving.set(true);
    try {
      if (f.id) await this.api.patch(`${API}/campaigns/${f.id}`, body);
      else await this.api.post(`${API}/campaigns`, body);
      this.toast.success(f.id ? 'Campagne mise à jour.' : 'Campagne créée.');
      this.editing.set(null);
      await this.load();
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(c: CampaignSummary) {
    const detail = c.eventsCount
      ? `\n\nSes ${c.eventsCount} event(s) sont conservés et deviennent standalone.`
      : '';
    if (!confirm(`Supprimer la campagne « ${c.name} » ?${detail}`)) return;
    try {
      await this.api.delete(`${API}/campaigns/${c.id}`);
      this.toast.success('Campagne supprimée.');
      await this.load();
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }
}
