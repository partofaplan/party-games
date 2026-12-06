import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { PlayerId } from '../../engine/src/index.js';
import type { Ack, Avatar, ChatterLine, ClientAction, ClientToServerEvents, ServerToClientEvents, StateMessage } from '../../server/src/protocol.js';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
interface SavedSeat {
  code: string;
  token: string;
}

/**
 * `?seat=2` gives a tab its own saved seat, so one browser can hold several guests while
 * testing. Real phones never need it.
 */
const seatSuffix = new URLSearchParams(window.location.search).get('seat') ?? '';

function storage(kind: 'host' | 'player') {
  const key = `gbb:${kind}${seatSuffix && `:${seatSuffix}`}`;
  return {
    load(): SavedSeat | null {
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as SavedSeat | null;
        return saved && typeof saved.code === 'string' && typeof saved.token === 'string' ? saved : null;
      } catch {
        return null;
      }
    },
    save: (seat: SavedSeat) => localStorage.setItem(key, JSON.stringify(seat)),
    clear: () => localStorage.removeItem(key),
  };
}

export interface RoomConnection {
  /** False while the socket is down; the last known state stays on screen. */
  online: boolean;
  /** Null until we are seated in a room. */
  state: StateMessage | null;
  /** Every guest's character and drawn face. */
  avatars: Record<PlayerId, Avatar>;
  /** The last few things practice bots said at the table, oldest first. */
  chatter: ChatterLine[];
  /** Add to Date.now() to get the server's clock. */
  clockOffset: number;
  /** A message for the person holding the device: why they aren't in a room. */
  notice: string | null;
  /** True while we are still finding out whether a saved seat is valid. */
  restoring: boolean;
  join(code: string, name: string): Promise<string | null>;
  act(action: ClientAction): Promise<string | null>;
}

/**
 * Owns the socket for this screen. The TV creates a room on first load; a phone joins one.
 * Either way the seat's secret token is saved, and replayed on every (re)connect so a
 * refresh, a locked phone, or a wifi blip puts you straight back where you were.
 */
export function useRoom(kind: 'host' | 'player'): RoomConnection {
  const socketRef = useRef<GameSocket | null>(null);
  const [online, setOnline] = useState(false);
  const [state, setState] = useState<StateMessage | null>(null);
  const [avatars, setAvatars] = useState<Record<PlayerId, Avatar>>({});
  const [chatter, setChatter] = useState<ChatterLine[]>([]);
  const [clockOffset, setClockOffset] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(() => kind === 'host' || storage(kind).load() !== null);

  useEffect(() => {
    const store = storage(kind);
    const socket: GameSocket = io({ transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    const createRoom = async () => {
      const res = await socket.emitWithAck('room:create');
      if (res.ok) store.save({ code: res.code, token: res.token });
      else setNotice(res.error);
    };

    socket.on('connect', async () => {
      setOnline(true);
      const saved = store.load();
      if (saved) {
        const res = await socket.emitWithAck('room:resume', saved);
        if (!res.ok) {
          store.clear();
          setState(null);
          if (kind === 'player') setNotice('That game has ended. Join a new one!');
        }
      }
      if (kind === 'host' && !store.load()) await createRoom();
      setRestoring(false);
    });
    socket.on('disconnect', () => setOnline(false));
    socket.on('state', (msg) => {
      setState(msg);
      setClockOffset(msg.serverNow - Date.now());
      setNotice(null);
    });
    socket.on('avatars', setAvatars);
    socket.on('chatter', (line) => setChatter((lines) => [...lines.slice(-7), line]));
    socket.on('room:closed', (reason) => {
      store.clear();
      setState(null);
      if (kind === 'host') void createRoom();
      else setNotice(reason);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [kind]);

  const join = useCallback(async (code: string, name: string) => {
    const socket = socketRef.current;
    if (!socket?.connected) return 'Not connected yet. Try again in a moment';
    const res = await socket.emitWithAck('room:join', { code, name });
    if (!res.ok) return res.error;
    storage('player').save({ code: res.code, token: res.token });
    return null;
  }, []);

  const act = useCallback(async (action: ClientAction) => {
    const socket = socketRef.current;
    if (!socket?.connected) return 'Not connected';
    const res: Ack = await socket.emitWithAck('game:action', action);
    return res.ok ? null : res.error;
  }, []);

  return { online, state, avatars, chatter, clockOffset, notice, restoring, join, act };
}

/** Whole seconds left until the server's deadline, ticking; null when the phase is untimed. */
export function useCountdown(deadline: number | null, clockOffset: number): number | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (deadline === null) return;
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [deadline]);
  if (deadline === null) return null;
  return Math.max(0, Math.ceil((deadline - (Date.now() + clockOffset)) / 1000));
}

/**
 * Milliseconds since the current phase began, ticking. Screens stage their animations from
 * this, so a TV that is refreshed mid-reveal picks the show up at the right moment.
 */
export function useElapsed(msg: StateMessage, clockOffset: number): number | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (msg.deadline === null) return;
    const t = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(t);
  }, [msg.deadline]);
  if (msg.deadline === null || msg.phaseDuration === null) return null;
  return msg.phaseDuration - (msg.deadline - (Date.now() + clockOffset));
}
