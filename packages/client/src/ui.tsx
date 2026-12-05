import type { ReactNode } from 'react';
import type { GameView, PlayerId } from '../../engine/src/index.js';

export const nameOf = (view: GameView, id: PlayerId | null | undefined): string =>
  view.players.find((p) => p.id === id)?.name ?? 'Someone';

/** "Ada", "Ada and Bo", "Ada, Bo and Cy" */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export const dough = (amount: number) => `${amount.toLocaleString('en-US')} Dough`;

export function Splash({ children }: { children: ReactNode }) {
  return (
    <div className="splash">
      <div className="logo">
        The Great <span>Bake Betrayal</span>
      </div>
      <p>{children}</p>
    </div>
  );
}

export function OfflineBanner({ online }: { online: boolean }) {
  return online ? null : <div className="offline">Reconnecting…</div>;
}
