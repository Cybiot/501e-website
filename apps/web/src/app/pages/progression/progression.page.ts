import { DatePipe } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/api.service';
import { PoleDocument } from '../../core/models';
import { SeoService } from '../../core/seo.service';
import { CYCLE_STARTING_LABEL, MyProgression } from '../../core/training';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { IconComponent } from '../../shared/icon.component';

/** Au-delà de ce nombre de documents, un champ de filtre est proposé. */
const DOC_FILTER_THRESHOLD = 10;
/** Un document modifié depuis moins de 14 jours est signalé « Récent ». */
const RECENT_DOC_MS = 14 * 24 * 60 * 60 * 1000;

type LoadState = 'loading' | 'ready' | 'error';

/** Nature d'un document, déduite de son URL (icône et libellé affichés). */
interface DocKind {
  icon: string;
  label: string;
}

/** Étape de la frise : « En commencement » (index -1) puis les entraînements du cycle. */
interface Stage {
  key: string;
  index: number;
  name: string;
  text: string;
  points: string[];
}

/**
 * « Ma progression » (Pvt du camp Toccoa), en deux onglets : aptitudes évaluées par le Staff et avancée du
 * cycle de formation ; documents mis à disposition par le Staff Toccoa (?onglet=documents).
 */
@Component({
  selector: 'app-progression-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, BreadcrumbComponent, IconComponent],
  template: `
    <div class="container progression">
      <header class="page-header">
        <app-breadcrumb [items]="[{ label: 'Ma progression' }]" />
        <p class="eyebrow" style="margin-top: var(--space-5)">Camp Toccoa</p>
        <h1>Ma progression</h1>
        <p class="muted">
          Chaque entraînement te rapproche de la Bleusaille. Le Staff Toccoa suit tes progrès tout au long du cycle :
          participe, donne tout, et regarde tes aptitudes passer une à une au vert.
        </p>

        @if (data(); as d) {
          <section class="summary" aria-label="Résumé de ma progression">
            <div class="summary__item">
              <span class="summary__label">Étape du cycle</span>
              <span class="summary__value">{{ current() + 1 }}<small>/{{ d.cycle.steps.length }}</small></span>
              <span class="summary__hint">{{ currentName() }}</span>
            </div>
            <div class="summary__item">
              <span class="summary__label">Aptitudes acquises</span>
              <span class="summary__value">{{ acquired() }}<small>/{{ d.aptitudes.length }}</small></span>
              @if (d.aptitudes.length) {
                <span
                  class="bar"
                  role="progressbar"
                  aria-label="Aptitudes acquises"
                  aria-valuemin="0"
                  [attr.aria-valuemax]="d.aptitudes.length"
                  [attr.aria-valuenow]="acquired()"
                  [attr.aria-valuetext]="acquired() + ' sur ' + d.aptitudes.length"
                  ><span [style.width.%]="(acquired() / d.aptitudes.length) * 100"></span
                ></span>
              } @else {
                <span class="summary__hint">Aucune aptitude définie</span>
              }
            </div>
            <div class="summary__item">
              <span class="summary__label">Prochaine étape</span>
              <span class="summary__value summary__value--text">{{ nextName() ?? 'Fin du cycle' }}</span>
              <span class="summary__hint">{{ nextName() ? 'Entraînement suivant' : 'Dernière étape atteinte' }}</span>
            </div>
          </section>
          @if (d.cycle.updatedAt) {
            <p class="small muted updated">
              <app-icon name="clock" [size]="14" /> Cycle mis à jour par le Staff le {{ d.cycle.updatedAt | date: 'd MMMM y' }}
            </p>
          }
        }
      </header>

      <nav class="tabs" aria-label="Ma progression">
        <a routerLink="/ma-progression" [class.active]="tab() === 'progression'" [attr.aria-current]="tab() === 'progression' ? 'page' : null"
          ><app-icon name="graduation" [size]="16" /> Aptitudes et formation</a
        >
        <a routerLink="/ma-progression" [queryParams]="{ onglet: 'documents' }" [class.active]="tab() === 'documents'" [attr.aria-current]="tab() === 'documents' ? 'page' : null"
          ><app-icon name="file-text" [size]="16" /> Documents
          @if (docs(); as list) {
            <span class="tab-count">{{ list.length }}</span>
          }
        </a>
      </nav>

      @if (tab() === 'documents') {
        <section class="section section--tight" aria-labelledby="docs-title">
          <h2 id="docs-title">Documents</h2>
          <p class="muted">Guides, règlement du camp, fiches techniques… Tout ce que le Staff Toccoa met à ta disposition pour réussir ta formation.</p>
          @if (docsState() === 'error') {
            <div class="empty">
              <app-icon name="alert-triangle" [size]="32" />
              <p>Impossible de charger les documents.</p>
              <button type="button" class="btn" (click)="loadDocs()"><app-icon name="refresh" [size]="16" /> Réessayer</button>
            </div>
          } @else if (docs(); as list) {
            @if (list.length > filterThreshold) {
              <div class="input-icon docs__filter">
                <app-icon name="search" [size]="16" />
                <input
                  class="input"
                  type="search"
                  placeholder="Filtrer les documents…"
                  aria-label="Filtrer les documents"
                  [value]="query()"
                  (input)="query.set($any($event.target).value)"
                />
              </div>
            }
            @for (g of docGroups(); track g.category) {
              <div class="docs">
                <h3>{{ g.category }}</h3>
                <ul class="docs__list">
                  @for (doc of g.items; track doc.id) {
                    <li>
                      <a class="doc" [href]="doc.url" target="_blank" rel="noopener noreferrer">
                        <app-icon class="doc__icon" [name]="kind(doc.url).icon" [size]="20" />
                        <span class="doc__body">
                          <span class="doc__title">
                            {{ doc.title }} <app-icon name="external" [size]="12" />
                            <span class="sr-only">(nouvel onglet)</span>
                            @if (isRecent(doc)) {
                              <span class="badge badge--gold" [title]="'Mis à jour le ' + (doc.updatedAt | date: 'd MMMM y')">Récent</span>
                            }
                          </span>
                          @if (doc.description) {
                            <span class="small muted">{{ doc.description }}</span>
                          }
                          <span class="doc__kind">{{ kind(doc.url).label }}</span>
                        </span>
                      </a>
                    </li>
                  }
                </ul>
              </div>
            } @empty {
              @if (list.length) {
                <div class="empty">
                  <app-icon name="search" [size]="32" />
                  <p>Aucun document ne correspond à « {{ query() }} ».</p>
                  <button type="button" class="btn btn--sm" (click)="query.set('')">Effacer le filtre</button>
                </div>
              } @else {
                <div class="empty">
                  <app-icon name="book" [size]="32" />
                  <p>Aucun document pour l’instant. Le Staff Toccoa en ajoutera bientôt.</p>
                </div>
              }
            }
          } @else {
            <div class="skeleton" style="height: 220px"></div>
          }
        </section>
      } @else if (state() === 'error') {
        <div class="empty" style="margin-top: var(--space-5)">
          <app-icon name="alert-triangle" [size]="32" />
          <p>Impossible de charger ta progression.</p>
          <button type="button" class="btn" (click)="load()"><app-icon name="refresh" [size]="16" /> Réessayer</button>
        </div>
      } @else if (data(); as d) {
        <section class="section section--tight" aria-labelledby="apt-title">
          <div class="row row--between">
            <h2 id="apt-title">Mes aptitudes</h2>
            @if (d.aptitudes.length) {
              <span class="small muted">
                @if (remaining()) {
                  {{ remaining() }} à acquérir
                } @else {
                  Toutes acquises
                }
              </span>
            }
          </div>
          @if (d.aptitudes.length) {
            <ul class="apts">
              @for (a of sortedAptitudes(); track a.id) {
                <li class="apt" [class.apt--acquired]="a.status === 'acquired'">
                  <app-icon [name]="a.status === 'acquired' ? 'check-circle' : 'clock'" [size]="18" />
                  <span class="apt__name">{{ a.name }}</span>
                  <span class="sr-only">{{ a.status === 'acquired' ? '(acquise)' : '(en cours d’acquisition)' }}</span>
                </li>
              }
            </ul>
          } @else {
            <p class="muted">Aucune aptitude n’a encore été définie par le Staff Toccoa.</p>
          }
        </section>

        <section class="section section--tight" aria-labelledby="cycle-title">
          <h2 id="cycle-title">Cycle de formation</h2>
          <details class="howto">
            <summary><app-icon name="info" [size]="16" /> Comment fonctionne le cycle ?</summary>
            <p class="muted">
              Nous fonctionnons par cycles de formation, entrecoupés d’une à deux semaines, avec une pause pendant les vacances
              d’été et à Noël. Le Staff Toccoa fait avancer l’étape en cours au fil des entraînements.
            </p>
          </details>
          @if (stepMissing()) {
            <div class="alert alert--warning" role="status">
              <app-icon name="alert-triangle" [size]="16" />
              <span>L’étape en cours n’est plus disponible : le Staff Toccoa doit mettre le cycle à jour.</span>
            </div>
          }
          <ol class="stages">
            @for (s of stages(); track s.key) {
              <li
                class="stage"
                [class.stage--current]="s.index === current()"
                [class.stage--done]="s.index < current()"
                [class.stage--upcoming]="s.index > current()"
                [attr.aria-current]="s.index === current() ? 'step' : null"
              >
                <span class="stage__num" aria-hidden="true">
                  @if (s.index < current()) {
                    <app-icon name="check" [size]="14" />
                  } @else if (s.index === -1) {
                    <app-icon name="flag" [size]="14" />
                  } @else {
                    {{ s.index + 1 }}
                  }
                </span>
                <div class="stage__body">
                  @if (s.index < current() && (s.text || s.points.length)) {
                    <h3>
                      <button
                        type="button"
                        class="stage__toggle"
                        [attr.aria-expanded]="expanded().has(s.key)"
                        [attr.aria-controls]="'stage-' + s.key"
                        (click)="toggle(s.key)"
                      >
                        {{ s.name }}
                        <app-icon class="stage__chevron" name="chevron-down" [size]="16" />
                      </button>
                      <span class="badge badge--olive">Terminé</span>
                    </h3>
                  } @else {
                    <h3>
                      {{ s.name }}
                      @if (s.index === current()) {
                        <span class="badge badge--gold">En cours</span>
                      } @else if (s.index < current()) {
                        <span class="badge badge--olive">Terminé</span>
                      }
                    </h3>
                  }
                  @if (s.index >= current() || expanded().has(s.key)) {
                    <div [id]="'stage-' + s.key">
                      @if (s.text) {
                        <p class="muted">{{ s.text }}</p>
                      }
                      @if (s.points.length) {
                        <ul class="stage__points">
                          @for (p of s.points; track $index) {
                            <li>{{ p }}</li>
                          }
                        </ul>
                      }
                    </div>
                  }
                </div>
              </li>
            }
          </ol>
        </section>
      } @else {
        <div class="stack" style="margin-top: var(--space-5)">
          <div class="skeleton" style="height: 220px"></div>
          <div class="skeleton" style="height: 360px"></div>
        </div>
      }
    </div>
  `,
  styles: `
    .progression {
      padding-bottom: var(--space-8);
    }

    /* --- Résumé --------------------------------------------------------- */
    .summary {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
      gap: var(--space-3);
      margin-top: var(--space-5);
    }
    .summary__item {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      min-width: 0;
      padding: var(--space-4);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--surface-1);
    }
    .summary__label {
      font-size: var(--fs-xs);
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }
    .summary__value {
      font-family: var(--font-display);
      font-size: var(--fs-2xl);
      font-weight: 700;
      line-height: 1.1;
      color: var(--text);
    }
    .summary__value small {
      font-size: var(--fs-md);
      color: var(--text-muted);
      font-weight: 500;
    }
    .summary__value--text {
      font-size: var(--fs-lg);
      overflow-wrap: anywhere;
    }
    .summary__hint {
      font-size: var(--fs-sm);
      color: var(--text-muted);
    }
    .bar {
      display: block;
      height: 8px;
      margin-top: var(--space-1);
      border-radius: 999px;
      background: var(--surface-3);
      overflow: hidden;
    }
    .bar span {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: var(--olive-text);
      transition: width var(--dur-slow) var(--ease);
    }
    .updated {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: var(--space-3) 0 0;
    }

    /* --- Onglets ---------------------------------------------------------- */
    .tabs {
      margin-top: var(--space-5);
    }
    .tab-count {
      min-width: 20px;
      padding: 0 6px;
      border-radius: 999px;
      background: var(--surface-3);
      color: var(--text);
      font-size: var(--fs-xs);
      line-height: 20px;
      text-align: center;
    }

    /* --- Documents ---------------------------------------------------------- */
    .docs__filter {
      max-width: 360px;
      margin: var(--space-4) 0;
    }
    .docs {
      margin-top: var(--space-4);
    }
    .docs + .docs {
      margin-top: var(--space-5);
    }
    .docs h3 {
      margin: 0 0 var(--space-2);
    }
    .docs__list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--space-2);
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
    }
    .doc {
      display: flex;
      gap: var(--space-3);
      height: 100%;
      padding: var(--space-3) var(--space-4);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--surface-1);
      color: var(--text);
      text-decoration: none;
      transition: border-color var(--dur);
    }
    .doc:hover {
      border-color: var(--border-strong);
    }
    .doc__icon {
      color: var(--olive-text);
      flex-shrink: 0;
      margin-top: 2px;
    }
    .doc__body {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .doc__title {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-2);
      font-weight: 600;
    }
    .doc__kind {
      font-size: var(--fs-xs);
      color: var(--text-faint);
    }

    /* --- Aptitudes ---------------------------------------------------------- */
    .apts {
      list-style: none;
      margin: var(--space-4) 0 0;
      padding: 0;
      display: grid;
      gap: var(--space-2);
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
    }
    .apt {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-3) var(--space-4);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--surface-1);
      color: var(--text-muted);
    }
    .apt--acquired {
      border-color: rgb(var(--olive-rgb) / 0.6);
      background: var(--olive-soft);
    }
    .apt--acquired app-icon {
      color: var(--olive-text);
    }
    .apt__name {
      flex: 1;
      min-width: 0;
      color: var(--text);
    }

    /* --- Cycle -------------------------------------------------------------- */
    .howto {
      margin: var(--space-2) 0 var(--space-4);
    }
    .howto summary {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      cursor: pointer;
      color: var(--text-muted);
      font-size: var(--fs-sm);
    }
    .howto summary:hover {
      color: var(--text);
    }
    .howto p {
      margin: var(--space-2) 0 0;
      font-size: var(--fs-sm);
    }
    .alert {
      margin-bottom: var(--space-4);
    }
    .stages {
      list-style: none;
      margin: var(--space-4) 0 0 14px;
      padding: 0;
    }
    .stage {
      position: relative;
      padding: 0 0 var(--space-5) var(--space-6);
    }
    /* Segment reliant cette étape à la suivante : olive une fois l'étape franchie. */
    .stage::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 2px;
      background: var(--border-strong);
    }
    .stage--done::before {
      background: var(--olive-text);
    }
    .stage:last-child::before {
      display: none;
    }
    .stage__num {
      position: absolute;
      z-index: 1;
      left: -13px;
      top: 0;
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: 1px solid var(--border-strong);
      background: var(--bg);
      color: var(--text-muted);
      font-family: var(--font-mono);
      font-size: var(--fs-sm);
    }
    .stage--done .stage__num {
      border-color: var(--olive-text);
      background: var(--olive-text);
      color: var(--on-accent);
    }
    .stage--current .stage__num {
      border: 2px solid var(--gold);
      color: var(--gold);
      box-shadow: 0 0 0 4px rgb(var(--gold-rgb) / 0.18);
    }
    .stage__body h3 {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      margin: 2px 0 var(--space-1);
    }
    .stage--current .stage__body {
      margin-top: -6px;
      padding: var(--space-4);
      border: 1px solid rgb(var(--gold-rgb) / 0.45);
      border-radius: var(--radius);
      background: var(--surface-1);
    }
    .stage--current .stage__body h3 {
      margin-top: 0;
      color: var(--gold);
    }
    .stage--upcoming .stage__body {
      opacity: 0.65;
      transition: opacity var(--dur);
    }
    .stage--upcoming:hover .stage__body {
      opacity: 1;
    }
    .stage__body p {
      margin: 0;
    }
    .stage__toggle {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .stage__chevron {
      color: var(--text-muted);
      transition: transform var(--dur);
    }
    .stage__toggle[aria-expanded='true'] .stage__chevron {
      transform: rotate(180deg);
    }
    .stage__points {
      margin: var(--space-2) 0 0;
      padding-left: var(--space-5);
      font-size: var(--fs-sm);
      color: var(--text-muted);
    }
    @media (prefers-reduced-motion: reduce) {
      .bar span,
      .stage__chevron,
      .stage--upcoming .stage__body {
        transition: none;
      }
    }
  `,
})
export class ProgressionPage {
  private readonly api = inject(Api);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly injector = inject(Injector);

  /** Paramètre ?onglet= (withComponentInputBinding) : « documents », sinon aptitudes et formation. */
  readonly onglet = input<string>();
  protected readonly tab = computed(() => (this.onglet() === 'documents' ? 'documents' : 'progression'));

  // --- Progression ----------------------------------------------------------
  protected readonly state = signal<LoadState>('loading');
  protected readonly data = signal<MyProgression | null>(null);

  /** Index de l'entraînement en cours (-1 : « En commencement », y compris si l'étape désignée n'existe plus). */
  protected readonly current = computed(() => {
    const c = this.data()?.cycle;
    return c?.currentStepId ? c.steps.findIndex((s) => s.id === c.currentStepId) : -1;
  });
  /** L'étape en cours désignée par le Staff a été supprimée du cycle. */
  protected readonly stepMissing = computed(() => !!this.data()?.cycle.currentStepId && this.current() === -1);
  protected readonly currentName = computed(() => this.data()?.cycle.steps[this.current()]?.name ?? CYCLE_STARTING_LABEL);
  protected readonly nextName = computed(() => this.data()?.cycle.steps[this.current() + 1]?.name ?? null);

  protected readonly stages = computed<Stage[]>(() => {
    const steps = this.data()?.cycle.steps ?? [];
    return [
      {
        key: 'start',
        index: -1,
        name: CYCLE_STARTING_LABEL,
        text:
          'Le camp Toccoa ouvre ses portes. Prépare ton paquetage, vérifie ta radio et rejoins tes camarades de promotion : ' +
          'ton premier entraînement approche, et c’est là que tout commence.',
        points: [],
      },
      ...steps.map((s, index) => ({ key: s.id, index, name: s.name, text: s.recruitText, points: s.recruitPoints })),
    ];
  });
  /** Étapes terminées dépliées par le Pvt (repliées par défaut). */
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());

  /** Aptitudes à acquérir d'abord, puis acquises (ordre du Staff conservé dans chaque groupe). */
  protected readonly sortedAptitudes = computed(() => {
    const apts = this.data()?.aptitudes ?? [];
    return [...apts.filter((a) => a.status !== 'acquired'), ...apts.filter((a) => a.status === 'acquired')];
  });
  protected readonly acquired = computed(() => (this.data()?.aptitudes ?? []).filter((a) => a.status === 'acquired').length);
  protected readonly remaining = computed(() => (this.data()?.aptitudes.length ?? 0) - this.acquired());

  // --- Documents ------------------------------------------------------------
  protected readonly filterThreshold = DOC_FILTER_THRESHOLD;
  protected readonly docsState = signal<LoadState>('loading');
  protected readonly docs = signal<PoleDocument[] | null>(null);
  protected readonly query = signal('');
  /** Documents filtrés puis regroupés par catégorie, dans l'ordre choisi par le Staff. */
  protected readonly docGroups = computed(() => {
    const q = this.query().trim().toLocaleLowerCase('fr');
    const groups = new Map<string, PoleDocument[]>();
    for (const d of this.docs() ?? []) {
      if (q && ![d.title, d.description ?? '', d.category].some((t) => t.toLocaleLowerCase('fr').includes(q))) continue;
      groups.set(d.category, [...(groups.get(d.category) ?? []), d]);
    }
    return [...groups].map(([category, items]) => ({ category, items }));
  });
  private readonly now = Date.now();

  constructor() {
    inject(SeoService).set({ title: 'Ma progression', path: '/ma-progression', noindex: true });
    void this.load();
    // Chargés d'emblée : le nombre de documents est affiché sur l'onglet.
    void this.loadDocs();
  }

  protected async load() {
    this.state.set('loading');
    try {
      this.data.set(await this.api.get<MyProgression>('/me/progression'));
      this.state.set('ready');
      afterNextRender(() => this.revealCurrentStage(), { injector: this.injector });
    } catch {
      this.state.set('error');
    }
  }

  protected async loadDocs() {
    this.docsState.set('loading');
    try {
      this.docs.set(await this.api.get<PoleDocument[]>('/me/progression/documents'));
      this.docsState.set('ready');
    } catch {
      this.docsState.set('error');
    }
  }

  protected toggle(key: string) {
    this.expanded.update((set) => {
      const next = new Set(set);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  protected isRecent(doc: PoleDocument) {
    return this.now - new Date(doc.updatedAt).getTime() < RECENT_DOC_MS;
  }

  protected kind(url: string): DocKind {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return { icon: 'link', label: url };
    }
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname.toLowerCase();
    if (host === 'docs.google.com') {
      if (path.startsWith('/spreadsheets')) return { icon: 'sheet', label: 'Google Sheets' };
      if (path.startsWith('/presentation')) return { icon: 'presentation', label: 'Google Slides' };
      return { icon: 'file-text', label: 'Google Docs' };
    }
    if (host === 'drive.google.com') return { icon: 'file-text', label: 'Google Drive' };
    if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv)$/.test(host)) return { icon: 'video', label: `Vidéo · ${host}` };
    if (path.endsWith('.pdf')) return { icon: 'file-text', label: `PDF · ${host}` };
    if (/\.(png|jpe?g|gif|webp|svg)$/.test(path)) return { icon: 'image', label: `Image · ${host}` };
    return { icon: 'link', label: host };
  }

  /** Amène l'étape en cours à l'écran si elle est hors du viewport (chargement initial, onglet progression). */
  private revealCurrentStage() {
    if (this.tab() !== 'progression' || this.current() < 0) return;
    const el = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.stage[aria-current="step"]');
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top >= 0 && rect.top < window.innerHeight - 120) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }
}
