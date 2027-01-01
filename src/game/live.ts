import { useCallback, useEffect, useRef } from 'react';
import type { DuelSettings } from './api';

export type LivePhase = 'lobby' | 'countdown' | 'playing' | 'over';

/** Starea completă a unei camere, așa cum o trimite serverul la fiecare schimbare. */
export interface LiveState {
  room: string;
  phase: LivePhase;
  puzzleId: string;
  settings: DuelSettings;
  players: { name: string; online: boolean }[];
  /** `who` este indexul jucătorului (0 = gazda, 1 = invitatul). */
  claims: { word: number; who: number }[];
  energy: number[];
  startsInMs: number;
  leftMs: number;
  winner: number | null;
  reason: 'time' | 'all' | 'left' | null;
}

export type AttackKind = 'freeze' | 'fog' | 'steal';

export type ServerMsg =
  | ({ t: 'state' } & LiveState)
  | { t: 'joined'; room: string; token: string; you: number }
  | { t: 'peek'; host: string; puzzleId: string; settings: DuelSettings; open: boolean }
  | { t: 'hit'; kind: 'freeze' | 'fog'; ms: number; by: string }
  | { t: 'did'; kind: AttackKind; to: string }
  | { t: 'error'; code: 'not_found' | 'full' | 'invalid' };

export type ClientMsg =
  | { t: 'create'; name: string; puzzleId: string; words: number; settings: DuelSettings }
  | { t: 'peek'; room: string }
  | { t: 'join'; room: string; name: string }
  | { t: 'rejoin'; room: string; token: string }
  | { t: 'claim'; word: number }
  | { t: 'attack'; kind: AttackKind };

export const liveUrl = (room: string) => `${location.origin}/d/${room}`;

/* Biletul de revenire în cameră: supraviețuiește unui refresh sau unei conexiuni căzute. */
const tokenKey = (room: string) => `integrame.live.${room}`;

export function savedToken(room: string): string | null {
  try {
    return sessionStorage.getItem(tokenKey(room));
  } catch {
    return null;
  }
}

export function saveToken(room: string, token: string) {
  try {
    sessionStorage.setItem(tokenKey(room), token);
  } catch {
    /* fără stocare, un refresh te scoate din meci; jocul în sine merge */
  }
}

/**
 * Conexiunea cu serverul de dueluri. Se reconectează singură: pe telefon,
 * conexiunea cade des când jucătorul trece în altă aplicație ca să trimită linkul.
 * `hello` întoarce primul mesaj de trimis după fiecare (re)conectare.
 */
export function useLiveSocket(hello: () => ClientMsg, onMessage: (msg: ServerMsg) => void) {
  const socket = useRef<WebSocket | null>(null);
  const handlers = useRef({ hello, onMessage });
  handlers.current = { hello, onMessage };

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      socket.current = ws;
      ws.onopen = () => ws.send(JSON.stringify(handlers.current.hello()));
      ws.onmessage = (ev) => {
        try {
          handlers.current.onMessage(JSON.parse(String(ev.data)) as ServerMsg);
        } catch {
          /* mesaj stricat: îl ignorăm */
        }
      };
      ws.onclose = () => {
        if (!closed) retry = setTimeout(connect, 1000);
      };
    };
    connect();

    return () => {
      closed = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, []);

  return useCallback((msg: ClientMsg) => {
    const ws = socket.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);
}
