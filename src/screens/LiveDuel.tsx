import { type CSSProperties, type MutableRefObject, type ReactNode, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Board, answerAt, buildBoard, isWordCorrect } from '../game/board';
import { type DuelSettings, describeSettings, saveName, savedName } from '../game/api';
import { type AttackKind, type ChatMsg, type Claim, type ClientMsg, type LiveState, type ServerMsg, liveUrl, saveToken, savedToken, useLiveSocket } from '../game/live';
import { ChatPanel } from '../components/Chat';
import { useCrossword } from '../game/useCrossword';
import { BoardView, type Tone } from '../components/BoardView';
import { ClueCard } from '../components/ClueCard';
import { Keyboard } from '../components/Keyboard';
import { formatTime } from '../game/format';
import { NameField, ShareLink } from './Invite';
import { ConfirmSheet, Confetti, Loader, RulesSheet, Sheet } from '../components/Sheets';
import { type Friend, fetchFriends, session } from '../game/account';

/** Costurile sunt verificate de server; aici sunt doar pentru afișare. */
const POWERS: { kind: AttackKind; name: string; cost: number }[] = [
  { kind: 'freeze', name: 'Îngheț', cost: 2 },
  { kind: 'fog', name: 'Ceață', cost: 2 },
  { kind: 'shield', name: 'Scut', cost: 3 },
  { kind: 'steal', name: 'Fur', cost: 5 },
];
const MAX_ENERGY = 5;

export type LiveEntry =
  | { kind: 'host'; settings: DuelSettings; name: string; bot: boolean }
  /** `auto`: vine dintr-o invitație acceptată, deci intră direct, fără ecranul de confirmare. */
  | { kind: 'guest'; room: string; auto?: boolean };

interface Props {
  entry: LiveEntry;
  onHome: () => void;
}

type Snap = LiveState & { at: number };
type Peek = Extract<ServerMsg, { t: 'peek' }>;
type GameEvent = { seq: number; msg: Extract<ServerMsg, { t: 'hit' | 'did' | 'note' }> };

const ERRORS: Record<string, string> = {
  not_found: 'Camera nu există sau s-a închis. Verifică codul ori cere un link nou.',
  full: 'Duelul a început deja sau camera e plină.',
  invalid: 'Ceva n-a mers la crearea camerei.',
  closed: 'Gazda a închis camera.',
  same_account: 'Ești deja în această cameră cu același cont.',
};

export function LiveDuel({ entry, onHome }: Props) {
  const [snap, setSnap] = useState<Snap | null>(null);
  const [you, setYou] = useState<number | null>(null);
  const [peek, setPeek] = useState<Peek | null>(null);
  const [error, setError] = useState('');
  const [event, setEvent] = useState<GameEvent | null>(null);
  const [name, setName] = useState(savedName);
  /** Prietenii invitați din sala de așteptare și ultimul răspuns primit. */
  const [invited, setInvited] = useState<string[]>([]);
  const [lobbyNote, setLobbyNote] = useState('');
  /** Chatul camerei: trăiește aici, ca să nu se piardă între sală, meci și revanșă. */
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatNote, setChatNote] = useState('');

  // Biletul de revenire: îl avem dacă am mai fost în camera asta (refresh, conexiune căzută).
  const seat = useRef<{ room: string; token: string } | null>(
    entry.kind === 'guest' && savedToken(entry.room) ? { room: entry.room, token: savedToken(entry.room)! } : null,
  );

  const hello = (): ClientMsg => {
    if (seat.current) return { t: 'rejoin', ...seat.current };
    if (entry.kind === 'guest') return { t: 'peek', room: entry.room };
    return { t: 'create', name: entry.name, settings: entry.settings, bot: entry.bot };
  };

  const { send, connected } = useLiveSocket(hello, (msg) => {
    switch (msg.t) {
      case 'joined':
        seat.current = { room: msg.room, token: msg.token };
        saveToken(msg.room, msg.token);
        setYou(msg.you);
        // Adresa devine linkul camerei: un refresh te readuce în același meci.
        if (location.pathname !== `/d/${msg.room}`) history.replaceState(null, '', `/d/${msg.room}`);
        break;
      case 'state':
        // Grilele vin doar din când în când; între timp le păstrăm pe cele primite.
        setSnap((prev) => ({ ...msg, puzzles: msg.puzzles ?? prev?.puzzles, at: Date.now() }));
        // La intrare sau revenire, serverul trimite și mesajele de până atunci.
        if (msg.chat) setChat(msg.chat);
        break;
      case 'chat':
        setChat((all) => [...all, msg].slice(-60));
        setChatNote('');
        break;
      case 'peek':
        setPeek(msg);
        // Invitație acceptată: intrăm direct, sub numele contului.
        if (entry.kind === 'guest' && entry.auto && msg.open && session.user) send({ t: 'join', room: entry.room, name: '' });
        break;
      case 'invited':
        setInvited((all) => [...all, msg.username]);
        setLobbyNote(msg.online ? '' : `${msg.username} nu e online acum: vede invitația când deschide jocul.`);
        break;
      case 'note':
        if (msg.code === 'declined') setLobbyNote(`${msg.name ?? 'Prietenul'} a refuzat invitația.`);
        else if (msg.code === 'not_friend') setLobbyNote('Poți invita direct doar prieteni.');
        else if (msg.code === 'slow_down') setChatNote('Mai rar: ai trimis prea multe mesaje.');
        else setEvent((e) => ({ seq: (e?.seq ?? 0) + 1, msg }));
        break;
      case 'hit':
      case 'did':
        setEvent((e) => ({ seq: (e?.seq ?? 0) + 1, msg }));
        break;
      case 'error':
        seat.current = null;
        setError(ERRORS[msg.code] ?? 'Ceva n-a mers.');
        break;
    }
  });

  const puzzles = snap?.puzzles;
  const boards = useMemo(() => (puzzles ? puzzles.map(buildBoard) : null), [puzzles]);

  const sendChat = (text: string) => send({ t: 'chat', text });

  /** Ieșire de bunăvoie: serverul află imediat, fără să mai aștepte o revenire. */
  const leave = () => {
    send({ t: 'leave' });
    onHome();
  };

  const shell = (title: string, body: ReactNode, back = 'Acasă', onBack = onHome) => (
    <main className="screen challenge">
      <header className="challenge-head">{title && <h1>{title}</h1>}</header>
      {body}
      <button className="secondary-btn push-down" onClick={onBack}>
        {back}
      </button>
    </main>
  );

  if (error) return shell('Ups', <p role="alert">{error}</p>);

  // Invitatul, înainte să intre: vede cine îl cheamă și cu ce reguli.
  if (!snap && peek && entry.kind === 'guest') {
    const join = () => {
      const clean = name.trim();
      saveName(clean);
      send({ t: 'join', room: entry.room, name: clean });
    };
    return shell(
      '',
      <>
        <header className="challenge-head">
          <p className="eyebrow">{describeSettings(peek.settings)}</p>
          <h1>{peek.host} te invită la duel</h1>
          <p>
            {peek.open
              ? `Fiecare primește grila lui. Rezolvi pe a ta, ataci pe ale celorlalți. ${peek.names.length} din ${peek.settings.players} au intrat; meciul pornește când sunteți toți.`
              : ERRORS.full}
          </p>
        </header>
        {peek.open && (
          <>
            <NameField value={name} onChange={setName} />
            <button className="primary-btn" onClick={join}>
              Intră în duel
            </button>
          </>
        )}
      </>,
    );
  }

  if (!snap || you === null || !boards) return shell('', <Loader label="Se conectează…" />);

  if (snap.phase === 'lobby') {
    return shell(
      '',
      <>
        <header className="challenge-head">
          <p className="eyebrow">{describeSettings(snap.settings)}</p>
          <h1>{you === 0 ? 'Trimite linkul' : 'Ești în cameră'}</h1>
          <p>Meciul pornește singur, pentru toți, în clipa în care s-au ocupat toate locurile.</p>
        </header>
        <div className="room-code">
          <span>Codul camerei</span>
          <strong>{snap.code}</strong>
        </div>
        <ShareLink url={liveUrl(snap.room)} text={`Hai la un duel de integrame. Codul camerei: ${snap.code}`} cta="Trimite invitația" />
        <div className="waiting" role="status">
          <span className="waiting-dot" />
          {snap.players.length} din {snap.seats} au intrat: {snap.players.map((p) => p.name).join(', ')}
        </div>
        {session.user && <InviteFriends invited={invited} note={lobbyNote} inRoom={snap.players.map((p) => p.name)} onInvite={(username) => send({ t: 'invite', username })} />}
        {snap.players.length > 1 && (
          <section className="scores">
            <h2>Chat</h2>
            <ChatPanel messages={chat} you={you} toneOf={(i) => (i === you ? 'me' : 'bot')} onSend={sendChat} note={chatNote} />
          </section>
        )}
      </>,
      you === 0 ? 'Închide camera' : 'Ieși din cameră',
      leave,
    );
  }

  // Cheia se schimbă la revanșă: meciul nou pornește cu grile și stare curate.
  return <Match key={snap.round} boards={boards} snap={snap} you={you} send={send} event={event} connected={connected} onLeave={leave} chat={chat} chatNote={chatNote} onChat={sendChat} />;
}

/* ---------- invitații directe, din sala de așteptare ---------- */

interface InviteFriendsProps {
  invited: string[];
  note: string;
  /** Numele celor deja intrați în cameră. */
  inRoom: string[];
  onInvite: (username: string) => void;
}

function InviteFriends({ invited, note, inRoom, onInvite }: InviteFriendsProps) {
  const [friends, setFriends] = useState<Friend[] | null>(null);

  useEffect(() => {
    const load = () =>
      fetchFriends()
        .then((l) => setFriends([...l.friends].sort((a, b) => Number(b.online) - Number(a.online))))
        .catch(() => setFriends([]));
    void load();
    const id = setInterval(() => void load(), 10_000); // cine e online se schimbă des
    return () => clearInterval(id);
  }, []);

  if (!friends) return null;
  return (
    <section className="scores">
      <h2>Invită un prieten direct</h2>
      {friends.length === 0 && <p className="scores-empty">Nu ai prieteni adăugați încă. Îi adaugi din „Prieteni”, pe ecranul de start.</p>}
      {friends.length > 0 && (
        <ul className="ranking">
          {friends.map((f) => {
            const here = inRoom.includes(f.displayName);
            const sent = invited.includes(f.username);
            return (
              <li key={f.username}>
                <span className="ranking-name">{f.displayName}</span>
                <span className={f.online ? 'presence is-on' : 'presence'}>{f.online ? 'online' : 'offline'}</span>
                <button className="admin-link" disabled={here || sent} onClick={() => onInvite(f.username)}>
                  {here ? 'a intrat' : sent ? 'invitat' : 'Invită'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {note && (
        <p className="share-note" role="status">
          {note}
        </p>
      )}
    </section>
  );
}

/* ---------- cum arată o grilă pentru cel care o privește ---------- */

interface BoardLook {
  /** Cine a luat fiecare cuvânt de pe grilă. */
  owner: Map<number, number>;
  /** Căsuțe cu litera la vedere: indexul jucătorului care a luat primul un cuvânt prin ea. */
  revealed: (number | undefined)[];
  /** Căsuțe blocate: țin doar de cuvinte luate de adversar pe grila ta, deci nu le mai vezi și nu le mai poți scrie. */
  blocked: boolean[];
  tones: (Tone | undefined)[];
}

/**
 * Pe grila ta, cuvintele luate de alții sunt blocate și rămân ascunse.
 * Pe grilele celorlalți vezi tot ce s-a rezolvat, de oricine.
 */
function lookAt(board: Board, claims: Claim[], boardIndex: number, you: number, colorOf: (who: number) => Tone): BoardLook {
  const mine = boardIndex === you;
  const owner = new Map(claims.map((c) => [c.word, c.who]));
  const hidden = (who: number) => mine && who !== you;
  const revealed: (number | undefined)[] = board.cells.map(() => undefined);
  for (const c of claims) {
    if (hidden(c.who)) continue;
    for (const i of board.words[c.word]?.cells ?? []) revealed[i] ??= c.who;
  }
  const blocked = board.cells.map((cell, i) => {
    if (cell.kind !== 'letter' || revealed[i] !== undefined) return false;
    return cell.words.every((w) => owner.has(w)) && cell.words.some((w) => hidden(owner.get(w)!));
  });
  const tones = board.cells.map((_, i): Tone | undefined => (revealed[i] !== undefined ? colorOf(revealed[i]!) : blocked[i] ? 'blocked' : undefined));
  return { owner, revealed, blocked, tones };
}

/* ---------- meciul ---------- */

interface MatchProps {
  boards: Board[];
  snap: Snap;
  you: number;
  send: (msg: ClientMsg) => void;
  event: GameEvent | null;
  connected: boolean;
  /** Ieșire din cameră. În timpul meciului contează ca abandon. */
  onLeave: () => void;
  chat: ChatMsg[];
  chatNote: string;
  onChat: (text: string) => void;
}

const MUTE_KEY = 'integrame.chat.muted';
const readMuted = () => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
};

/** O vibrație scurtă, pe telefoanele care o permit. */
const buzz = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* fără vibrație, jocul merge la fel */
  }
};

type Controls = { typeLetter: (ch: string) => boolean; backspace: () => void };

/**
 * Arena: grilele adversarilor sus, a ta jos, scorul și ceasul între ele.
 * Grila pe care lucrezi e mare; celelalte rămân la vedere, micșorate, și le aduci în față cu o atingere.
 * Merge la fel cu doi sau cu trei jucători.
 */
function Match({ boards, snap, you, send, event, connected, onLeave, chat, chatNote, onChat }: MatchProps) {
  const [menu, setMenu] = useState<null | 'menu' | 'rules' | 'leave'>(null);

  // Chat: panoul se deschide din bara de scor; cât e închis, mesajele noi apar ca bulă și se numără.
  const [chatOpen, setChatOpen] = useState(false);
  const [muted, setMuted] = useState(readMuted);
  const [seenChat, setSeenChat] = useState(chat.length);
  const [bubble, setBubble] = useState<ChatMsg | null>(null);
  const lastChat = chat[chat.length - 1];
  useEffect(() => {
    if (chatOpen) {
      setSeenChat(chat.length);
      setBubble(null);
    } else if (lastChat && lastChat.from !== you && !muted && chat.length > seenChat) {
      setBubble(lastChat);
      const id = setTimeout(() => setBubble(null), 3500);
      return () => clearTimeout(id);
    }
    // seenChat lipsește intenționat: bula ține de sosirea unui mesaj, nu de citirea lui
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.length, chatOpen, muted]);
  const unread = muted ? 0 : Math.max(0, chat.length - seenChat);
  const toggleMute = () => {
    setMuted((m) => {
      try {
        localStorage.setItem(MUTE_KEY, m ? '0' : '1');
      } catch {
        /* fără stocare, alegerea ține doar până la refresh */
      }
      return !m;
    });
  };
  const playing = snap.phase === 'playing';
  const rivals = boards.map((_, i) => i).filter((i) => i !== you);
  const trio = boards.length > 2;
  // Culoarea fiecărui jucător: tu ești portocaliu, adversarii albastru și mov.
  const colorOf = (who: number): Tone => (who === you ? 'me' : rivals.indexOf(who) === 0 ? 'bot' : 'bot2');

  const [active, setActive] = useState(you);
  const [hit, setHit] = useState({ frozenUntil: 0, fogUntil: 0 });
  const [banner, setBanner] = useState<{ text: string; tone: 'ice' | 'fog' | 'good'; until: number } | null>(null);
  const [shake, setShake] = useState(false);
  const [clueSlot, setClueSlot] = useState<HTMLDivElement | null>(null);
  const controls = useRef<(Controls | null)[]>(boards.map(() => null));

  // Ceasul și bannerele se redesenează local, între două mesaje de la server.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (snap.phase === 'over') return;
    const id = setInterval(rerender, 250);
    return () => clearInterval(id);
  }, [snap.phase]);

  useEffect(() => {
    if (!event) return;
    const t = Date.now();
    const { msg } = event;
    if (msg.t === 'hit' && msg.kind === 'freeze') {
      setHit((h) => ({ ...h, frozenUntil: t + msg.ms }));
      setBanner({ text: `${msg.by} te-a înghețat: nu poți tasta`, tone: 'ice', until: t + msg.ms });
      buzz(120);
    } else if (msg.t === 'hit') {
      setHit((h) => ({ ...h, fogUntil: t + msg.ms }));
      setBanner({ text: `${msg.by} ți-a ascuns definițiile`, tone: 'fog', until: t + msg.ms });
    } else if (msg.t === 'note') {
      if (msg.code === 'shielded') setBanner({ text: 'Grila aceasta are scut', tone: 'ice', until: t + 2000 });
    } else {
      const text = { freeze: `Îngheț trimis: ${msg.to}`, fog: `I-ai ascuns definițiile: ${msg.to}`, shield: 'Scut pornit pe grila ta', steal: `Ai furat un cuvânt de la ${msg.to}` }[msg.kind];
      setBanner({ text, tone: 'good', until: t + 2500 });
    }
  }, [event]);

  // Punctele câștigate sar din bara de scor; un atac primit zguduie grila ta.
  const myScore = snap.scores[you] ?? 0;
  const raidsOnMe = snap.claims.filter((c) => c.board === you && c.who !== you).length;
  const seen = useRef({ score: myScore, raids: raidsOnMe });
  const [delta, setDelta] = useState<{ value: number; key: number } | null>(null);
  const [raided, setRaided] = useState(0);
  useEffect(() => {
    if (myScore > seen.current.score) setDelta({ value: myScore - seen.current.score, key: Date.now() });
    if (raidsOnMe > seen.current.raids) {
      setRaided(Date.now());
      buzz(60);
    }
    seen.current = { score: myScore, raids: raidsOnMe };
  }, [myScore, raidsOnMe]);

  // Anunță când un adversar iese din meci.
  const outNames = snap.players.filter((p, i) => p.out && i !== you).map((p) => p.name).join(', ');
  const seenOut = useRef(outNames);
  useEffect(() => {
    if (outNames && outNames !== seenOut.current && snap.phase !== 'over') {
      setBanner({ text: `${outNames}: a ieșit din meci`, tone: 'good', until: Date.now() + 3000 });
    }
    seenOut.current = outNames;
  }, [outNames, snap.phase]);

  const now = Date.now();
  const since = now - snap.at;
  const frozen = playing && now < hit.frozenUntil;
  const fogged = playing && now < hit.fogUntil;
  const shield = snap.shieldMs.map((ms) => Math.max(0, ms - since));
  const looks = boards.map((b, i) => lookAt(b, snap.claims.filter((c) => c.board === i), i, you, colorOf));
  const left = playing ? snap.leftMs - since : snap.leftMs;
  const countdown = snap.phase === 'countdown' ? Math.max(1, Math.ceil((snap.startsInMs - since) / 1000)) : 0;
  const energy = snap.energy[you] ?? 0;
  const liveBanner = banner && now < banner.until ? banner : null;
  const nameOf = (i: number) => (snap.players[i]?.out ? 'a ieșit' : snap.players[i]?.online ? snap.players[i].name : 'deconectat');
  const initials = (i: number) => (i === you ? 'TU' : (snap.players[i]?.name ?? '?').slice(0, 2).toUpperCase());
  // Puterile cu țintă lovesc jucătorul pe a cărui grilă ești; de pe grila ta, serverul alege liderul.
  const target = active !== you ? active : undefined;
  const stealable = snap.claims.some((c) => (target === undefined ? c.who !== you : c.who === target) && c.who === c.board);
  const total = snap.scores.reduce((a, b) => a + b, 0);
  // Bara dintre grile: cât din ea e a ta. Pornește de la o parte egală.
  const share = Math.round(((myScore + 10) / (total + 10 * boards.length)) * 100);
  const ranking = boards.map((_, i) => i).sort((a, b) => (snap.scores[b] ?? 0) - (snap.scores[a] ?? 0));
  const outcome = snap.winner === null ? 'Egalitate' : snap.winner === you ? 'Ai câștigat!' : 'Ai pierdut';
  // Revanșa: se poate cât timp mai e cineva în cameră, om conectat sau bot.
  const here = snap.players.filter((p) => !p.out && p.online);
  const stillHere = here.length;
  const wantAgain = here.filter((p) => p.again).length;
  const rematchable = stillHere >= 2 && !snap.players[you]?.out;

  const onLetter = (ch: string) => {
    if (!controls.current[active]?.typeLetter(ch) && playing) setShake(true);
  };

  /** Ce stă lângă (sau sub) o grilă micșorată: cine e, cât are, ce se întâmplă dacă o atingi. */
  const card = (index: number) => {
    const mine = index === you;
    const done = looks[index].owner.size;
    const words = boards[index].words.length;
    const cta = shield[index] > 0 ? `Scut ${Math.ceil(shield[index] / 1000)}s` : mine ? 'Înapoi la grila ta' : 'Atacă: +15';
    if (trio) {
      return (
        <button className={`mini-cap tone-${colorOf(index)}`} onClick={() => setActive(index)}>
          <strong>{mine ? 'Grila ta' : nameOf(index)}</strong>
          <span>{shield[index] > 0 ? cta : mine ? `${done} din ${words}` : `${snap.scores[index]} p · atacă`}</span>
        </button>
      );
    }
    return (
      <button className={`side-card tone-${colorOf(index)}`} onClick={() => setActive(index)}>
        <span className="side-top">
          <span className="avatar">{initials(index)}</span>
          <span className="side-name">
            <strong>{mine ? 'Grila ta' : nameOf(index)}</strong>
            <span>
              {done} din {words} cuvinte luate
            </span>
          </span>
        </span>
        <span className="side-cta">{mine || shield[index] > 0 ? cta : 'Atacă: +15 pe cuvânt'}</span>
      </button>
    );
  };

  // Zona de sus e a adversarilor, cea de jos e a ta. Grila mare ocupă zona ei întreagă,
  // iar cele micșorate își împart cealaltă zonă. Toate rămân montate, ca să nu piardă ce ai tastat.
  const minis = boards.map((_, i) => i).filter((i) => i !== active);
  const place = (index: number): CSSProperties => {
    const bigRow = active === you ? 3 : 1;
    if (index === active) return { gridRow: bigRow, gridColumn: '1 / -1' };
    return { gridRow: bigRow === 3 ? 1 : 3, gridColumn: trio ? minis.indexOf(index) + 1 : '1 / -1' };
  };

  const arenaVars = { '--rows': boards[0].puzzle.rows, '--cols': boards[0].puzzle.cols } as CSSProperties;

  return (
    <main className={`screen duel dark match${trio ? ' is-trio' : ''}${frozen ? ' is-frozen' : ''}`} style={arenaVars}>
      {!connected && snap.phase !== 'over' && (
        <div className="banner banner-float banner-ice" role="status">
          <span>Conexiune pierdută. Se reconectează…</span>
        </div>
      )}

      {connected && liveBanner && (
        <div className={`banner banner-float banner-${liveBanner.tone}`} role="status">
          <span>{liveBanner.text}</span>
          <strong>{Math.max(0, Math.ceil((liveBanner.until - now) / 1000))}s</strong>
        </div>
      )}

      {bubble && !chatOpen && (
        <button className={`chat-pop tone-${colorOf(bubble.from)}`} onClick={() => setChatOpen(true)}>
          <strong>{bubble.name}</strong>
          <span>{bubble.text}</span>
        </button>
      )}

      <div className="arena">
        {boards.map((board, index) => (
          <BoardPane
            key={index}
            board={board}
            index={index}
            look={looks[index]}
            raid={index !== you}
            toneOf={colorOf}
            active={active === index}
            canType={playing && !frozen && !chatOpen && menu === null && active === index && !(index !== you && shield[index] > 0)}
            lockedText={fogged ? 'Ceață! Definițiile revin imediat.' : index !== you && shield[index] > 0 ? `Scut activ: grila e protejată încă ${Math.ceil(shield[index] / 1000)}s` : undefined}
            playing={playing}
            send={send}
            controls={controls}
            focus={() => setActive(index)}
            card={card(index)}
            clueSlot={clueSlot}
            jolt={index === you ? raided : 0}
            shake={shake && active === index}
            onShakeEnd={() => setShake(false)}
            style={place(index)}
          />
        ))}

        <div className="vs" aria-label={`Scor: ${boards.map((_, i) => `${i === you ? 'tu' : snap.players[i]?.name} ${snap.scores[i]}`).join(', ')}`}>
          <span key={`m${myScore}`} className="vs-score tone-me">
            {myScore}
          </span>
          <div className="vs-bar">
            <span className="vs-fill" style={{ width: `${share}%` }} />
            <h1 className={`timer${left < 30_000 && playing ? ' is-low' : ''}`}>{formatTime(left)}</h1>
          </div>
          <span className="vs-rivals">
            {rivals.map((i) => (
              <span key={`${i}-${snap.scores[i]}`} className={`vs-score tone-${colorOf(i)}`}>
                {snap.scores[i]}
              </span>
            ))}
          </span>
          {delta && (
            <span key={delta.key} className="vs-delta" aria-hidden="true">
              +{delta.value}
            </span>
          )}
          <button className="vs-menu vs-chat" aria-label={unread ? `Chat, ${unread} mesaje noi` : 'Chat'} onClick={() => setChatOpen(true)}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 5h16v11H10l-5 4v-4H4z" />
            </svg>
            {unread > 0 && <span className="vs-unread">{unread}</span>}
          </button>
          <button className="vs-menu" aria-label="Meniu" onClick={() => setMenu('menu')}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
              <path d="M5 7h14M5 12h14M5 17h14" />
            </svg>
          </button>
        </div>
      </div>

      <div className="clue-slot" ref={setClueSlot} />

      <div className="attacks" hidden={!snap.settings.attacks}>
        {POWERS.map((p) => (
          <button
            key={p.kind}
            className={`attack attack-${p.kind}`}
            disabled={!playing || energy < p.cost || (p.kind === 'steal' && !stealable) || (p.kind === 'shield' && shield[you] > 0)}
            onClick={() => send({ t: 'attack', kind: p.kind, target })}
          >
            <span className="attack-name">{p.name}</span>
            <span className="attack-cost">{p.cost} energie</span>
          </button>
        ))}
        <div className="energy" aria-label={`Energie ${energy} din ${MAX_ENERGY}`}>
          <div className="energy-pips">
            {Array.from({ length: MAX_ENERGY }, (_, i) => (
              <span key={i} className={i < energy ? 'pip is-on' : 'pip'} />
            ))}
          </div>
        </div>
      </div>

      <Keyboard onLetter={onLetter} onBackspace={() => controls.current[active]?.backspace()} />

      {snap.phase === 'countdown' && (
        <div className="overlay overlay-center" role="status">
          <div className="countdown">
            <span>
              {trio ? 'Adversari' : 'Adversar'}: {rivals.map((i) => snap.players[i]?.name).join(', ')}
            </span>
            <strong key={countdown}>{countdown}</strong>
            <span>
              Pe grila ta: 10 puncte pe cuvânt. Pe grila altcuiva: 15, și cuvântul i se blochează.
              {trio && ' Puterile lovesc jucătorul pe a cărui grilă ești; de pe grila ta, pe cel care conduce.'}
            </span>
          </div>
        </div>
      )}

      {snap.phase === 'over' && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="live-over">
          {snap.winner === you && <Confetti />}
          <div className="sheet">
            <h2 id="live-over">{outcome}</h2>
            {snap.reason === 'left' && <p className="sheet-note">{snap.winner === you ? 'Ceilalți au ieșit din meci.' : 'Ai ieșit din meci.'}</p>}
            <ol className="ranking">
              {ranking.map((i) => (
                <li key={i} className={`tone-${colorOf(i)}`}>
                  <span className="avatar">{initials(i)}</span>
                  <span className="ranking-name">{i === you ? 'Tu' : snap.players[i]?.name}</span>
                  <span className="ranking-raids">{snap.claims.filter((c) => c.who === i && c.board !== i).length} atacuri</span>
                  <strong>{snap.scores[i]}</strong>
                </li>
              ))}
            </ol>
            {rematchable && (
              <button className="primary-btn" disabled={snap.players[you]?.again} onClick={() => send({ t: 'rematch' })}>
                {snap.players[you]?.again ? `Se așteaptă ceilalți (${wantAgain} din ${stillHere})` : wantAgain > 0 ? `Revanșă (${wantAgain} din ${stillHere} vor)` : 'Revanșă'}
              </button>
            )}
            <button className="secondary-btn" onClick={() => setChatOpen(true)}>
              Chat{unread > 0 ? ` (${unread})` : ''}
            </button>
            <button className={rematchable ? 'secondary-btn' : 'primary-btn'} onClick={onLeave}>
              Acasă
            </button>
          </div>
        </div>
      )}

      {chatOpen && (
        <Sheet title="Chat" id="chat-title">
          <ChatPanel messages={chat} you={you} toneOf={colorOf} onSend={onChat} note={chatNote} />
          <button className="primary-btn" onClick={() => setChatOpen(false)}>
            {playing ? 'Înapoi la meci' : 'Închide'}
          </button>
          <button className="text-btn" onClick={toggleMute}>
            {muted ? 'Mesajele noi sunt ascunse · arată-le din nou' : 'Nu-mi mai arăta mesajele noi în timpul meciului'}
          </button>
        </Sheet>
      )}

      {menu === 'menu' && (
        <Sheet title="Meniu" id="menu-title">
          <p className="sheet-note">Meciul nu se oprește: ceasul merge cât timp ai meniul deschis.</p>
          <button className="primary-btn" onClick={() => setMenu(null)}>
            Înapoi la meci
          </button>
          <button className="secondary-btn" onClick={() => setMenu('rules')}>
            Cum se joacă
          </button>
          <button className="secondary-btn is-danger" onClick={() => setMenu('leave')}>
            Ieși din meci
          </button>
        </Sheet>
      )}
      {menu === 'rules' && <RulesSheet onClose={() => setMenu(null)} />}
      {menu === 'leave' && (
        <ConfirmSheet
          title="Ieși din meci?"
          text={snap.phase === 'over' ? 'Meciul s-a terminat.' : 'Ieșirea contează ca abandon: nu mai poți reveni în acest meci.'}
          confirm="Ieși din meci"
          cancel="Rămân"
          onConfirm={onLeave}
          onCancel={() => setMenu(null)}
        />
      )}
    </main>
  );
}

/* ---------- o grilă din arenă (a ta sau a unui adversar) ---------- */

interface PaneProps {
  board: Board;
  index: number;
  look: BoardLook;
  /** Grila altcuiva: ce rezolvi aici e atac. */
  raid: boolean;
  toneOf: (who: number) => Tone;
  active: boolean;
  canType: boolean;
  /** Text afișat în locul definiției (ceață, scut). */
  lockedText?: string;
  playing: boolean;
  send: (msg: ClientMsg) => void;
  controls: MutableRefObject<(Controls | null)[]>;
  /** Aduce grila în față. */
  focus: () => void;
  /** Eticheta jucătorului, afișată lângă grilă cât timp e micșorată. */
  card: ReactNode;
  /** Locul de sub arenă unde grila activă își afișează definiția. */
  clueSlot: HTMLElement | null;
  /** Se schimbă când grila primește un atac: o zguduie scurt. */
  jolt: number;
  shake: boolean;
  onShakeEnd: () => void;
  /** Locul grilei în arenă. */
  style: CSSProperties;
}

function BoardPane({ board, index, look, raid, toneOf, active, canType, lockedText, playing, send, controls, focus, card, clueSlot, jolt, shake, onShakeEnd, style }: PaneProps) {
  const editRef = useRef<(cell: number) => boolean>(() => false);
  editRef.current = (c) => look.revealed[c] === undefined && !look.blocked[c];
  const cw = useCrossword(board, (c) => editRef.current(c), canType);
  const { entries, sel, fill, stepWord, typeLetter, backspace } = cw;

  useEffect(() => {
    controls.current[index] = { typeLetter, backspace };
  }, [controls, index, typeLetter, backspace]);

  // Cuvintele la vedere apar cu literele corecte; cursorul pleacă de pe cuvintele deja luate.
  useEffect(() => {
    const cells: number[] = [];
    look.revealed.forEach((who, i) => {
      if (who !== undefined && entries[i] !== answerAt(board, i)) cells.push(i);
    });
    if (cells.length) fill(cells, cells.map((i) => answerAt(board, i)));
    if (playing && look.owner.has(sel.word) && look.owner.size < board.words.length) stepWord(1, (w) => look.owner.has(w));
  }, [board, look, entries, sel.word, playing, fill, stepWord]);

  // Un cuvânt completat corect se anunță serverului o singură dată; el decide cine a fost primul.
  const announced = useRef(new Set<number>());
  useEffect(() => {
    if (!playing) return;
    for (const w of board.words) {
      if (!look.owner.has(w.id) && !announced.current.has(w.id) && isWordCorrect(board, w, entries)) {
        announced.current.add(w.id);
        send({ t: 'claim', board: index, word: w.id });
        // Dacă serverul refuză (de exemplu grila are scut), cuvântul poate fi anunțat din nou mai târziu.
        setTimeout(() => announced.current.delete(w.id), 3000);
      }
    }
  }, [board, entries, index, look, playing, send]);

  // Pe grila ta, ce ți-au luat alții e blocat. Pe grila altcuiva, fiecare cuvânt are culoarea celui care l-a luat.
  const wordTone = (w: number): Tone | undefined => {
    const who = look.owner.get(w);
    if (who === undefined) return undefined;
    return !raid && who !== index ? 'blocked' : toneOf(who);
  };
  const skip = (w: number) => look.owner.has(w);
  const selBlocked = !raid && wordTone(sel.word) === 'blocked';
  const cls = ['arena-row', active ? 'is-focus' : 'is-mini', `tone-${toneOf(index)}`, shake && 'is-blocked'].filter(Boolean).join(' ');

  return (
    <div className={cls} style={style} onAnimationEnd={(e) => e.target === e.currentTarget && onShakeEnd()}>
      <div key={jolt} className={`arena-board${jolt ? ' is-jolted' : ''}`}>
        <BoardView board={board} entries={entries} sel={active ? sel : { word: -1, cell: -1 }} cellTone={(c) => look.tones[c]} wordTone={wordTone} onCell={cw.selectCell} />
        {!active && <button className="arena-cover" aria-label={raid ? 'Treci pe această grilă ca să ataci' : 'Treci pe grila ta'} onClick={focus} />}
      </div>
      {!active && card}
      {active &&
        clueSlot &&
        createPortal(
          <ClueCard
            word={board.words[sel.word]}
            onPrev={() => stepWord(-1, skip)}
            onNext={() => stepWord(1, skip)}
            hiddenText={lockedText ?? (selBlocked ? 'Blocat: altcineva l-a rezolvat înaintea ta.' : undefined)}
          />,
          clueSlot,
        )}
    </div>
  );
}
