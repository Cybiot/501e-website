import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { TPipe } from '../../core/i18n';
import { EventOutcome, EventSummary, outcomeOf } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

/**
 * Briques de mise en valeur des campagnes pour les visiteurs : avancement et bilan calculés
 * à partir des events, bandeau explicatif, bilan victoires/égalités/défaites, appel à rejoindre.
 */

/** Poids de chaque conclusion dans le rapport de force (de +2 à −2). */
const OUTCOME_WEIGHT: Record<EventOutcome, number> = {
  major_victory: 2,
  minor_victory: 1,
  draw: 0,
  minor_defeat: -1,
  major_defeat: -2,
};

export interface CampaignProgress {
  total: number;
  /** Events dont la date est passée (le jour même, l'event est encore « à venir »). */
  played: number;
  /** Prochain event de la campagne, s'il y en a un de programmé. */
  next: EventSummary | null;
  victories: number;
  draws: number;
  defeats: number;
  /** Events dont la conclusion est renseignée. */
  decided: number;
  /** Rapport de force normalisé, de −1 (tout perdu largement) à +1 (tout gagné largement). */
  balance: number;
}

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export function campaignProgress(events: readonly EventSummary[], today = startOfToday()): CampaignProgress {
  const upcoming = events
    .filter((e) => new Date(e.startsAt).getTime() >= today)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const outcomes = events.map((e) => e.outcome).filter((o): o is EventOutcome => o !== null);
  const score = outcomes.reduce((sum, o) => sum + OUTCOME_WEIGHT[o], 0);
  return {
    total: events.length,
    played: events.length - upcoming.length,
    next: upcoming[0] ?? null,
    victories: outcomes.filter((o) => OUTCOME_WEIGHT[o] > 0).length,
    draws: outcomes.filter((o) => o === 'draw').length,
    defeats: outcomes.filter((o) => OUTCOME_WEIGHT[o] < 0).length,
    decided: outcomes.length,
    balance: outcomes.length ? score / (2 * outcomes.length) : 0,
  };
}

/** « aujourd'hui », « demain », « dans 5 jours ». */
export function daysUntil(iso: string, today = startOfToday()) {
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  const days = Math.round((d.getTime() - today) / 86_400_000);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return 'demain';
  return `dans ${days} jours`;
}

/** Bandeau « C'est quoi une campagne ? » pour qui ne connaît pas la 501e. */
@Component({
  selector: 'app-campaign-explainer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    <section class="cx" aria-labelledby="cx-title">
      <h2 id="cx-title" class="cx__title"><app-icon name="info" [size]="18" /> C'est quoi une campagne ?</h2>
      <ol class="cx__list">
        @for (item of items; track item.title) {
          <li>
            <span class="cx__icon" aria-hidden="true"><app-icon [name]="item.icon" [size]="20" /></span>
            <span>
              <strong>{{ item.title }}</strong>
              <span class="cx__text">{{ item.text }}</span>
            </span>
          </li>
        }
      </ol>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    .cx {
      padding: var(--space-5);
      border-radius: var(--radius-lg);
      border: 1px solid rgb(var(--gold-rgb) / 0.35);
      background:
        radial-gradient(ellipse at 0% 0%, rgb(var(--gold-rgb) / 0.12), transparent 60%),
        var(--surface-1);
    }
    .cx__title {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      font-size: var(--fs-lg);
      margin: 0 0 var(--space-4);
    }
    .cx__list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--space-4);
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    }
    .cx__list li {
      display: flex;
      gap: var(--space-3);
      align-items: flex-start;
    }
    .cx__icon {
      flex-shrink: 0;
      width: 40px;
      height: 40px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: rgb(var(--gold-rgb) / 0.15);
      color: var(--gold-text);
    }
    .cx__text {
      display: block;
      color: var(--text-muted);
      font-size: var(--fs-sm);
      margin-top: 2px;
    }
  `,
})
export class CampaignExplainerComponent {
  protected readonly items = [
    {
      icon: 'globe',
      title: 'Plusieurs communautés',
      text: "Des escouades de toute la scène francophone de Squad 44 s'affrontent, chacune dans son camp.",
    },
    {
      icon: 'list',
      title: 'Des opérations liées',
      text: "Une suite de parties sur plusieurs semaines, qui suivent un fil et une carte d'opérations.",
    },
    {
      icon: 'target',
      title: 'Chaque résultat compte',
      text: 'Victoire ou défaite, chaque partie fait bouger le front et pèse sur la suite de la campagne.',
    },
  ];
}

/** Libellé du rapport de force. */
export function leanLabel(balance: number) {
  if (balance >= 0.5) return 'Nette domination de la 501e';
  if (balance > 0.1) return 'Avantage 501e';
  if (balance <= -0.5) return 'Nette domination adverse';
  if (balance < -0.1) return 'Avantage adverse';
  return 'Front équilibré';
}

/** Dénouement d'une campagne terminée, d'après son rapport de force (null : aucun résultat). */
export function campaignVerdict(p: CampaignProgress): { label: string; color: string } | null {
  if (!p.decided) return null;
  if (p.balance > 0.1) return { label: 'Victoire 501e', color: '#15803d' };
  if (p.balance < -0.1) return { label: 'Défaite', color: '#991b1b' };
  return { label: 'Match nul', color: '#6b7280' };
}

/**
 * Jauge du rapport de force, de « Adversaires » à « 501e ».
 * `compact` : version fine pour les cartes, lisible sur un visuel sombre.
 */
@Component({
  selector: 'app-campaign-gauge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.cg--compact]': 'compact()' },
  template: `
    <div
      class="cg__bar"
      role="meter"
      aria-label="Rapport de force"
      aria-valuemin="-100"
      aria-valuemax="100"
      [attr.aria-valuenow]="round(balance() * 100)"
      [attr.aria-valuetext]="lean()"
    >
      <span class="cg__marker" [style.left.%]="50 + balance() * 50"></span>
    </div>
    <div class="cg__legend small">
      <span>Adversaires</span>
      <strong class="cg__lean">{{ lean() }}</strong>
      <span>501e</span>
    </div>
  `,
  styles: `
    :host {
      display: block;
      color: var(--text-muted);
    }
    .cg__bar {
      position: relative;
      height: 10px;
      border-radius: 999px;
      background: linear-gradient(90deg, #991b1b, #f87171 30%, #c4c8ce 50%, #4ade80 70%, #15803d);
    }
    .cg__marker {
      position: absolute;
      top: 50%;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: var(--gold);
      border: 3px solid var(--bg);
      transform: translate(-50%, -50%);
      box-shadow: 0 0 0 1px var(--gold);
    }
    .cg__legend {
      display: flex;
      justify-content: space-between;
      gap: var(--space-2);
      margin-top: var(--space-2);
    }
    .cg__lean {
      color: var(--text);
      text-align: center;
    }
    :host(.cg--compact) {
      color: rgb(255 255 255 / 0.75);
    }
    :host(.cg--compact) .cg__bar {
      height: 6px;
    }
    :host(.cg--compact) .cg__marker {
      width: 14px;
      height: 14px;
      border-width: 2px;
      border-color: #111;
    }
    :host(.cg--compact) .cg__legend {
      margin-top: var(--space-1);
      font-size: var(--fs-xs);
    }
    :host(.cg--compact) .cg__lean {
      color: #fff;
    }
  `,
})
export class CampaignGaugeComponent {
  readonly balance = input.required<number>();
  readonly compact = input(false);
  protected readonly round = Math.round;
  protected readonly lean = computed(() => leanLabel(this.balance()));
}

/** Bilan d'une campagne : victoires / égalités / défaites et jauge du rapport de force. */
@Component({
  selector: 'app-campaign-record',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CampaignGaugeComponent],
  template: `
    @let p = progress();
    <div class="cr">
      <dl class="cr__counts">
        <div class="cr__count cr__count--win"><dt>Victoires</dt><dd>{{ p.victories }}</dd></div>
        <div class="cr__count cr__count--draw"><dt>Égalités</dt><dd>{{ p.draws }}</dd></div>
        <div class="cr__count cr__count--loss"><dt>Défaites</dt><dd>{{ p.defeats }}</dd></div>
      </dl>
      @if (p.decided) {
        <app-campaign-gauge class="cr__gauge" [balance]="p.balance" />
      } @else {
        <p class="small muted cr__empty">Aucun résultat pour le moment : tout reste à jouer.</p>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .cr__counts {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-2);
      margin: 0;
    }
    .cr__count {
      padding: var(--space-2) var(--space-3);
      border-radius: var(--radius);
      background: var(--surface-2);
      border-top: 3px solid var(--tone);
      text-align: center;
    }
    .cr__count--win {
      --tone: #4ade80;
    }
    .cr__count--draw {
      --tone: #c4c8ce;
    }
    .cr__count--loss {
      --tone: #f87171;
    }
    .cr__count dt {
      font-size: var(--fs-xs);
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .cr__count dd {
      margin: 0;
      font-family: var(--font-mono);
      font-size: var(--fs-2xl);
      font-weight: 700;
      line-height: 1.2;
    }
    .cr__gauge {
      margin-top: var(--space-4);
    }
    .cr__empty {
      margin: var(--space-3) 0 0;
    }
  `,
})
export class CampaignRecordComponent {
  readonly progress = input.required<CampaignProgress>();
}

/**
 * Frise de la campagne : une pastille par opération, colorée selon le résultat ;
 * la prochaine opération est mise en avant, les suivantes restent en pointillés.
 */
@Component({
  selector: 'app-campaign-steps',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="cs" aria-label="Opérations de la campagne">
      @for (e of events(); track e.id; let i = $index) {
        @let o = outcomeOf(e.outcome);
        <li
          class="cs__step"
          [class.cs__step--done]="!!o"
          [class.cs__step--next]="e.id === nextId()"
          [style.--outcome]="o?.color"
          [attr.title]="'Opération ' + (i + 1) + ' : ' + e.name + (o ? ' · ' + o.label : '')"
        >
          <span aria-hidden="true">{{ i + 1 }}</span>
          <span class="sr-only">
            Opération {{ i + 1 }}, {{ e.name }} :
            {{ o ? o.label : e.id === nextId() ? 'prochaine opération' : 'à venir ou sans résultat' }}
          </span>
        </li>
      }
    </ol>
  `,
  styles: `
    :host {
      display: block;
    }
    .cs {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .cs__step {
      position: relative;
      width: 26px;
      height: 26px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      border: 2px dashed rgb(255 255 255 / 0.55);
      color: rgb(255 255 255 / 0.85);
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      font-weight: 700;
    }
    /* Trait entre deux pastilles. */
    .cs__step:not(:last-child)::after {
      content: '';
      position: absolute;
      left: 100%;
      top: 50%;
      width: 6px;
      border-top: 2px solid rgb(255 255 255 / 0.35);
    }
    .cs__step--done {
      border: 2px solid rgb(0 0 0 / 0.35);
      background: var(--outcome);
      color: #fff;
      text-shadow: 0 1px 2px rgb(0 0 0 / 0.6);
    }
    .cs__step--next {
      border: 2px solid var(--gold);
      background: var(--gold);
      color: #1b1f14;
      animation: cs-pulse 2s var(--ease) infinite;
    }
    @keyframes cs-pulse {
      0%,
      100% {
        box-shadow: 0 0 0 0 rgb(var(--gold-rgb) / 0.6);
      }
      50% {
        box-shadow: 0 0 0 7px rgb(var(--gold-rgb) / 0);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .cs__step--next {
        animation: none;
      }
    }
  `,
})
export class CampaignStepsComponent {
  /** Events de la campagne, dans l'ordre de la campagne. */
  readonly events = input.required<readonly EventSummary[]>();
  readonly nextId = input<string | null>(null);
  protected readonly outcomeOf = outcomeOf;
}

/** Délai avant une date, au format court : « dans 2 j 14 h », « demain à 21 h », « ce soir à 21 h ». */
export function countdownLabel(iso: string, now = Date.now()) {
  const at = new Date(iso);
  const diff = at.getTime() - now;
  const hour = `${at.getHours()} h${at.getMinutes() ? String(at.getMinutes()).padStart(2, '0') : ''}`;
  if (diff <= 0) return { text: 'En cours', soon: true };
  const today = new Date(now);
  const sameDay = (d: Date) =>
    d.getFullYear() === at.getFullYear() && d.getMonth() === at.getMonth() && d.getDate() === at.getDate();
  if (sameDay(today)) {
    if (diff < 3_600_000) return { text: `dans ${Math.max(1, Math.round(diff / 60_000))} min`, soon: true };
    return { text: `${at.getHours() >= 18 ? 'ce soir' : "aujourd'hui"} à ${hour}`, soon: true };
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (sameDay(tomorrow)) return { text: `demain à ${hour}`, soon: true };
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  return { text: `dans ${days} j${hours ? ` ${hours} h` : ''}`, soon: false };
}

/** Compte à rebours mis à jour en direct (navigateur uniquement ; le serveur rend la valeur initiale). */
@Component({
  selector: 'app-countdown',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.cd--soon]': 'label().soon' },
  template: `{{ label().text }}`,
  styles: `
    :host {
      font-variant-numeric: tabular-nums;
    }
    :host(.cd--soon) {
      color: var(--gold);
      font-weight: 700;
    }
  `,
})
export class CountdownComponent {
  readonly at = input.required<string>();
  private readonly now = signal(Date.now());
  protected readonly label = computed(() => countdownLabel(this.at(), this.now()));

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.now.set(Date.now());
      const timer = setInterval(() => this.now.set(Date.now()), 30_000);
      destroyRef.onDestroy(() => clearInterval(timer));
    });
  }
}

/** Appel à rejoindre la 501e, masqué pour les membres. */
@Component({
  selector: 'app-campaign-join-cta',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, IconComponent, TPipe],
  template: `
    @if (!auth.isMember()) {
      <aside class="cj" aria-labelledby="cj-title">
        <div>
          <h2 id="cj-title" class="cj__title">
            @if (next(); as n) {
              La campagne continue le {{ n.startsAt | date: 'EEEE d MMMM' }}
            } @else {
              Envie de vivre la prochaine campagne ?
            }
          </h2>
          <p class="muted cj__text">
            Rejoins la 501e pour participer aux prochaines opérations avec ton escouade. Pas besoin d'être un vétéran : la
            formation initiale reprend les bases.
          </p>
        </div>
        <div class="row">
          <a class="btn btn--gold btn--lg" href="/api/join" target="_blank" rel="nofollow noopener noreferrer">
            <app-icon name="message" [size]="18" /> {{ 'cta.join' | t }}
          </a>
          <a class="btn btn--lg" routerLink="/rejoindre">Comment ça se passe ?</a>
        </div>
      </aside>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .cj {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-5);
      justify-content: space-between;
      align-items: center;
      padding: var(--space-6) var(--space-5);
      border-radius: var(--radius-lg);
      border: 1px solid rgb(var(--gold-rgb) / 0.35);
      background:
        radial-gradient(ellipse at 0% 0%, rgb(var(--gold-rgb) / 0.14), transparent 60%),
        linear-gradient(135deg, var(--surface-2), var(--surface-1));
    }
    .cj > div:first-child {
      flex: 1 1 320px;
    }
    .cj__title {
      font-size: var(--fs-xl);
      margin: 0 0 var(--space-2);
    }
    .cj__text {
      margin: 0;
    }
  `,
})
export class CampaignJoinCtaComponent {
  protected readonly auth = inject(AuthService);
  /** Prochain event de la campagne, pour donner une date au visiteur. */
  readonly next = input<EventSummary | null>(null);
}
