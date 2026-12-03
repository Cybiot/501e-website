import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CommandRole, RosterGroup } from '../core/models';
import { AvatarComponent } from './avatar.component';
import { IconComponent } from './icon.component';

/**
 * Effectif groupé (compagnie ou pôle) : un groupe par section (commandement, platoons, responsable…).
 * Placé par la page dans un conteneur `.roster.card` (barre latérale).
 */
@Component({
  selector: 'app-roster',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, AvatarComponent, IconComponent],
  template: `
    <h2 id="roster-title" class="roster__title">
      <app-icon name="users" [size]="18" /> Effectif
      @if (roster(); as r) {
        <span class="badge">{{ r.memberCount }}</span>
      }
    </h2>
    @switch (state()) {
      @case ('loading') {
        <div class="stack" aria-busy="true">
          @for (i of [1, 2, 3, 4]; track i) {
            <div class="skeleton" style="height: 36px"></div>
          }
        </div>
      }
      @case ('error') {
        <p class="small muted">Impossible de charger l'effectif.</p>
        <button type="button" class="btn btn--sm" (click)="retry.emit()">Réessayer</button>
      }
      @default {
        @if (roster(); as r) {
          @for (g of r.groups; track g.id) {
            <section class="roster__group">
              <h3 class="roster__group-title">
                {{ g.name }} <span class="muted">· {{ g.members.length }}</span>
              </h3>
              <ul class="roster__list">
                @for (m of g.members; track m.id) {
                  <li>
                    <a
                      class="roster__member"
                      [class.roster__member--lead]="m.lead || m.command === 'co' || m.command === 'xo'"
                      [class.roster__member--pl]="m.command === 'pl'"
                      [routerLink]="['/membres', m.id]"
                    >
                      <app-avatar
                        [src]="m.avatarUrl"
                        [name]="m.displayName"
                        [size]="m.lead || m.command === 'co' || m.command === 'xo' ? 40 : 32"
                        [alt]="false"
                      />
                      <span class="roster__who">
                        <span class="roster__name">{{ m.displayName }}</span>
                        @if (m.command) {
                          <span class="roster__command">
                            <abbr [title]="commandLabels[m.command]">{{
                              m.command.toUpperCase()
                            }}</abbr>
                            · {{ commandLabels[m.command] }}
                          </span>
                        } @else if (m.poles.length) {
                          <span class="roster__command">
                            Chef de pôle · {{ m.poles.join(', ') }}
                          </span>
                        }
                      </span>
                      @if (m.rank; as rank) {
                        @if (rank.iconUrl) {
                          <img
                            class="roster__rank"
                            [src]="rank.iconUrl"
                            [alt]="rank.name"
                            [title]="rank.name"
                            width="24"
                            height="24"
                          />
                        } @else {
                          <span class="mono small muted" [title]="rank.name">{{
                            rank.abbreviation
                          }}</span>
                        }
                      }
                    </a>
                  </li>
                }
              </ul>
            </section>
          } @empty {
            <p class="small muted">Aucun membre à afficher pour le moment.</p>
          }
        }
      }
    }
  `,
  styles: `
    .roster__title {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      font-size: var(--fs-lg);
      margin-bottom: var(--space-4);
    }
    .roster__group + .roster__group {
      margin-top: var(--space-5);
    }
    .roster__group-title {
      font-size: var(--fs-sm);
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--gold-text);
      margin: 0 0 var(--space-2);
      padding-bottom: var(--space-2);
      border-bottom: 1px solid var(--border);
    }
    .roster__list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .roster__member {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-2);
      margin-inline: calc(-1 * var(--space-2));
      border-radius: var(--radius-sm);
      color: inherit;
      text-decoration: none;
    }
    .roster__member:hover,
    .roster__member:focus-visible {
      background: var(--surface-2);
    }
    .roster__member--lead {
      background: var(--gold-soft);
      border: 1px solid rgb(var(--gold-rgb) / 0.35);
      margin-inline: 0;
      margin-bottom: var(--space-2);
      padding: var(--space-3);
    }
    .roster__member--pl {
      box-shadow: inset 3px 0 0 var(--olive);
      padding-left: var(--space-3);
    }
    .roster__who {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .roster__member--lead .roster__name {
      font-weight: 600;
    }
    .roster__command {
      font-size: var(--fs-xs);
      color: var(--gold-text);
      letter-spacing: 0.02em;
    }
    .roster__member--pl .roster__command {
      color: var(--olive-text);
    }
    .roster__command abbr {
      text-decoration: none;
      font-weight: 700;
    }
    .roster__name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .roster__rank {
      flex-shrink: 0;
    }
  `,
})
export class RosterComponent {
  readonly roster = input.required<{ memberCount: number; groups: RosterGroup[] } | null>();
  readonly state = input.required<'loading' | 'ready' | 'error'>();
  readonly retry = output<void>();
  protected readonly commandLabels: Record<CommandRole, string> = {
    co: 'Commanding Officer',
    xo: 'Executive Officer',
    pl: 'Platoon Leader',
  };
}
