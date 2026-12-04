import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, ApiError } from '../../core/api.service';
import {
  AdminAward,
  AdminMedal,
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
  imports: [FormsModule, RouterLink, IconComponent, AvatarComponent],
  templateUrl: './awards.page.html',
  styleUrl: './admin.css',
})
export class AwardsPage {
  private readonly api = inject(Api);
  protected readonly section = inject(MEDALS_SECTION);
  private readonly toast = inject(ToastService);

  protected readonly medals = signal<AdminMedal[]>([]);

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
    this.api.get<{ items: AdminMedal[] }>(`${this.section.api}/medals`).then((r) => this.medals.set(r.items)).catch(() => undefined);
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
    } catch (err) {
      const e = err as ApiError;
      if (e.code === 'CONFIRM_DUPLICATE') this.duplicate.set(e.message);
      else this.toast.error(e.message);
    } finally {
      this.submitting.set(false);
    }
  }
}
