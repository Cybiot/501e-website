import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import { AdminAward, AdminPromotion, AnnouncementHistory, AnnouncementPreview, medalLabel } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';
import { MEDALS_SECTION } from './medals-section';

const REASON_MAX = 200;

/** Annonce Discord : médailles et promotions en attente, aperçu et publication, historique des annonces. */
@Component({
  selector: 'app-announcements-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, NgTemplateOutlet, FormsModule, RouterLink, IconComponent],
  templateUrl: './announcements.page.html',
  styleUrl: './admin.css',
})
export class AnnouncementsPage {
  private readonly api = inject(Api);
  protected readonly section = inject(MEDALS_SECTION);
  private readonly toast = inject(ToastService);

  protected readonly pending = signal<AdminAward[] | null>(null);
  protected readonly pendingPromotions = signal<AdminPromotion[] | null>(null);
  protected readonly history = signal<AnnouncementHistory[]>([]);
  protected readonly reasonMax = REASON_MAX;
  protected readonly label = medalLabel;

  protected readonly preview = signal<AnnouncementPreview | null>(null);
  protected readonly announcing = signal(false);

  /** Total à annoncer (médailles + promotions). */
  protected readonly pendingCount = computed(() => (this.pending()?.length ?? 0) + (this.pendingPromotions()?.length ?? 0));

  constructor() {
    void this.refresh();
  }

  protected async refresh() {
    try {
      const [pending, promotions, history] = await Promise.all([
        this.api.get<AdminAward[]>(`${this.section.api}/awards/pending`),
        this.api.get<AdminPromotion[]>(`${this.section.api}/promotions/pending`),
        this.api.get<AnnouncementHistory[]>(`${this.section.api}/announcements`),
      ]);
      this.pending.set(pending);
      this.pendingPromotions.set(promotions);
      this.history.set(history);
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.refresh());
    }
  }

  protected async revoke(a: AdminAward) {
    if (!confirm(`Supprimer l'attribution de « ${a.medal.name} » à ${a.member.displayName} ? Elle n'a pas encore été annoncée.`)) return;
    try {
      await this.api.delete(`${this.section.api}/awards/${a.id}`);
      this.toast.success('Attribution supprimée.');
      await this.refresh();
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.revoke(a));
    }
  }

  // --- Modification du motif d'une attribution ---

  /** Motif en cours de modification (une attribution à la fois). */
  protected readonly editingReason = signal<{ id: string; text: string } | null>(null);
  protected readonly savingReason = signal(false);

  protected editReason(a: AdminAward) {
    this.editingReason.set({ id: a.id, text: a.reason });
  }

  protected async saveReason(a: AdminAward) {
    const e = this.editingReason();
    if (!e || e.id !== a.id) return;
    this.savingReason.set(true);
    try {
      const updated = await this.api.patch<AdminAward>(`${this.section.api}/awards/${a.id}`, { reason: e.text });
      this.pending.update((list) => list?.map((x) => (x.id === a.id ? updated : x)) ?? list);
      this.editingReason.set(null);
      this.toast.success('Motif modifié.');
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.savingReason.set(false);
    }
  }

  /** Retire une promotion de la file : elle ne sera pas annoncée (le grade reste celui de Discord). */
  protected async dismissPromotion(p: AdminPromotion) {
    if (!confirm(`Ne pas annoncer la promotion de ${p.member.displayName} (${p.toRank.name}) ?`)) return;
    try {
      await this.api.delete(`${this.section.api}/promotions/${p.id}`);
      this.toast.success('Promotion retirée de l’annonce.');
      await this.refresh();
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.dismissPromotion(p));
    }
  }

  protected async openPreview() {
    try {
      this.preview.set(await this.api.get<AnnouncementPreview>(`${this.section.api}/announcements/preview`));
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  /** Aperçu : remplace les mentions <@id> par @pseudo. */
  protected render(text: string | undefined) {
    const names = this.preview()?.names ?? {};
    return (text ?? '')
      .replace(/\*\*/g, '')
      .replace(/<@(\w[\w-]*)>/g, (_, id: string) => `@${names[id] ?? id}`);
  }

  protected color(c?: number) {
    return `#${(c ?? 0xc9a24b).toString(16).padStart(6, '0')}`;
  }

  protected async announce() {
    this.announcing.set(true);
    try {
      const res = await this.api.post<{ awardsCount: number; promotionsCount: number; partial: boolean }>(`${this.section.api}/announcements`, {});
      this.preview.set(null);
      const done = `${res.awardsCount} décoration(s), ${res.promotionsCount} promotion(s)`;
      if (res.partial) this.toast.show('warning', `Annonce partielle : ${done} publiées, le reste demeure à annoncer.`);
      else this.toast.success(`Annonce publiée sur Discord (${done}).`);
      await this.refresh();
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.announce());
    } finally {
      this.announcing.set(false);
    }
  }
}
