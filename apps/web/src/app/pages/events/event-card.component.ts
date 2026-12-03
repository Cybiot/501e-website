import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EventSummary, outcomeOf } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

/**
 * Carte d'un event : rectangle 3:1, image plein cadre (celle de l'event, sinon celle de sa
 * campagne), date, nom et campagne écrits par-dessus.
 */
@Component({
  selector: 'app-event-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, IconComponent],
  template: `
    @let e = event();
    @let o = outcome();
    <a
      class="ev-banner"
      [routerLink]="['/evenements', e.id]"
      [attr.aria-label]="e.name + ', ' + (e.startsAt | date: 'EEEE d MMMM y à HH:mm') + (o ? ', ' + o.label : '')"
    >
      @if (e.coverUrl) {
        <img class="ev-banner__img" [src]="e.coverUrl" alt="" loading="lazy" />
      } @else {
        <span class="ev-banner__fallback" aria-hidden="true"><app-icon name="crosshair" [size]="48" /></span>
      }
      <span class="ev-banner__shade" aria-hidden="true"></span>
      @if (o) {
        <!-- Bandeau de conclusion : couleur pleine en bas, fondu jusqu'un peu avant le milieu. -->
        <span class="ev-banner__outcome" [style.--outcome]="o.color" aria-hidden="true"></span>
      }
      <span class="ev-banner__text" aria-hidden="true">
        <span class="ev-banner__date">{{ e.startsAt | date: 'EEE d MMM y · HH:mm' }}</span>
        <span class="ev-banner__name">{{ e.name }}</span>
        @if (showCampaign()) {
          <span class="ev-banner__campaign">
            @if (e.campaign; as c) {
              <app-icon name="flag" [size]="12" /> {{ c.name }}{{ c.position ? ' · n°' + c.position : '' }}
            } @else {
              Standalone
            }
          </span>
        }
      </span>
    </a>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .ev-banner {
      position: relative;
      display: block;
      aspect-ratio: 3 / 1;
      min-height: 120px;
      overflow: hidden;
      border-radius: var(--radius-lg);
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: #fff;
      text-decoration: none;
      isolation: isolate;
      transition:
        border-color var(--dur) var(--ease),
        transform var(--dur) var(--ease);
    }
    .ev-banner:hover,
    .ev-banner:focus-visible {
      border-color: var(--gold);
      transform: translateY(-2px);
    }
    .ev-banner__img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      z-index: -2;
      transition: transform 400ms var(--ease);
    }
    .ev-banner:hover .ev-banner__img {
      transform: scale(1.04);
    }
    .ev-banner__fallback {
      position: absolute;
      inset: 0;
      z-index: -2;
      display: grid;
      place-items: center end;
      padding-right: 8%;
      color: rgb(255 255 255 / 0.25);
      background:
        repeating-linear-gradient(135deg, rgb(255 255 255 / 0.04) 0 10px, transparent 10px 20px),
        linear-gradient(135deg, #3d4a2a, #232b18);
    }
    .ev-banner__outcome {
      position: absolute;
      inset: 0;
      z-index: -1;
      background: linear-gradient(to top, var(--outcome) 0%, transparent 42%);
    }
    /* Dégradé sous le texte pour la lisibilité, quel que soit le visuel. */
    .ev-banner__shade {
      position: absolute;
      inset: 0;
      z-index: -1;
      background: linear-gradient(90deg, rgb(0 0 0 / 0.78) 0%, rgb(0 0 0 / 0.45) 55%, rgb(0 0 0 / 0.1) 100%);
    }
    .ev-banner__text {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      gap: 2px;
      padding: var(--space-3) var(--space-4);
      max-width: 85%;
      /* Lisible aussi sur les bandeaux de conclusion clairs. */
      text-shadow:
        0 1px 2px rgb(0 0 0 / 0.85),
        0 0 8px rgb(0 0 0 / 0.5);
    }
    .ev-banner__date {
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--gold);
    }
    .ev-banner__name {
      font-family: var(--font-display);
      font-size: var(--fs-lg);
      font-weight: 700;
      line-height: 1.2;
      text-shadow: 0 1px 3px rgb(0 0 0 / 0.6);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .ev-banner__campaign {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      font-size: var(--fs-xs);
      color: rgb(255 255 255 / 0.85);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    @media (prefers-reduced-motion: reduce) {
      .ev-banner,
      .ev-banner__img {
        transition: none;
      }
      .ev-banner:hover,
      .ev-banner:hover .ev-banner__img {
        transform: none;
      }
    }
  `,
})
export class EventCardComponent {
  readonly event = input.required<EventSummary>();
  /** Masqué sur la page de la campagne elle-même. */
  readonly showCampaign = input(true);
  protected readonly outcome = computed(() => outcomeOf(this.event().outcome));
}
