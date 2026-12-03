import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import {
  AdminAward,
  AdminMedal,
  AdminPromotion,
  AnnouncementHistory,
  AnnouncementPreview,
  MEDAL_TIERS,
  MedalTier,
  MemberSearchResult,
  TIER_LABELS,
  medalLabel,
} from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { AvatarComponent } from '../../shared/avatar.component';
import { IconComponent } from '../../shared/icon.component';
import { newIdempotencyKey } from './labels';
import { MEDALS_SECTION } from './medals-section';

const REASON_MAX = 200;

@Component({
  selector: 'app-awards-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, NgTemplateOutlet, FormsModule, RouterLink, IconComponent, AvatarComponent],
  templateUrl: './awards.page.html',
  styleUrl: './admin.css',
})
export class AwardsPage {
  private readonly api = inject(Api);
  protected readonly section = inject(MEDALS_SECTION);
  private readonly toast = inject(ToastService);

  protected readonly medals = signal<AdminMedal[]>([]);
  protected readonly pending = signal<AdminAward[] | null>(null);
  protected readonly pendingPromotions = signal<AdminPromotion[] | null>(null);
  protected readonly history = signal<AnnouncementHistory[]>([]);

  // Formulaire
  protected memberQuery = '';
  protected readonly memberResults = signal<MemberSearchResult[]>([]);
  protected readonly selectedMember = signal<MemberSearchResult | null>(null);
  protected readonly selectedMedalId = signal<string | null>(null);
  /** Palier choisi (médailles à paliers) ; null : image de base. */
  protected readonly selectedTier = signal<MedalTier | null>(null);
  protected readonly reason = signal('');
  protected readonly submitting = signal(false);
  protected readonly duplicate = signal<string | null>(null);
  private idempotencyKey = newIdempotencyKey();
  private searchTimer?: ReturnType<typeof setTimeout>;
  protected readonly reasonMax = REASON_MAX;
  protected readonly tiers = MEDAL_TIERS;
  protected readonly tierLabels = TIER_LABELS;
  protected readonly label = medalLabel;

  // Annonce
  protected readonly preview = signal<AnnouncementPreview | null>(null);
  protected readonly announcing = signal(false);

  /** Total à annoncer (médailles + promotions). */
  protected readonly pendingCount = computed(() => (this.pending()?.length ?? 0) + (this.pendingPromotions()?.length ?? 0));
  protected readonly activeMedals = computed(() => this.medals().filter((m) => m.isActive));
  protected readonly selectedMedal = computed(() => this.medals().find((m) => m.id === this.selectedMedalId()) ?? null);
  protected readonly alreadyHeld = computed(() => {
    const m = this.selectedMember();
    const id = this.selectedMedalId();
    return m && id ? m.medalIds.filter((x) => x === id).length : 0;
  });
  protected readonly canSubmit = computed(
    () => !!this.selectedMember() && !!this.selectedMedalId() && this.reason().trim().length >= 3 && !this.submitting(),
  );

  constructor() {
    void this.refresh();
    this.api.get<{ items: AdminMedal[] }>(`${this.section.api}/medals`).then((r) => this.medals.set(r.items)).catch(() => undefined);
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

  protected onMemberInput(q: string) {
    this.selectedMember.set(null);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(async () => {
      try {
        this.memberResults.set(await this.api.get<MemberSearchResult[]>(`${this.section.api}/members/search`, { q, discord: '1' }));
      } catch {
        this.memberResults.set([]);
      }
    }, 250);
  }

  protected pickMember(m: MemberSearchResult) {
    this.selectedMember.set(m);
    this.memberQuery = m.displayName;
    this.memberResults.set([]);
    this.resetKey();
  }

  protected pickMedal(id: string) {
    this.selectedMedalId.set(id);
    this.selectedTier.set(null);
    this.resetKey();
  }

  /** Nouvelle clé d'idempotence dès que le contenu du formulaire change. */
  protected resetKey() {
    this.idempotencyKey = newIdempotencyKey();
    this.duplicate.set(null);
  }

  protected async award(confirmDuplicate = false) {
    if (!this.canSubmit() && !confirmDuplicate) return;
    this.submitting.set(true);
    const member = this.selectedMember()!;
    try {
      await this.api.post<AdminAward>(`${this.section.api}/awards`, {
        userId: member.id,
        medalId: this.selectedMedalId(),
        reason: this.reason().trim(),
        tier: this.selectedTier(),
        idempotencyKey: this.idempotencyKey,
        confirmDuplicate: confirmDuplicate || undefined,
      });
      this.toast.success(`${this.label({ name: this.selectedMedal()?.name ?? '', tier: this.selectedTier() })} attribuée à ${member.displayName}.`);
      this.selectedMember.set(null);
      this.memberQuery = '';
      this.selectedMedalId.set(null);
      this.selectedTier.set(null);
      this.reason.set('');
      this.resetKey();
      await this.refresh();
    } catch (err) {
      const e = err as ApiError;
      if (e.code === 'CONFIRM_DUPLICATE') this.duplicate.set(e.message);
      else this.toast.error(e.message);
    } finally {
      this.submitting.set(false);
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
      const replace = (list: AdminAward[] | null) => list?.map((x) => (x.id === a.id ? updated : x)) ?? list;
      this.pending.update(replace);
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
