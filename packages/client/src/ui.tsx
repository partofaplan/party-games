import type { ReactNode } from 'react';
import type { GameView, PlayerId, Role } from '../../engine/src/index.js';

/** Which night this is. A table that opens with a day has had one night fewer than rounds. */
export const nightNumber = (view: GameView, round = view.round): number => Math.max(1, round - (view.rules?.opening === 'day' ? 1 : 0));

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

export function RoleMark({ role }: { role: Role }) {
  return <img className="role-mark" src={`${import.meta.env.BASE_URL}art/roles/${role}.webp`} alt="" aria-hidden="true" />;
}

export function Brand({ className }: { className?: string }) {
  return (
    <h1 className={className ? `brand-title ${className}` : 'brand-title'}>
      <span className="brand-kicker-line">Good Evening,</span>{' '}
      <span className="brand-title-line">Murderers</span>
    </h1>
  );
}

export function Splash({ children }: { children: ReactNode }) {
  return (
    <div className="splash">
      <div className="splash-copy">
        <Brand />
        <p role="status">{children}</p>
      </div>
    </div>
  );
}

export function OfflineBanner({ online }: { online: boolean }) {
  return online ? null : <div className="offline" role="status">Reconnecting…</div>;
}
