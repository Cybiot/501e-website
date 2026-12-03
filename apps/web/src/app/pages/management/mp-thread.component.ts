import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, HostListener, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, ApiError } from '../../core/api.service';
import { DiscordImportResult, MilitaryRecordEntry, MilitaryRecordMessage } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { IconComponent } from '../../shared/icon.component';

const API = '/gestion/police-militaire';
/** Limites de l'API (10 captures de 8 Mo par message, JPG/PNG/WebP). */
const MAX_FILES = 10;
const MAX_BYTES = 8 * 1024 * 1024;
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];

interface PendingFile {
  file: File;
  preview: string;
}

type Attachment = MilitaryRecordMessage['attachments'][number];

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Fil d'une affaire du dossier militaire : messages de la PM et captures d'écran.
 * Saisie façon messagerie : Ctrl+V colle une capture, glisser-déposer, Ctrl+Entrée envoie.
 * Import d'un fil ou d'un message Discord par son lien ; visionneuse plein écran des captures.
 */
@Component({
  selector: 'app-mp-thread',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, IconComponent],
  templateUrl: './mp-thread.component.html',
  styleUrl: './mp-thread.component.css',
})
export class MpThreadComponent {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  readonly entry = input.required<MilitaryRecordEntry>();
  /** Lecture seule : son propre dossier (règle appliquée aussi par l'API). */
  readonly readonly = input(false);
  readonly meId = input<string | null>(null);
  /** Nouvelle liste des messages de l'affaire, après envoi, modification, suppression ou import. */
  readonly messagesChange = output<MilitaryRecordMessage[]>();

  protected readonly body = signal('');
  protected readonly files = signal<PendingFile[]>([]);
  protected readonly sending = signal(false);
  protected readonly dragging = signal(false);

  protected readonly importOpen = signal(false);
  protected readonly importUrl = signal('');
  protected readonly importing = signal(false);

  protected readonly editing = signal<{ id: string; body: string } | null>(null);

  /** Toutes les captures de l'affaire, dans l'ordre du fil : la visionneuse passe de l'une à l'autre. */
  protected readonly gallery = computed(() => this.entry().messages.flatMap((m) => m.attachments));
  protected readonly viewer = signal<number | null>(null);
  protected readonly viewed = computed(() => {
    const i = this.viewer();
    return i === null ? null : (this.gallery()[i] ?? null);
  });

  protected readonly canSend = computed(() => !this.sending() && (this.body().trim().length > 0 || this.files().length > 0));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.files().forEach((f) => URL.revokeObjectURL(f.preview)));
  }

  // --- Composition ---------------------------------------------------------------------------------

  /** Ajoute des images au message en préparation (contrôle du type, du poids et du nombre). */
  protected addFiles(list: Iterable<File>) {
    const room = MAX_FILES - this.files().length;
    const accepted: PendingFile[] = [];
    let refused = 0;
    for (const raw of list) {
      if (!ACCEPTED.includes(raw.type) || raw.size > MAX_BYTES) {
        refused++;
        continue;
      }
      if (accepted.length >= room) {
        this.toast.error(`${MAX_FILES} captures au plus par message.`);
        break;
      }
      // Une capture collée s'appelle « image.png » : on lui donne un nom horodaté.
      const file = /^image\.(png|jpe?g|webp)$/i.test(raw.name) ? new File([raw], this.pastedName(raw.type), { type: raw.type }) : raw;
      accepted.push({ file, preview: URL.createObjectURL(file) });
    }
    if (refused) this.toast.error('Seules les images JPG, PNG ou WebP de 8 Mo au plus sont acceptées.');
    if (accepted.length) this.files.update((f) => [...f, ...accepted]);
  }

  private pastedName(type: string) {
    const d = new Date();
    const ext = type === 'image/jpeg' ? 'jpg' : type.split('/')[1];
    return `capture-${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${pad(d.getHours())}h${pad(d.getMinutes())}m${pad(d.getSeconds())}.${ext}`;
  }

  protected removeFile(index: number) {
    const f = this.files()[index];
    if (f) URL.revokeObjectURL(f.preview);
    this.files.update((list) => list.filter((_, i) => i !== index));
  }

  /** Ctrl+V : les images du presse-papiers rejoignent le message, le texte se colle normalement. */
  protected onPaste(event: ClipboardEvent) {
    const images = Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (!images.length) return;
    if (!event.clipboardData?.getData('text/plain')) event.preventDefault();
    this.addFiles(images);
  }

  protected onDragOver(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDragLeave(event: DragEvent) {
    // Ignore le passage d'un enfant à l'autre de la zone de dépôt.
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) this.dragging.set(false);
  }

  protected onDrop(event: DragEvent) {
    event.preventDefault();
    this.dragging.set(false);
    if (event.dataTransfer?.files.length) this.addFiles(Array.from(event.dataTransfer.files));
  }

  protected onPick(input: HTMLInputElement) {
    if (input.files) this.addFiles(Array.from(input.files));
    input.value = '';
  }

  protected onKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void this.send();
    }
  }

  protected async send() {
    if (!this.canSend()) return;
    const form = new FormData();
    form.append('body', this.body().trim());
    for (const f of this.files()) form.append('files', f.file, f.file.name);
    this.sending.set(true);
    try {
      const created = await this.api.upload<MilitaryRecordMessage>(`${API}/entries/${this.entry().id}/messages`, form);
      this.files().forEach((f) => URL.revokeObjectURL(f.preview));
      this.files.set([]);
      this.body.set('');
      this.emit([...this.entry().messages, created]);
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.sending.set(false);
    }
  }

  // --- Messages existants --------------------------------------------------------------------------

  protected canEdit(m: MilitaryRecordMessage) {
    return !this.readonly() && m.source === 'site' && !!m.author && m.author.id === this.meId();
  }

  /** L'auteur retire son message ; tout membre du pôle peut écarter un message importé de Discord. */
  protected canDelete(m: MilitaryRecordMessage) {
    return !this.readonly() && (m.source === 'discord' || (!!m.author && m.author.id === this.meId()));
  }

  protected async saveEdit() {
    const e = this.editing();
    if (!e) return;
    try {
      const updated = await this.api.patch<MilitaryRecordMessage>(`${API}/messages/${e.id}`, { body: e.body });
      this.emit(this.entry().messages.map((m) => (m.id === updated.id ? updated : m)));
      this.editing.set(null);
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  protected async remove(m: MilitaryRecordMessage) {
    const what = m.attachments.length ? ` et ses ${m.attachments.length} capture(s)` : '';
    if (!confirm(`Supprimer définitivement ce message${what} ?`)) return;
    try {
      await this.api.delete(`${API}/messages/${m.id}`);
      this.emit(this.entry().messages.filter((x) => x.id !== m.id));
    } catch (err) {
      this.toast.error((err as ApiError).message);
    }
  }

  // --- Import Discord ------------------------------------------------------------------------------

  protected async importDiscord() {
    const url = this.importUrl().trim();
    if (!url) return;
    this.importing.set(true);
    try {
      const r = await this.api.post<DiscordImportResult>(`${API}/entries/${this.entry().id}/import-discord`, { url });
      if (r.messages.length) {
        const merged = [...this.entry().messages, ...r.messages].sort(
          (a, b) => a.postedAt.localeCompare(b.postedAt) || a.createdAt.localeCompare(b.createdAt),
        );
        this.emit(merged);
      }
      this.reportImport(r);
      if (r.imported) {
        this.importUrl.set('');
        this.importOpen.set(false);
      }
    } catch (err) {
      this.toast.error((err as ApiError).message);
    } finally {
      this.importing.set(false);
    }
  }

  private reportImport(r: DiscordImportResult) {
    const images = r.messages.reduce((n, m) => n + m.attachments.length, 0);
    const parts = [
      r.imported ? `${r.imported} message(s) importé(s)${images ? `, ${images} capture(s)` : ''}` : 'Aucun nouveau message',
      r.alreadyImported ? `${r.alreadyImported} déjà présent(s)` : '',
      r.skippedAttachments ? `${r.skippedAttachments} pièce(s) jointe(s) non importée(s)` : '',
    ].filter(Boolean);
    if (r.imported) this.toast.success(`${parts.join(' · ')}.`);
    else this.toast.info(`${parts.join(' · ')}.`);
    if (r.skippedEmpty && !r.imported) {
      this.toast.error('Messages vides : vérifie que l’intent « Message Content » du bot est activé sur le portail Discord.');
    }
  }

  // --- Visionneuse ---------------------------------------------------------------------------------

  protected open(a: Attachment) {
    this.viewer.set(this.gallery().findIndex((x) => x.id === a.id));
  }

  protected step(delta: number) {
    const n = this.gallery().length;
    this.viewer.update((i) => (i === null || !n ? null : (i + delta + n) % n));
  }

  @HostListener('document:keydown', ['$event'])
  protected onViewerKey(event: KeyboardEvent) {
    if (this.viewer() === null) return;
    if (event.key === 'Escape') this.viewer.set(null);
    else if (event.key === 'ArrowRight') this.step(1);
    else if (event.key === 'ArrowLeft') this.step(-1);
    else return;
    event.preventDefault();
  }

  private emit(messages: MilitaryRecordMessage[]) {
    this.messagesChange.emit(messages);
  }
}
