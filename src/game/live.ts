import { useCallback, useEffect, useRef, useState } from 'react';
import type { DuelSettings } from './api';
import type { Puzzle } from './board';

export type LivePhase = 'lobby' | 'countdown' | 'playing' | 'over';

/** Un cuvânt luat: de pe grila cui și de cine (indici de jucător; 0 e gazda). */
export interface Claim {
  board: number;
  word: number;
  who: number;
}

/** Starea unei camere, așa cum o trimite serverul la fiecare schimbare. */
export interface LiveState {
  room: string;
  /** Codul scurt al camerei, de dictat sau tastat în loc de link. */
  code: string;
  phase: LivePhase;
  settings: DuelSettings;
  /** Câte locuri are camera. Meciul pornește când s-au ocupat toate. */
  seats: number;
  /** `out`: a lipsit prea mult și a ieșit din meci. */
  /** Crește la fiecare revanșă jucată în aceeași cameră. */
  round: number;
  /** `again`: a cerut revanșă. */
  players: { name: string; online: boolean; out: boolean; again: boolean }[];
  claims: Claim[];
  scores: number[];
  energy: number[];
  /** Cât mai ține scutul fiecărui jucător. */
  shieldMs: number[];
  startsInMs: number;
  leftMs: number;
  winner: number | null;
  reason: 'time' | 'all' | 'left' | null;
  /** Grilele jucătorilor. Vin doar la intrare și la start, nu la fiecare mesaj. */
  puzzles?: Puzzle[];
  /** Ultimele mesaje din chat, pentru cine intră sau revine în cameră. */
  chat?: ChatMsg[];
}

/** Un mesaj din chatul camerei. `from` e indexul jucătorului. */
export interface ChatMsg {
  t: 'chat';
  from: number;
  name: string;
  text: string;
  at: number;
}

/** Replicile rapide: o atingere, fără tastat. */
export const QUICK_CHAT = ['Bravo!', 'Au!', 'Noroc!', 'Hai că pot', 'Nu-i corect!', 'Mersi', 'Bun meci'];

/** O invitație directă la duel, primită de la un prieten. */
export interface Invite {
  t: 'invite';
  room: string;
  code: string;
  from: string;
  fromUsername: string;
  settings: DuelSettings;
}

export type AttackKind = 'freeze' | 'fog' | 'shield' | 'steal';

export type ServerMsg =
  | ({ t: 'state' } & LiveState)
  | { t: 'joined'; room: string; token: string; you: number }
  | { t: 'peek'; host: string; names: string[]; settings: DuelSettings; open: boolean }
  | { t: 'hit'; kind: 'freeze' | 'fog'; ms: number; by: string }
  | { t: 'did'; kind: AttackKind; to: string }
  | { t: 'note'; code: 'shielded' | 'declined' | 'not_friend' | 'slow_down'; name?: string }
  | ChatMsg
  /** Invitație directă de la un prieten. */
  | Invite
  | { t: 'invite_gone'; room: string }
  /** Confirmare pentru gazdă: invitația a plecat. */
  | { t: 'invited'; username: string; online: boolean }
  | { t: 'error'; code: 'not_found' | 'full' | 'invalid' | 'closed' | 'same_account' };

export type ClientMsg =
  | { t: 'create'; name: string; settings: DuelSettings; bot?: boolean }
  | { t: 'peek'; room: string }
  | { t: 'join'; room: string; name: string }
  | { t: 'rejoin'; room: string; token: string }
  | { t: 'claim'; board: number; word: number }
  /** `target`: jucătorul vizat. Fără el, serverul îl alege pe cel care conduce. */
  | { t: 'attack'; kind: AttackKind; target?: number }
  | { t: 'leave' }
  | { t: 'rematch' }
  | { t: 'presence' }
  | { t: 'invite'; username: string }
  | { t: 'decline'; room: string }
  | { t: 'chat'; text: string };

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
  const [connected, setConnected] = useState(false);
  const handlers = useRef({ hello, onMessage });
  handlers.current = { hello, onMessage };

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      socket.current = ws;
      ws.onopen = () => {
        setConnected(true);
        ws.send(JSON.stringify(handlers.current.hello()));
      };
      ws.onmessage = (ev) => {
        try {
          handlers.current.onMessage(JSON.parse(String(ev.data)) as ServerMsg);
        } catch {
          /* mesaj stricat: îl ignorăm */
        }
      };
      ws.onclose = () => {
        if (closed) return;
        setConnected(false);
        retry = setTimeout(connect, 1000);
      };
    };
    connect();

    return () => {
      closed = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, []);

  const send = useCallback((msg: ClientMsg) => {
    const ws = socket.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);
  return { send, connected };
}
