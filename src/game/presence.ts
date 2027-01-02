import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from './account';
import type { Invite, ServerMsg } from './live';

/**
 * Cât timp un jucător cu cont are jocul deschis, ține o conexiune cu serverul: așa apare
 * „online” la prieteni și primește pe loc invitațiile lor la duel, pe orice ecran s-ar afla.
 */
export function usePresence(me: User | null) {
  const [invites, setInvites] = useState<Invite[]>([]);
  const socket = useRef<WebSocket | null>(null);
  const userId = me?.id ?? null;

  useEffect(() => {
    if (userId === null) {
      setInvites([]);
      return;
    }
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      socket.current = ws;
      ws.onopen = () => ws.send(JSON.stringify({ t: 'presence' }));
      ws.onmessage = (ev) => {
        let msg: ServerMsg;
        try {
          msg = JSON.parse(String(ev.data)) as ServerMsg;
        } catch {
          return;
        }
        if (msg.t === 'invite') {
          const invite = msg;
          setInvites((all) => [...all.filter((i) => i.room !== invite.room), invite]);
        } else if (msg.t === 'invite_gone') {
          const { room } = msg;
          setInvites((all) => all.filter((i) => i.room !== room));
        }
      };
      ws.onclose = () => {
        if (!closed) retry = setTimeout(connect, 2000);
      };
    };
    connect();

    return () => {
      closed = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, [userId]);

  /** Scoate o invitație din listă. Cu `decline`, îi spune și gazdei că ai refuzat. */
  const dismiss = useCallback((room: string, decline: boolean) => {
    setInvites((all) => all.filter((i) => i.room !== room));
    const ws = socket.current;
    if (decline && ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'decline', room }));
  }, []);

  return { invites, dismiss };
}
