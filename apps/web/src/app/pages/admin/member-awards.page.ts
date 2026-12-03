import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, ApiError } from '../../core/api.service';
import { AdminAward, MemberSearchResult, medalLabel } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { AvatarComponent } from '../../shared/avatar.component';
import { IconComponent } from '../../shared/icon.component';
import { MEDALS_SECTION } from './medals-section';

const REASON_MAX = 200;

/** Médailles annoncées d'un membre : modification du motif ou désattribution (sans annonce Discord). */
@Component({
  selector: 'app-member-awards-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, NgTemplateOutlet, FormsModule, IconComponent, AvatarComponent],
  templateUrl: './member-awards.page.html',
  styleUrl: './admin.css',
})
export class MemberAwardsPage {
  private readonly api = inject(Api);
  private readonly section = inject(MEDALS_SECTION);
  private readonly toast = inject(ToastService);

  protected readonly reasonMax = REASON_MAX;
  protected readonly label = medalLabel;

  // --- Recherche du membre ---

  protected unawardQuery = '';
  protected readonly unawardResults = signal<MemberSearchResult[]>([]);
  protected readonly unawardMember = signal<MemberSearchResult | null>(null);
  /** Médailles officielles du membre choisi (null : chargement). */
  protected readonly unawardAwards = signal<AdminAward[] | null>(null);
  private unawardTimer?: ReturnType<typeof setTimeout>;

  protected onUnawardInput(q: string) {
    this.unawardMember.set(null);
    this.unawardAwards.set(null);
    clearTimeout(this.unawardTimer);
    this.unawardTimer = setTimeout(async () => {
      try {
        this.unawardResults.set(await this.api.get<MemberSearchResult[]>(`${this.section.api}/members/search`, { q }));
      } catch {
        this.unawardResults.set([]);
      }
    }, 250);
  }

  protected async pickUnawardMember(m: MemberSearchResult) {
    this.unawardMember.set(m);
    this.unawardQuery = m.displayName;
    this.unawardResults.set([]);
    this.unawardAwards.set(null);
    try {
      const all = await this.api.get<AdminAward[]>(`${this.section.api}/awards`, { userId: m.id });
      this.unawardAwards.set(all.filter((a) => a.announcedAt && !a.revokedAt));
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  protected async unaward(a: AdminAward) {
    if (!confirm(`Désattribuer « ${this.label(a.medal)} » à ${a.member.displayName} ?`)) return;
    try {
      await this.api.delete(`${this.section.api}/awards/${a.id}`);
      this.toast.success(`Médaille désattribuée à ${a.member.displayName}.`);
      this.unawardAwards.update((list) => list?.filter((x) => x.id !== a.id) ?? list);
    } catch (err) {
      this.toast.error((err as ApiError).message, () => void this.unaward(a));
    }
  }

  // --- Modification du motif ---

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
      this.unawardAwards.update((list) => list?.map((x) => (x.id === a.id ? updated : x)) ?? list);
      this.editingReason.set(null);
      this.toast.success('Motif modifié.');
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.savingReason.set(false);
    }
  }
}
