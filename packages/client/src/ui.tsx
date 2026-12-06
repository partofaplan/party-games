import type { ReactNode } from 'react';
import type { GameView, PlayerId, Role } from '../../engine/src/index.js';

export const nameOf = (view: GameView, id: PlayerId | null | undefined): string =>
  view.players.find((p) => p.id === id)?.name ?? 'Someone';

/** "Ada", "Ada and Bo", "Ada, Bo and Cy" */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** What each secret role is called on screen, with the emoji that goes with it everywhere. */
export const ROLE_NAMES: Record<Role, string> = { guest: 'Guest', inspector: 'Inspector', doctor: 'Doctor', killer: 'Killer', mastermind: 'Mastermind' };
export const ROLE_ICONS: Record<Role, string> = { guest: '🕯️', inspector: '🔎', doctor: '🩺', killer: '🔪', mastermind: '🎩' };
export const roleLabel = (role: Role): string => `${ROLE_ICONS[role]} ${ROLE_NAMES[role]}`;

export function Splash({ children }: { children: ReactNode }) {
  return (
    <div className="splash">
      <div className="logo">
        Murder at <span>Mothwick Manor</span>
      </div>
      <p>{children}</p>
    </div>
  );
}

export function OfflineBanner({ online }: { online: boolean }) {
  return online ? null : <div className="offline">Reconnecting…</div>;
}
