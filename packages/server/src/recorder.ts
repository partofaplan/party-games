/**
 * Gameplay recordings: one JSON-lines file per room, one event per line. They exist so a
 * playtest can be studied afterwards (`npm run report`): how long people took, where the
 * clock ran out on them, what they were told "no" to, and what they flagged as confusing.
 * Recordings hold secrets (roles, night plans) and names, so they stay on the server's disk.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { GameConfig, LogEntry, PlayerId, Role, Team } from '../../engine/src/index.js';

export type RecordedEvent = { at: number } & (
  | { t: 'room'; code: string }
  | { t: 'seat'; id: PlayerId; name: string; bot: boolean }
  | { t: 'unseat'; id: PlayerId }
  | { t: 'conn'; who: PlayerId | 'host'; event: 'attach' | 'detach' }
  | { t: 'start'; config: GameConfig; timers: Record<string, number>; players: { id: PlayerId; name: string; bot: boolean; role: Role }[] }
  | { t: 'phase'; phase: string; round: number; duration: number; alive: number }
  /** Something a guest (or the TV) did that the game accepted. `ms` is time since the phase began. */
  | { t: 'action'; by: PlayerId | 'host'; bot: boolean; phase: string; round: number; ms: number; action: Record<string, unknown> }
  /** Something they tried that was refused, with the message they were shown. */
  | { t: 'rejected'; by: PlayerId | 'host'; bot: boolean; phase: string; round: number; ms: number; action: Record<string, unknown>; error: string }
  /** The clock ran out. `waitingOn` lists who still owed the game an answer. */
  | { t: 'timeout'; phase: string; round: number; waitingOn: PlayerId[] }
  | { t: 'chatter'; from: PlayerId; text: string }
  | { t: 'flag'; by: PlayerId; phase: string; round: number; note: string }
  | { t: 'feedback'; by: PlayerId; rating: number; note: string }
  | {
      t: 'end';
      winner: Team;
      reason: string;
      rounds: number;
      log: LogEntry[];
    }
);

export interface Recorder {
  write(event: RecordedEvent): void;
}

/** Appends to `<dir>/<date>-<time>-<CODE>.jsonl`. A disk problem turns recording off; it never breaks a game. */
export function fileRecorder(dir: string, code: string): Recorder {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = join(dir, `${stamp}-${code}.jsonl`);
  let broken = false;
  return {
    write(event) {
      if (broken) return;
      try {
        mkdirSync(dir, { recursive: true });
        appendFileSync(file, `${JSON.stringify(event)}\n`);
      } catch (err) {
        broken = true;
        console.error(`[recorder] giving up on ${file}:`, err);
      }
    },
  };
}

export function memoryRecorder(): Recorder & { events: RecordedEvent[] } {
  const events: RecordedEvent[] = [];
  return { events, write: (e) => void events.push(e) };
}
