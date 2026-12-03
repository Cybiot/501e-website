import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import companies from '../../../../content/compagnies.json';
import { Api } from '../../../core/api.service';
import { OrgChart, OrgPerson } from '../../../core/models';
import { ToastService } from '../../../core/toast.service';
import { IconComponent } from '../../../shared/icon.component';
import { MemberPreview, MemberPreviewComponent } from './member-preview';
import { OrgPersonComponent } from './org-person.component';

const STAFF_SLUG = 'etat-major';
const HASH_PREFIX = '#organigramme-';
const UNITS = new Map(companies.map((c) => [c.slug, c.unit]));

const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Organigramme du régiment, style « Manifeste de saut » (spécifications techniques § 8.1) :
 * chaque compagnie est la feuille de manifeste d'un avion (un C-47, `<details>` utilisable au
 * clavier et sans JavaScript), chaque platoon un stick ; les cadres ont une case de formulaire, les
 * hommes du rang un siège accroché à la sangle d'ouverture automatique. Le Camp Toccoa (recrues)
 * est une feuille à part, centrée sous les compagnies et sans liaison, ses recrues en grille.
 * L'État-major est ouvert, les compagnies fermées. `#organigramme-<slug>` ouvre une feuille.
 */
@Component({
  selector: 'app-org-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, IconComponent, OrgPersonComponent, MemberPreviewComponent],
  providers: [MemberPreview],
  host: { '[class.is-exporting]': 'exporting()' },
  template: `
    <section class="org" id="organigramme" aria-labelledby="org-title">
      <div class="org__head">
        <div>
          <p class="org__eyebrow">Manifeste de saut · C-47 Skytrain</p>
          <h3 id="org-title" class="org__title">Organigramme du régiment</h3>
        </div>
        @if (chart()) {
          <div class="org__tools" data-export-ignore>
            <form class="org__search" role="search" (submit)="find($event)">
              <label for="org-q" class="small">Retrouver un soldat</label>
              <div class="org__search-row">
                <input
                  id="org-q"
                  class="input"
                  type="search"
                  list="org-names"
                  autocomplete="off"
                  placeholder="Nom du soldat"
                  [value]="query()"
                  (input)="query.set($any($event.target).value)"
                />
                <button class="btn" type="submit" aria-label="Rechercher">
                  <app-icon name="search" [size]="16" />
                </button>
                <button
                  type="button"
                  class="btn org__export"
                  title="Exporter l'organigramme en PNG"
                  [disabled]="exporting()"
                  [attr.aria-busy]="exporting()"
                  (click)="exportPng()"
                >
                  <app-icon name="download" [size]="16" />
                  <span class="org__export-label">{{
                    exporting() ? 'Export en cours…' : "Exporter l'organigramme"
                  }}</span>
                </button>
              </div>
              <datalist id="org-names">
                @for (n of index(); track n.id) {
                  <option [value]="n.name"></option>
                }
              </datalist>
              @if (searchMessage()) {
                <p class="small org__search-msg" role="status">{{ searchMessage() }}</p>
              }
            </form>
          </div>
        }
      </div>

      @switch (state()) {
        @case ('loading') {
          <div class="stack" aria-busy="true">
            @for (i of [1, 2, 3]; track i) {
              <div class="skeleton" style="height: 64px"></div>
            }
          </div>
        }
        @case ('error') {
          <p class="muted">L'organigramme est momentanément indisponible.</p>
        }
        @case ('ready') {
          @let c = chart()!;
          @if (c.discordUnavailable) {
            <p class="org__notice" role="note">
              <app-icon name="radio" [size]="16" />
              Manifeste incomplet : liaison avec le QG interrompue. Les membres qui ne se sont
              jamais connectés au site n'apparaissent pas pour le moment.
            </p>
          }

          <div class="airfield">
            <details
              class="sheet sheet--hq"
              [id]="'organigramme-' + staffSlug"
              [open]="wide() || isOpen(staffSlug)"
              (toggle)="sync(staffSlug, $event)"
            >
              <summary
                class="sheet__head"
                [attr.tabindex]="wide() ? -1 : null"
                (click)="wide() && $event.preventDefault()"
              >
                <ng-container
                  *ngTemplateOutlet="
                    head;
                    context: { slug: staffSlug, name: c.staff.name, count: staffCount() }
                  "
                />
              </summary>
              <div class="sheet__body">
                <div class="chain">
                  @for (slot of c.staff.slots; track slot.key) {
                    <div class="org-row org-row--center">
                      <ng-container
                        *ngTemplateOutlet="slotTpl; context: { $implicit: slot, tier: 'staff' }"
                      />
                    </div>
                  }
                  @if (c.staff.others.length) {
                    <div class="org-row org-row--center">
                      @for (p of c.staff.others; track $index) {
                        <app-org-person
                          tier="command"
                          [person]="p"
                          [label]="c.staff.name"
                          [maxMedals]="cardMedals()"
                          [highlighted]="isHighlighted(p)"
                        />
                      }
                    </div>
                  }
                </div>
              </div>
            </details>

            <div class="sheets">
              @for (co of combat(); track co.slug) {
                <details
                  class="sheet"
                  [style.--span]="spanOf(co)"
                  [id]="'organigramme-' + co.slug"
                  [open]="wide() || isOpen(co.slug)"
                  (toggle)="sync(co.slug, $event)"
                >
                  <summary
                    class="sheet__head"
                    [attr.tabindex]="wide() ? -1 : null"
                    (click)="wide() && $event.preventDefault()"
                  >
                    <ng-container
                      *ngTemplateOutlet="
                        head;
                        context: {
                          slug: co.slug,
                          name: co.name,
                          count: co.memberCount,
                        }
                      "
                    />
                  </summary>
                  <div class="sheet__body">
                    <div class="org-row org-row--center org-row--linked">
                      @for (slot of co.command; track slot.key) {
                        <ng-container
                          *ngTemplateOutlet="slotTpl; context: { $implicit: slot, tier: 'command' }"
                        />
                      }
                    </div>
                    @if (co.unassignedLeaders.length) {
                      <div class="unassigned">
                        <p class="stick__title">Sans platoon assigné</p>
                        <div class="org-row">
                          @for (p of co.unassignedLeaders; track $index) {
                            <app-org-person
                              [person]="p"
                              label="Platoon Leader (PL)"
                              [maxMedals]="cardMedals()"
                              [highlighted]="isHighlighted(p)"
                            />
                          }
                        </div>
                      </div>
                    }
                    @if (co.platoons.length) {
                      <div class="platoons">
                        @for (pl of co.platoons; track pl.id) {
                          <div class="platoon">
                            <p class="platoon__name">{{ pl.name }}</p>
                            <div class="org-row org-row--stack">
                              <ng-container
                                *ngTemplateOutlet="slotTpl; context: { $implicit: pl.leader }"
                              />
                            </div>
                            <div class="stick">
                              <p class="stick__title stick__title--troopers">
                                Troopers
                                <span class="stick__count">({{ pl.members.length }})</span>
                              </p>
                              @for (p of pl.members; track $index) {
                                <app-org-person
                                  variant="line"
                                  [person]="p"
                                  [maxMedals]="lineMedals()"
                                  [highlighted]="isHighlighted(p)"
                                />
                              } @empty {
                                <p class="stick__empty">Aucun homme du rang.</p>
                              }
                            </div>
                          </div>
                        }
                      </div>
                    }
                  </div>
                </details>
              }
            </div>

            <!-- Camp Toccoa : sous les compagnies, hors de la hiérarchie (aucune liaison). -->
            @for (co of camps(); track co.slug) {
              <details
                class="sheet sheet--camp"
                [id]="'organigramme-' + co.slug"
                [open]="wide() || isOpen(co.slug)"
                (toggle)="sync(co.slug, $event)"
              >
                <summary
                  class="sheet__head"
                  [attr.tabindex]="wide() ? -1 : null"
                  (click)="wide() && $event.preventDefault()"
                >
                  <ng-container
                    *ngTemplateOutlet="
                      head;
                      context: { slug: co.slug, name: co.name, count: co.memberCount }
                    "
                  />
                </summary>
                <div class="sheet__body">
                  <div class="stick stick--grid">
                    <p class="stick__title">Recrues en formation</p>
                    @for (p of co.members; track $index) {
                      <app-org-person
                        variant="line"
                        [person]="p"
                        [maxMedals]="lineMedals()"
                        [highlighted]="isHighlighted(p)"
                      />
                    } @empty {
                      <p class="stick__empty">Aucune recrue embarquée.</p>
                    }
                  </div>
                </div>
              </details>
            }
          </div>

          <ul class="legend" aria-label="Légende">
            <li>
              <span class="legend__anon" aria-hidden="true">Confidentiel</span> Membre anonyme :
              jamais connecté au site, profil masqué ou consentement non donné.
            </li>
            <li>
              <span class="legend__stamp" aria-hidden="true">Siège libre</span>
              Poste vacant.
            </li>
            <li>
              <span class="legend__line" aria-hidden="true"></span> Sangle d'ouverture : hommes du
              rang classés par grade.
            </li>
            <li><span class="legend__lead" aria-hidden="true">Resp. - …</span> Chef de pôle.</li>
          </ul>
        }
      }
    </section>

    <app-member-preview />

    <ng-template #head let-slug="slug" let-name="name" let-count="count">
      @if (unitOf(slug)) {
        <img
          class="sheet__logo"
          [src]="'/logo/compagnies/' + slug + '-160.webp'"
          alt=""
          width="40"
          height="40"
          loading="lazy"
        />
      }
      <span class="sheet__title">
        <span class="sheet__name">{{ name }}</span>
        @if (unitOf(slug); as unit) {
          <span class="sheet__unit">{{ unit }}</span>
        }
      </span>
      <span class="sheet__count" [title]="'Effectif : ' + count"
        ><span class="sr-only">Effectif : </span>{{ count }}</span
      >
      @if (!wide()) {
        <app-icon class="sheet__chevron" name="chevron-down" [size]="18" />
      }
    </ng-template>

    <ng-template #slotTpl let-slot let-tier="tier">
      @for (h of slot.holders; track $index) {
        <app-org-person
          [tier]="tier ?? 'platoon'"
          [person]="h"
          [label]="slot.label"
          [maxMedals]="cardMedals()"
          [highlighted]="isHighlighted(h)"
        />
      } @empty {
        <app-org-person [tier]="tier ?? 'platoon'" [person]="null" [label]="slot.label" />
      }
    </ng-template>
  `,
  styles: `
    /* Thème « Nuit » : feuille de manifeste bleu nuit, réglure cyan, sangle jaune. */
    :host {
      --sheet: #111836;
      --sheet-edge: #2b3570;
      --field: rgb(232 236 255 / 0.06);
      --ink: #e8ecff;
      --ink-muted: #9aa3cc;
      --rule: rgb(92 225 230 / 0.2);
      --static: #f2b84b;
      --static-text: #f2b84b;
      --stamp: var(--olive-text);
      --stamp-blend: normal;
      --highlight: rgb(242 184 75 / 0.16);
      /* Sangle : fine et légèrement transparente, coins arrondis aux jonctions. */
      --wire-w: 2px;
      /* Mélangée au fond (et non transparente) : pas de surépaisseur là où deux segments se croisent. */
      --wire-color: color-mix(in srgb, var(--static) 70%, var(--bg));
      --wire: var(--wire-w) solid var(--wire-color);
      --wire-radius: 8px;
      /* Échelle de l'organigramme : liaisons et tailles par défaut des cases (lues par app-org-person). */
      --org-gap: var(--space-4);
      --org-fn-size: 0.6rem;
      --org-name-size: 0.9rem;
      --org-stamp-size: 0.66rem;
      --org-line-size: 0.85rem;
      --org-seat-size: 0.66rem;
      --org-rank-min: 3.6rem;
      --org-icon: 28px;
      --org-icon-line: 18px;
      --org-medal-w: 28px;
      /* Pleine largeur de la fenêtre, hors du conteneur de la page (le débordement horizontal du
         body est masqué, la barre de défilement ne crée donc pas de défilement latéral). */
      display: block;
      width: 100vw;
      margin: var(--space-7, 3rem) calc(50% - 50vw) 0;
      padding-inline: var(--gutter);
    }
    /* Thème « Jour » : formulaire réglementaire crème, encre brune, sangle kaki-or. */
    :host-context([data-theme='jour']) {
      --sheet: #e7dfc6;
      --sheet-edge: #b9a57c;
      --field: rgb(42 35 22 / 0.07);
      --ink: #2a2316;
      --ink-muted: #5e4f37;
      --rule: rgb(107 127 58 / 0.35);
      --static: #b8861f;
      --static-text: #7a4f0e;
      --stamp: #a3341f;
      --stamp-blend: multiply;
      --highlight: rgb(224 178 74 / 0.25);
    }

    .org__head {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-4);
      align-items: flex-end;
      justify-content: space-between;
      margin-bottom: var(--org-gap);
    }
    .org__eyebrow {
      margin: 0;
      font-family: var(--font-mono);
      font-size: 0.75rem;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--static);
    }
    .org__title {
      margin: 0;
      font-family: var(--font-stencil);
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    .org__tools {
      flex: 0 1 520px;
      min-width: min(100%, 280px);
    }
    /* Sur la même ligne que le champ de recherche. */
    .org__export {
      flex-shrink: 0;
      white-space: nowrap;
    }
    /* Petit écran : icône seule (le libellé reste lu par les lecteurs d'écran). */
    @media (max-width: 479px) {
      .org__export-label {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
    }
    /* Export PNG : pas d'animation d'ouverture figée à mi-course dans l'image. */
    :host(.is-exporting) .sheet__body {
      animation: none !important;
    }
    .org__search {
      display: grid;
      gap: var(--space-1);
    }
    .org__search-row {
      display: flex;
      gap: var(--space-2);
    }
    .org__search-row .input {
      flex: 1;
      min-width: 0;
    }
    .org__search-msg {
      margin: 0;
      color: var(--text-muted);
    }
    .org__notice {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      padding: var(--space-3) var(--space-4);
      border: 1px dashed var(--warning);
      background: var(--warning-soft);
      border-radius: var(--radius, 6px);
      font-size: 0.9rem;
    }

    /* ---------- Feuilles de manifeste ---------- */
    .airfield {
      display: grid;
      gap: var(--space-4);
    }
    .sheets {
      display: grid;
      gap: var(--space-4);
      position: relative;
      margin-left: var(--space-4);
      padding-left: var(--org-gap);
      border-left: var(--wire);
    }
    .sheets > .sheet {
      position: relative;
    }
    /* Liaisons tracées hors de la feuille, sur le fond de page. */
    .sheets > .sheet::before,
    .sheets > .sheet::after,
    .sheet--hq::after {
      --wire-color: color-mix(in srgb, var(--static) 70%, var(--bg));
      --wire: var(--wire-w) solid var(--wire-color);
    }
    /* Liaison entre le tronc et chaque feuille. */
    .sheets > .sheet::before {
      content: '';
      position: absolute;
      left: calc(-1 * var(--org-gap));
      top: 30px;
      width: var(--org-gap);
      border-top: var(--wire);
    }
    .sheet {
      container: sheet / inline-size;
      margin-bottom: var(--space-2);
      --wire-color: color-mix(in srgb, var(--static) 70%, var(--sheet));
      --wire: var(--wire-w) solid var(--wire-color);
      scroll-margin-top: calc(var(--header-h) + var(--space-4));
      background: var(--sheet);
      color: var(--ink);
      border: 1px solid var(--sheet-edge);
      border-top: 6px solid var(--static);
      box-shadow: 0 6px 16px rgb(0 0 0 / 0.35);
    }
    .sheet__head {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      margin: 0 var(--space-3);
      padding: var(--space-2) 2px;
      border-bottom: 2px solid transparent;
      cursor: pointer;
      list-style: none;
      color: var(--ink);
    }
    .sheet[open] > .sheet__head {
      border-bottom-color: var(--ink);
    }
    .sheet__head::-webkit-details-marker {
      display: none;
    }
    .sheet__head:focus-visible {
      outline: 2px solid var(--gold);
      outline-offset: 2px;
    }
    .sheet__logo {
      width: 30px;
      height: 30px;
      object-fit: contain;
      flex-shrink: 0;
    }
    .sheet__title {
      display: grid;
      flex: 1;
      min-width: 0;
    }
    .sheet__name {
      font-family: var(--font-stencil);
      font-weight: 700;
      font-size: 1.05rem;
      line-height: 1.1;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      overflow-wrap: anywhere;
    }
    .sheet__unit {
      font-family: var(--font-mono);
      font-size: 0.62rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--ink-muted);
    }
    .sheet__count {
      font-family: var(--font-stencil);
      font-weight: 700;
      font-size: 0.85rem;
      letter-spacing: 0.04em;
      white-space: nowrap;
    }
    .sheet__chevron {
      transition: transform 0.2s ease;
    }
    .sheet[open] > .sheet__head .sheet__chevron {
      transform: rotate(180deg);
    }
    .sheet__body {
      display: grid;
      gap: var(--org-gap);
      /* Respiration entre l'en-tête, le contenu et le bas de la fiche. */
      padding: var(--space-3) 0 var(--space-4);
    }
    .sheet[open] > .sheet__body {
      animation: unfold 0.25s ease-out;
    }
    @keyframes unfold {
      from {
        opacity: 0;
        transform: translateY(-6px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .sheet[open] > .sheet__body {
        animation: none;
      }
      .sheet__chevron {
        transition: none;
      }
    }

    /* ---------- Rangées de cases ---------- */
    .org-row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
    }
    .org-row--center {
      justify-content: center;
    }
    .org-row > app-org-person {
      flex: 0 1 240px;
      min-width: min(200px, 100%);
    }
    .org-row--stack > app-org-person {
      flex: 1 1 100%;
    }
    /* Commandement de compagnie (CO, XO) relié par la sangle : empilé, ou côte à côte quand la
       feuille est assez large (hors desktop, où les compagnies sont en colonnes étroites). */
    .org-row--linked {
      flex-direction: column;
      align-items: center;
      gap: var(--org-gap);
    }
    .org-row--linked > app-org-person {
      position: relative;
      flex: none;
      width: min(280px, 100%);
    }
    .org-row--linked > app-org-person + app-org-person::before {
      content: '';
      position: absolute;
      left: calc(50% - var(--wire-w) / 2);
      top: calc(-1 * var(--org-gap));
      height: var(--org-gap);
      border-left: var(--wire);
    }
    @media (max-width: 1023px) {
      @container sheet (min-width: 520px) {
        .org-row--linked {
          flex-direction: row;
          align-items: stretch;
        }
        .org-row--linked > app-org-person {
          flex: 0 1 240px;
          width: auto;
        }
        .org-row--linked > app-org-person + app-org-person::before {
          left: calc(-1 * var(--org-gap));
          top: calc(50% - var(--wire-w) / 2);
          width: var(--org-gap);
          height: 0;
          border-left: 0;
          border-top: var(--wire);
        }
      }
    }
    /* État-major : Col., puis Lt.Col., puis les autres, reliés par la sangle. */
    .chain {
      display: grid;
    }
    .chain > .org-row + .org-row,
    .unassigned {
      position: relative;
      padding-top: var(--org-gap);
    }
    .chain > .org-row + .org-row::before,
    .unassigned::before {
      content: '';
      position: absolute;
      left: calc(50% - var(--wire-w) / 2);
      top: 0;
      height: var(--org-gap);
      border-left: var(--wire);
    }

    /* ---------- Platoons (sticks) ---------- */
    /* Platoons côte à côte, sans aucun défilement : ils se partagent la largeur de la compagnie et
       leur contenu est réduit (variables lues par app-org-person). */
    .platoons {
      position: relative;
      display: flex;
      justify-content: center;
      /* --org-slack : rallonge posée par alignBands() pour aligner les platoons entre compagnies. */
      padding-top: calc(var(--org-gap) + var(--org-slack, 0px));
    }
    /* Descente du commandement vers la barre des platoons. */
    .platoons::before {
      content: '';
      position: absolute;
      left: calc(50% - var(--wire-w) / 2);
      top: 0;
      height: calc(var(--org-gap) + var(--org-slack, 0px));
      border-left: var(--wire);
    }
    /* Nœud au départ de la descente. */
    .platoons::after,
    .sheet--hq::before {
      content: '';
      position: absolute;
      left: calc(50% - 3.5px);
      top: -3.5px;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--static);
    }
    .sheet--hq::before {
      display: none;
    }
    .platoon {
      position: relative;
      flex: 1 1 0;
      min-width: 0;
      max-width: 320px;
      padding: var(--org-gap) 3px 0;
      container: platoon / inline-size;
    }
    /* Taille réduite dans les platoons et dans une colonne étroite (desktop, compagnie à 1 platoon). */
    .platoon,
    .stick--grid {
      --org-pad: 5px;
      --org-fn-size: 0.55rem;
      --org-name-size: 0.8rem;
      --org-stamp-size: 0.58rem;
      --org-line-size: 0.78rem;
      --org-seat-size: 0.58rem;
      --org-rank-min: 0;
      --org-icon: 22px;
      --org-icon-line: 15px;
      --org-medal-w: 20px;
    }
    /* Platoon très étroit (beaucoup de platoons, petit écran) : encore un cran plus petit. */
    @container sheet (max-width: 300px) {
      .sheet__body {
        --org-pad: 5px;
        --org-fn-size: 0.55rem;
        --org-name-size: 0.78rem;
        --org-stamp-size: 0.58rem;
        --org-icon: 20px;
        --org-medal-w: 20px;
      }
      .sheet__name {
        font-size: 0.9rem;
      }
    }
    @container platoon (max-width: 120px) {
      .platoon__name {
        font-size: 0.66rem;
      }
      .platoon > *,
      .stick {
        /* Plancher de lisibilité : on retire les pôles plutôt que de réduire encore le texte. */
        --org-pad: 3px;
        --org-fn-size: 0.5rem;
        --org-name-size: 0.7rem;
        --org-stamp-size: 0.52rem;
        --org-line-size: 0.7rem;
        --org-seat-size: 0.52rem;
        --org-icon: 16px;
        --org-icon-line: 13px;
        --org-poles: none;
        --org-medal-w: 15px;
      }
    }
    /* Barre horizontale commune et descente vers chaque platoon. */
    .platoon::before,
    .platoon::after {
      content: '';
      position: absolute;
      top: 0;
    }
    .platoon::before {
      left: calc(50% - var(--wire-w) / 2);
      height: var(--org-gap);
      border-left: var(--wire);
    }
    .platoon::after {
      left: 0;
      right: 0;
      border-top: var(--wire);
    }
    /* Extrémités de la barre : coude arrondi qui remplace la descente droite. */
    .platoon:first-child:not(:only-child)::before,
    .platoon:last-child:not(:only-child)::before {
      display: none;
    }
    .platoon:first-child::after {
      left: calc(50% - var(--wire-w) / 2);
      height: var(--org-gap);
      border-left: var(--wire);
      border-top-left-radius: var(--wire-radius);
    }
    .platoon:last-child::after {
      right: calc(50% - var(--wire-w) / 2);
      height: var(--org-gap);
      border-right: var(--wire);
      border-top-right-radius: var(--wire-radius);
    }
    .platoon:only-child::after {
      display: none;
    }
    .platoon__name {
      margin: 0 0 var(--space-2);
      font-family: var(--font-stencil);
      font-weight: 700;
      font-size: 0.85rem;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      text-align: center;
      color: var(--ink);
    }

    /* ---------- Stick : sièges le long de la sangle ---------- */
    .stick {
      margin-top: var(--space-3);
      padding: var(--space-1) 0 var(--space-2);
      border-top: 1px solid var(--sheet-edge);
    }
    .stick > app-org-person {
      margin-left: 22px;
    }
    .platoon .stick > app-org-person {
      margin-left: 16px;
      /* La ligne remplit la hauteur imposée par l'alignement des sièges. */
      display: grid;
    }
    /* Sangle d'ouverture automatique : segment continu le long de chaque siège. */
    .stick > app-org-person::after {
      content: '';
      position: absolute;
      left: -14px;
      top: 0;
      bottom: 0;
      width: var(--wire-w);
      background: var(--wire-color);
    }
    .stick--grid {
      /* En grille, le zébrage formerait un damier : toutes les lignes en fond léger. */
      --org-line-bg: var(--field);
      --org-zebra: var(--field);
      row-gap: 3px;
      margin-top: 0;
      border-top: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
      column-gap: var(--org-gap);
    }
    .stick__title {
      grid-column: 1 / -1;
      margin: 0 0 var(--space-2);
      font-family: var(--font-mono);
      font-size: 0.72rem;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--ink);
    }
    /* Intitulé des hommes du rang d'un platoon, aligné sur les sièges (après la sangle). */
    .stick__title--troopers {
      margin: var(--space-1) 0 var(--space-1) 16px;
      font-size: max(var(--org-fn-size), 0.58rem);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    /* ---------- État-major et Camp Toccoa : feuilles centrées, de largeur limitée ---------- */
    /* Centrage par la grille (.airfield) et non par des marges « auto » : l'export PNG fige les
       styles calculés, des marges auto y deviendraient des pixels mesurés à l'écran. */
    .sheet--hq,
    .sheet--camp {
      justify-self: center;
      width: min(100%, 960px);
    }
    .sheet--hq {
      width: min(100%, 640px);
    }
    /* Camp Toccoa : sous les compagnies, hors hiérarchie. */
    .sheet--camp {
      margin-block: var(--space-6, 2rem) var(--space-2);
    }
    /* Recrues en grille : les lignes se répartissent sur plusieurs colonnes. */
    .sheet--camp .stick--grid {
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
      padding-inline: var(--space-3);
    }
    .stick__count {
      font-weight: 500;
      color: var(--ink-muted);
    }
    .unassigned > .stick__title {
      color: var(--ink-muted);
      text-align: center;
    }
    .stick__empty {
      margin: 0;
      padding: var(--space-2);
      font-size: 0.85rem;
      font-style: italic;
      color: var(--ink-muted);
    }

    /* ---------- Légende ---------- */
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3) var(--space-6, 2rem);
      margin: var(--org-gap) 0 0;
      padding: 0;
      list-style: none;
      font-size: 0.85rem;
      color: var(--text-muted);
    }
    .legend li {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
    .legend__anon {
      font-family: var(--font-mono);
      font-size: 0.72rem;
      text-transform: uppercase;
      border-bottom: 1px dotted currentColor;
      white-space: nowrap;
    }
    .legend__stamp {
      padding: 0 6px;
      border: 2px solid var(--static);
      color: var(--static);
      font-family: var(--font-stencil);
      font-weight: 700;
      font-size: 0.72rem;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      transform: rotate(-6deg);
      white-space: nowrap;
    }
    .legend__line {
      width: 26px;
      height: var(--wire-w);
      background: var(--wire-color);
      flex-shrink: 0;
    }
    .legend__lead {
      padding: 1px 6px;
      background: var(--text);
      color: var(--bg);
      font-family: var(--font-mono);
      font-size: 0.68rem;
      font-weight: 600;
      white-space: nowrap;
    }

    /* ---------- Desktop : tout le manifeste d'un coup, compagnies en colonnes ---------- */
    @media (min-width: 1024px) {
      .airfield {
        gap: 0;
      }
      .sheet--hq {
        position: relative;
        margin-bottom: var(--org-gap);
      }
      .sheet--hq::before {
        display: block;
        top: calc(100% - 3.5px);
        z-index: 1;
      }
      /* Descente de l'État-major vers la barre des compagnies. */
      .sheet--hq::after {
        content: '';
        position: absolute;
        left: calc(50% - var(--wire-w) / 2);
        top: 100%;
        height: var(--org-gap);
        border-left: var(--wire);
      }
      /* Compagnies en colonnes, largeur proportionnelle au nombre de platoons (--span). */
      .sheets {
        display: flex;
        align-items: flex-start;
        margin-left: 0;
        padding: var(--org-gap) 0 0;
        border-left: 0;
      }
      .sheets > .sheet {
        flex: var(--span, 1) 1 0;
        min-width: 0;
      }
      /* Barre horizontale commune, puis descente vers chaque compagnie. */
      .sheets > .sheet::before,
      .sheets > .sheet::after {
        content: '';
        position: absolute;
        top: calc(-1 * var(--org-gap) - 6px);
      }
      .sheets > .sheet::before {
        left: calc(50% - var(--wire-w) / 2);
        width: 0;
        height: var(--org-gap);
        border-top: 0;
        border-left: var(--wire);
      }
      .sheets > .sheet::after {
        left: calc(-0.5 * var(--space-4));
        right: calc(-0.5 * var(--space-4));
        border-top: var(--wire);
      }
      .sheets > .sheet:first-child:not(:only-child)::before,
      .sheets > .sheet:last-child:not(:only-child)::before {
        display: none;
      }
      .sheets > .sheet:first-child::after {
        left: calc(50% - var(--wire-w) / 2);
        height: var(--org-gap);
        border-left: var(--wire);
        border-top-left-radius: var(--wire-radius);
      }
      .sheets > .sheet:last-child::after {
        right: calc(50% - var(--wire-w) / 2);
        height: var(--org-gap);
        border-right: var(--wire);
        border-top-right-radius: var(--wire-radius);
      }
      .sheets > .sheet:only-child::after {
        display: none;
      }
      .sheet__head {
        cursor: default;
        flex-wrap: wrap;
        row-gap: var(--space-1);
      }
      .sheets .org-row > app-org-person {
        flex: 1 1 100%;
        min-width: 0;
      }
      .sheets .org-row {
        gap: var(--space-3);
      }
      .sheets .org-row--linked {
        gap: var(--org-gap);
      }
      .sheets .org-row--linked > app-org-person {
        flex: none;
        width: 100%;
      }
    }

    @media (max-width: 599px) {
      .sheets {
        margin-left: var(--space-2);
        padding-left: var(--space-3);
      }
      .sheets > .sheet::before {
        left: calc(-1 * var(--space-3));
        width: var(--space-3);
      }
      .sheet__count,
      .sheet__unit {
        display: none;
      }
    }
  `,
})
export class OrgChartComponent {
  private readonly api = inject(Api);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly toast = inject(ToastService);
  /** Éléments dont la hauteur a été imposée par alignBands(), remis à zéro avant chaque passe. */
  private aligned: HTMLElement[] = [];

  protected readonly staffSlug = STAFF_SLUG;
  protected readonly chart = signal<OrgChart | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  /** Feuilles ouvertes : l'État-major par défaut. */
  private readonly opened = signal<ReadonlySet<string>>(new Set([STAFF_SLUG]));
  private readonly highlightedId = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly exporting = signal(false);
  protected readonly searchMessage = signal('');

  /** Nombre de médailles affichées avant « +X », selon la largeur de l'écran. */
  private readonly width = signal<'s' | 'm' | 'l'>('s');
  protected readonly cardMedals = computed(() => ({ s: 3, m: 4, l: 4 })[this.width()]);
  protected readonly lineMedals = computed(() => ({ s: 2, m: 4, l: 3 })[this.width()]);
  /** Desktop (1024 px et plus) : tout l'organigramme ouvert, compagnies en colonnes, sans repli. */
  protected readonly wide = computed(() => this.width() === 'l');

  protected readonly staffCount = computed(() => {
    const s = this.chart()?.staff;
    return s ? s.slots.reduce((n, slot) => n + slot.holders.length, 0) + s.others.length : 0;
  });

  /** Compagnies de combat, reliées à l'État-major par la sangle. */
  protected readonly combat = computed(
    () => this.chart()?.companies.filter((c) => !c.recruits) ?? [],
  );
  /** Camp Toccoa : affiché à part, sous les compagnies, sans liaison. */
  protected readonly camps = computed(
    () => this.chart()?.companies.filter((c) => c.recruits) ?? [],
  );

  /** Membres nommés (les anonymes ne sont pas recherchables) et leur feuille. */
  protected readonly index = computed(() => {
    const c = this.chart();
    if (!c) return [];
    const out: { id: string; name: string; folder: string }[] = [];
    const add = (folder: string, people: OrgPerson[]) => {
      for (const p of people)
        if (p.id && p.displayName) out.push({ id: p.id, name: p.displayName, folder });
    };
    add(STAFF_SLUG, [...c.staff.slots.flatMap((s) => s.holders), ...c.staff.others]);
    for (const co of c.companies) {
      add(co.slug, [
        ...co.command.flatMap((s) => s.holders),
        ...co.unassignedLeaders,
        ...co.platoons.flatMap((p) => [...p.leader.holders, ...p.members]),
        ...co.members,
      ]);
    }
    return out;
  });

  constructor() {
    if (this.browser) {
      this.watchWidth();
      this.watchLayout();
    }
    void this.load();
  }

  /** Réaligne les rangées à chaque changement de taille (chargement, polices, images, fenêtre). */
  private watchLayout() {
    const host = this.host.nativeElement;
    let frame = 0;
    // Hors du rappel de l'observateur : évite les boucles « ResizeObserver loop ».
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => this.alignBands());
    });
    ro.observe(host);
    inject(DestroyRef).onDestroy(() => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    });
  }

  /**
   * Desktop : aligne d'une compagnie à l'autre les en-têtes, le départ des platoons, les noms de
   * platoon, les PL puis chaque siège (même rang = même hauteur). Les feuilles étant des
   * `<details>` imbriqués, un subgrid CSS n'est pas possible : on mesure, puis on égalise.
   */
  private alignBands() {
    const root = this.host.nativeElement;
    for (const el of this.aligned) {
      el.style.minHeight = '';
      el.style.removeProperty('--org-slack');
    }
    this.aligned = [];
    if (!this.wide()) return;

    const sheets = Array.from(root.querySelectorAll<HTMLElement>('.sheets > .sheet'));
    const q = (sel: string) =>
      sheets.flatMap((s) => Array.from(s.querySelectorAll<HTMLElement>(sel)));
    const equalize = (els: HTMLElement[]) => {
      if (els.length < 2) return;
      const h = Math.max(...els.map((e) => e.getBoundingClientRect().height));
      for (const e of els) e.style.minHeight = `${h}px`;
      this.aligned.push(...els);
    };

    equalize(q(':scope > .sheet__head'));

    // Départ des platoons : la différence de hauteur au-dessus (commandement, PL sans platoon)
    // rallonge la descente de la sangle plutôt que de laisser un vide.
    const platoons = q('.platoons');
    if (platoons.length > 1) {
      const tops = platoons.map((p) => p.getBoundingClientRect().top);
      const max = Math.max(...tops);
      platoons.forEach((p, i) => p.style.setProperty('--org-slack', `${max - tops[i]}px`));
      this.aligned.push(...platoons);
    }

    equalize(q('.platoon__name'));
    equalize(q('.platoon > .org-row--stack'));
    const sticks = q('.platoon > .stick').map((s) =>
      Array.from(s.querySelectorAll<HTMLElement>(':scope > app-org-person')),
    );
    const seats = Math.max(0, ...sticks.map((s) => s.length));
    for (let j = 0; j < seats; j++) equalize(sticks.flatMap((s) => (s[j] ? [s[j]] : [])));
  }

  private watchWidth() {
    const m = window.matchMedia('(min-width: 600px)');
    const l = window.matchMedia('(min-width: 1024px)');
    const update = () => this.width.set(l.matches ? 'l' : m.matches ? 'm' : 's');
    update();
    m.addEventListener('change', update);
    l.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => {
      m.removeEventListener('change', update);
      l.removeEventListener('change', update);
    });
  }

  private async load() {
    try {
      this.chart.set(await this.api.get<OrgChart>('/org-chart'));
      this.state.set('ready');
      this.openFromHash();
    } catch {
      this.state.set('error');
    }
  }

  /** Lien direct `/communaute#organigramme-<slug>` : ouvre la feuille et la montre. */
  private openFromHash() {
    if (!this.browser || !location.hash.startsWith(HASH_PREFIX)) return;
    const slug = decodeURIComponent(location.hash.slice(HASH_PREFIX.length));
    if (slug !== STAFF_SLUG && !this.chart()?.companies.some((c) => c.slug === slug)) return;
    this.setOpen(slug, true);
    this.scrollTo(`organigramme-${slug}`, 'start');
  }

  /** Désignation officielle (« Dog Company »…) ; sa présence indique aussi qu'un logo existe. */
  protected unitOf(slug: string) {
    return UNITS.get(slug) ?? null;
  }

  /** Largeur relative d'une compagnie (desktop) : son nombre de platoons, au moins 1. */
  protected spanOf(co: OrgChart['companies'][number]) {
    return co.recruits ? 1 : Math.max(1, co.platoons.length);
  }

  protected isOpen(slug: string) {
    return this.opened().has(slug);
  }

  protected isHighlighted(p: OrgPerson) {
    return !!p.id && p.id === this.highlightedId();
  }

  protected sync(slug: string, event: Event) {
    if (this.wide()) return;
    this.setOpen(slug, (event.target as HTMLDetailsElement).open);
  }

  private setOpen(slug: string, open: boolean) {
    if (this.isOpen(slug) === open) return;
    this.opened.update((s) => {
      const next = new Set(s);
      if (open) next.add(slug);
      else next.delete(slug);
      return next;
    });
  }

  /**
   * Télécharge l'organigramme en PNG (html-to-image, chargé à la demande). Toutes les feuilles sont
   * ouvertes le temps de la capture ; recherche et bouton d'export sont exclus de l'image.
   */
  protected async exportPng() {
    const section = this.host.nativeElement.querySelector<HTMLElement>('.org');
    if (!this.browser || !section || this.exporting()) return;
    this.exporting.set(true);
    const opened = this.opened();
    try {
      const c = this.chart();
      if (c) this.opened.set(new Set([STAFF_SLUG, ...c.companies.map((co) => co.slug)]));
      // Rendu des feuilles ouvertes, puis réalignement des rangées (alignBands, au frame suivant).
      await new Promise((r) => setTimeout(r, 120));
      const { toBlob } = await import('html-to-image');
      const pad = 32;
      const blob = await toBlob(section, {
        pixelRatio: 2,
        backgroundColor: getComputedStyle(document.body).backgroundColor,
        width: section.offsetWidth + 2 * pad,
        height: section.offsetHeight + 2 * pad,
        style: { margin: '0', padding: `${pad}px`, boxSizing: 'content-box' },
        filter: (n) => !(n instanceof HTMLElement && 'exportIgnore' in n.dataset),
      });
      if (!blob) throw new Error('empty');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `organigramme-501e-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      this.toast.error("L'export de l'organigramme a échoué.", () => void this.exportPng());
    } finally {
      this.opened.set(opened);
      this.exporting.set(false);
    }
  }

  protected find(event: Event) {
    event.preventDefault();
    const q = normalize(this.query());
    if (q.length < 2) {
      this.searchMessage.set('Saisissez au moins 2 lettres.');
      return;
    }
    const all = this.index();
    const hit =
      all.find((n) => normalize(n.name) === q) ?? all.find((n) => normalize(n.name).includes(q));
    if (!hit) {
      this.searchMessage.set(
        'Aucun soldat trouvé. Les membres anonymes ne sont pas recherchables.',
      );
      return;
    }
    this.searchMessage.set('');
    this.setOpen(hit.folder, true);
    this.highlightedId.set(hit.id);
    this.scrollTo(`org-p-${hit.id}`, 'center');
    setTimeout(() => {
      if (this.highlightedId() === hit.id) this.highlightedId.set(null);
    }, 3000);
  }

  private scrollTo(id: string, block: ScrollLogicalPosition) {
    if (!this.browser) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Après le rendu de la feuille ouverte.
    setTimeout(
      () =>
        document
          .getElementById(id)
          ?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block }),
      30,
    );
  }
}
