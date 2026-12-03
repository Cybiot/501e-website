import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';
import { poleShortName } from '../../../core/management-poles';
import { medalLabel, OrgPerson } from '../../../core/models';
import { MemberPreview } from './member-preview';

/** Préfixe ajouté par l'API au nom d'un pôle dirigé (lib/presenters.ts). */
const LEAD_PREFIX = /^Responsable\s*-\s*/;

/**
 * Une personne de l'organigramme « Manifeste de saut » :
 * - `card` : case de formulaire d'un cadre (Col., Lt.Col., CO, XO, PL) : fonction en en-tête, nom tapé
 *   dessous ; case en pointillés « SIÈGE LIBRE » si `person` est null (poste vacant) ;
 * - `line` : siège du stick (hommes du rang, recrues), accroché à la sangle d'ouverture.
 * Membre anonyme : grade et fonction conservés, « Confidentiel », tampon « NON ÉMARGÉ », ni
 * médailles, ni pôles, ni lien.
 */
@Component({
  selector: 'app-org-person',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet],
  host: {
    '[class]': "'org-' + variant() + ' tier-' + tier()",
    '[class.is-anonymous]': 'person()?.anonymous',
    '[class.is-vacant]': '!person()',
    '[class.is-highlighted]': 'highlighted()',
    '[attr.id]': "person()?.id ? 'org-p-' + person()!.id : null",
  },
  template: `
    @let p = person();
    @if (variant() === 'card') {
      <article class="card" [attr.aria-label]="ariaLabel()">
        <p class="card__function">{{ label() }}</p>
        <div class="card__body">
          @if (p) {
            <div class="card__id">
              @if (p.rank?.iconUrl) {
                <img
                  class="card__insignia"
                  [src]="p.rank!.iconUrl"
                  [alt]="p.rank!.name"
                  [title]="p.rank!.name"
                  width="28"
                  height="28"
                />
              }
              <div class="card__who">
                @if (p.rank || (!p.anonymous && p.poles.length)) {
                  <span class="card__meta">
                    @if (p.rank) {
                      <span class="card__abbr">{{ p.rank.abbreviation }}</span>
                    }
                    <ng-container *ngTemplateOutlet="poles" />
                  </span>
                }
                <p class="card__name">
                  @if (p.anonymous) {
                    <span class="card__anon" title="Ce membre n'a pas rendu son profil public"
                      >Confidentiel</span
                    >
                  } @else {
                    <a
                      class="card__link"
                      [href]="'/membres/' + p.id"
                      aria-haspopup="dialog"
                      (click)="openProfile($event, p.id!)"
                      >{{ p.displayName }}</a
                    >
                  }
                </p>
              </div>
            </div>
          } @else {
            <p class="card__name card__name--vacant">Poste vacant</p>
          }
          <ng-container *ngTemplateOutlet="extras" />
        </div>
        @if (!p) {
          <span class="stamp stamp--vacant" aria-hidden="true">Siège libre</span>
        } @else if (p.anonymous) {
          <span class="stamp" aria-hidden="true">Non émargé</span>
        }
      </article>
    } @else if (p) {
      <div class="line">
        <span class="line__rank">
          @if (p.rank?.iconUrl) {
            <img
              [src]="p.rank!.iconUrl"
              [alt]="p.rank!.name"
              [title]="p.rank!.name"
              width="18"
              height="18"
              loading="lazy"
            />
          }
          <span class="line__abbr">{{ p.rank?.abbreviation }}</span>
          <ng-container *ngTemplateOutlet="poles" />
        </span>
        @if (p.anonymous) {
          <span
            class="line__name line__name--anon"
            title="Ce membre n'a pas rendu son profil public"
          >
            Confidentiel
          </span>
        } @else {
          <a
            class="line__name"
            [href]="'/membres/' + p.id"
            aria-haspopup="dialog"
            (click)="openProfile($event, p.id!)"
            >{{ p.displayName }}</a
          >
        }
        <ng-container *ngTemplateOutlet="extras" />
      </div>
    }

    <ng-template #extras>
      @if (p && !p.anonymous && p.medals.length) {
        <div class="extras">
          @if (p.medals.length) {
            <ul class="medals" aria-label="Décorations">
              @for (m of visibleMedals(); track m.id) {
                <li [title]="medalLabel(m)">
                  <img
                    class="medal-img"
                    [src]="m.imageUrl"
                    [style.--medal-scale]="m.imageScale / 100"
                    [alt]="medalLabel(m)"
                    width="34"
                    height="14"
                    loading="lazy"
                  />
                </li>
              }
              @if (hiddenMedals().length) {
                <li class="medals__more" [title]="hiddenMedalsLabel()">
                  +{{ hiddenMedals().length
                  }}<span class="sr-only"> autres : {{ hiddenMedalsLabel() }}</span>
                </li>
              }
            </ul>
          }
        </div>
      }
    </ng-template>

    <!-- Pôles, à côté du grade, en abrégé (« Resp. - PM » pour un chef de pôle). -->
    <ng-template #poles>
      @if (p && !p.anonymous && p.poles.length) {
        <ul class="poles" aria-label="Pôles">
          @for (pole of shortPoles(); track pole.full) {
            <li class="pole" [class.pole--lead]="pole.lead" [title]="pole.full">{{ pole.short }}</li>
          }
        </ul>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      color: var(--ink);
      scroll-margin-top: calc(var(--header-h) + var(--space-4));
    }
    /* ---------- Case de formulaire (cadre) ---------- */
    .card {
      position: relative;
      display: flex;
      flex-direction: column;
      min-width: 0;
      height: 100%;
      /* Neutralise la classe globale .card du site (padding et coins arrondis). */
      padding: 0;
      border-radius: 4px;
      background: var(--sheet);
      border: 1px solid var(--sheet-edge);
      outline: 2px solid transparent;
      outline-offset: 3px;
      transition:
        transform 0.18s ease,
        border-color 0.18s ease,
        box-shadow 0.18s ease,
        outline-color 0.2s ease,
        background-color 0.2s ease;
    }
    .card:hover {
      transform: translateY(-1px);
      border-color: var(--static);
      box-shadow: 0 4px 12px rgb(0 0 0 / 0.22);
    }
    /* En-tête de fonction : discret, teinté selon le niveau hiérarchique. */
    .card__function {
      margin: 0;
      padding: 3px var(--org-pad, var(--space-2));
      border-radius: 3px 3px 0 0;
      border-bottom: 1px solid var(--sheet-edge);
      background: transparent;
      font-family: var(--font-mono);
      font-size: var(--org-fn-size, 0.6rem);
      font-weight: 500;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--ink-muted);
    }
    :host(.tier-command) .card__function {
      background: var(--field);
      color: var(--ink);
    }
    :host(.tier-staff) .card__function {
      background: color-mix(in srgb, var(--static) 16%, transparent);
      border-bottom-color: color-mix(in srgb, var(--static) 45%, transparent);
      color: var(--static-text);
      font-weight: 600;
    }
    .card__body {
      min-width: 0;
      padding: 6px var(--org-pad, var(--space-2)) var(--org-pad, var(--space-2));
    }
    /* Plaque d'identité : insigne à gauche, grade et nom empilés à droite. */
    .card__id {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }
    .card__insignia {
      flex-shrink: 0;
      width: var(--org-icon, 28px);
      height: var(--org-icon, 28px);
      object-fit: contain;
    }
    .card__who {
      display: grid;
      min-width: 0;
    }
    /* Ligne du grade : abréviation puis pôles. */
    .card__meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px 6px;
    }
    .card__abbr {
      font-family: var(--font-mono);
      font-size: var(--org-fn-size, 0.6rem);
      font-weight: 500;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--ink-muted);
      line-height: 1.2;
    }
    .card__name {
      margin: 0;
      font-family: var(--font-body);
      font-weight: 600;
      font-size: var(--org-name-size, 0.9rem);
      line-height: 1.25;
    }
    .card__link,
    .line__name {
      color: var(--ink);
      text-decoration: none;
      overflow-wrap: anywhere;
    }
    .card__link:hover,
    .line__name:is(a):hover {
      text-decoration: underline;
      text-decoration-color: var(--static);
      text-decoration-thickness: 2px;
      text-underline-offset: 3px;
    }
    .card__anon,
    .line__name--anon {
      color: var(--ink-muted);
      font-weight: 500;
    }
    .card__anon {
      border-bottom: 1px dotted var(--ink-muted);
    }
    .card__name--vacant {
      color: var(--ink-muted);
      font-weight: 500;
    }
    .is-vacant .card {
      border-style: dashed;
      background: transparent;
    }
    .is-vacant .card:hover {
      transform: none;
      box-shadow: none;
    }
    .is-vacant .card__function {
      border-bottom-style: dashed;
    }
    /* Tampon dans le flux, sous le nom : lisible même dans une colonne étroite. */
    .stamp {
      align-self: flex-start;
      margin: -2px var(--org-pad, var(--space-2)) var(--org-pad, var(--space-2));
      padding: 1px 6px;
      border: 2px solid var(--stamp);
      color: var(--stamp);
      font-family: var(--font-stencil);
      font-weight: 700;
      font-size: var(--org-stamp-size, 0.74rem);
      letter-spacing: 0.06em;
      text-transform: uppercase;
      transform: rotate(-6deg);
      opacity: 0.9;
      pointer-events: none;
      mix-blend-mode: var(--stamp-blend);
    }
    .stamp--vacant {
      border-color: var(--static);
      color: var(--static-text);
    }
    /* ---------- Siège du stick ---------- */
    :host(.org-line) {
      position: relative;
    }
    /* Crochet de la sangle d'ouverture automatique : fin, doré au survol du siège. */
    :host(.org-line)::before {
      content: '';
      position: absolute;
      left: -16px;
      top: 50%;
      width: 10px;
      height: 6px;
      margin-top: -3px;
      border: 1.5px solid var(--wire-color, var(--static));
      border-left: 0;
      border-radius: 0 4px 4px 0;
      transition: border-color 0.18s ease;
    }
    :host(.org-line:hover)::before {
      border-color: var(--static);
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px var(--space-2);
      padding: 3px var(--org-pad, var(--space-2)) 3px 3px;
      border-radius: 3px;
      background: var(--org-line-bg, transparent);
      font-size: var(--org-line-size, 0.85rem);
      outline: 2px solid transparent;
      transition:
        outline-color 0.2s ease,
        background-color 0.2s ease;
    }
    /* Zébrage une ligne sur deux, à la place des filets. */
    :host(.org-line:nth-of-type(even)) .line {
      background: var(--org-zebra, var(--field));
    }
    :host(.org-line:hover) .line {
      background: color-mix(in srgb, var(--static) 10%, transparent);
    }
    .line__rank {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
      min-width: var(--org-rank-min, 4.2rem);
      font-family: var(--font-mono);
      font-size: var(--org-seat-size, 0.72rem);
      color: var(--ink-muted);
    }
    .line__rank img {
      width: var(--org-icon-line, 18px);
      height: var(--org-icon-line, 18px);
      object-fit: contain;
    }
    .line__name {
      font-family: var(--font-body);
      font-weight: 600;
      flex: 1 1 8rem;
      min-width: 0;
    }
    .line__name--anon {
      flex: 0 1 auto;
    }
    /* Membre anonyme : ligne estompée. */
    :host(.org-line.is-anonymous) .line {
      opacity: 0.6;
    }
    @media (max-width: 599px) {
      .line__rank {
        min-width: var(--org-rank-min, 3.4rem);
      }
    }
    /* ---------- Médailles et pôles ---------- */
    .extras {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px var(--space-2);
      margin-top: 6px;
    }
    .line .extras {
      margin-top: 0;
    }
    .medals,
    .poles {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    /* Masquables par l'organigramme quand la place manque (platoons très étroits). */
    .poles {
      display: var(--org-poles, flex);
    }
    .medals li {
      display: inline-flex;
    }
    .medal-img {
      width: var(--org-medal-w, 34px);
      height: auto;
    }
    .medals__more {
      font-family: var(--font-mono);
      font-size: var(--org-seat-size, 0.72rem);
      font-weight: 600;
      color: var(--ink-muted);
      cursor: help;
    }
    .pole {
      padding: 0 6px;
      border: 1px solid var(--ink);
      color: var(--ink);
      font-family: var(--font-mono);
      font-size: var(--org-fn-size, 0.68rem);
      font-weight: 500;
      letter-spacing: 0.02em;
    }
    .pole--lead {
      background: var(--ink);
      color: var(--sheet);
      font-weight: 600;
    }
    /* ---------- Mise en évidence (« Retrouver un soldat ») : courte pulsation ---------- */
    :host(.is-highlighted) .card,
    :host(.is-highlighted) .line {
      outline-color: var(--static);
      background-color: var(--highlight);
      opacity: 1;
      animation: org-pulse 0.9s ease-in-out 3;
    }
    @keyframes org-pulse {
      50% {
        box-shadow: 0 0 0 6px var(--highlight);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .card,
      .line,
      :host(.org-line)::before {
        transition: none;
      }
      .card:hover {
        transform: none;
      }
      :host(.is-highlighted) .card,
      :host(.is-highlighted) .line {
        animation: none;
      }
    }
  `,
})
export class OrgPersonComponent {
  readonly person = input<OrgPerson | null>(null);
  readonly variant = input<'card' | 'line'>('card');
  /** Fonction affichée en en-tête de la case, ex. « Executive Officer (XO) ». */
  readonly label = input('');
  /** Niveau hiérarchique de la case : teinte l'en-tête de fonction (État-major, commandement, platoon). */
  readonly tier = input<'staff' | 'command' | 'platoon'>('platoon');
  readonly maxMedals = input(4);
  readonly highlighted = input(false);

  private readonly preview = inject(MemberPreview, { optional: true });
  private readonly router = inject(Router);

  protected readonly medalLabel = medalLabel;

  /**
   * Clic simple : fiche du membre en popup. Ctrl/Cmd/Maj-clic ou clic molette : comportement
   * normal du lien (nouvel onglet…).
   */
  protected openProfile(ev: MouseEvent, id: string) {
    if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    if (this.preview) this.preview.open(id);
    else void this.router.navigate(['/membres', id]);
  }
  /** Pôles abrégés ; le nom complet reste en infobulle. */
  protected readonly shortPoles = computed(() =>
    (this.person()?.poles ?? []).map((pole) => {
      const name = pole.name.replace(LEAD_PREFIX, '');
      const short = poleShortName(name);
      return { lead: pole.lead, full: pole.name, short: pole.lead ? `Resp. - ${short}` : short };
    }),
  );
  protected readonly visibleMedals = computed(() => {
    const medals = this.person()?.medals ?? [];
    // « +X » ne remplace jamais une seule médaille : autant l'afficher.
    return medals.length <= this.maxMedals() + 1 ? medals : medals.slice(0, this.maxMedals());
  });
  protected readonly hiddenMedals = computed(() =>
    (this.person()?.medals ?? []).slice(this.visibleMedals().length),
  );
  protected readonly hiddenMedalsLabel = computed(() =>
    this.hiddenMedals().map(medalLabel).join(', '),
  );
  protected readonly ariaLabel = computed(() => {
    const p = this.person();
    const who = !p
      ? 'poste vacant'
      : `${p.rank?.abbreviation ?? ''} ${p.anonymous ? 'Membre anonyme' : p.displayName}`.trim();
    return `${this.label()} : ${who}`;
  });
}
