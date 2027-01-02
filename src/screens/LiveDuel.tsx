import { type MutableRefObject, type ReactNode, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { type Board, answerAt, buildBoard, isWordCorrect } from '../game/board';
import { type DuelSettings, describeSettings, saveName, savedName } from '../game/api';
import { type AttackKind, type Claim, type ClientMsg, type LiveState, type ServerMsg, liveUrl, saveToken, savedToken, useLiveSocket } from '../game/live';
import { useCrossword } from '../game/useCrossword';
import { BoardView, MiniBoard, type Tone } from '../components/BoardView';
import { ClueCard } from '../components/ClueCard';
import { Keyboard } from '../components/Keyboard';
import { formatTime } from '../game/format';
import { NameField, ShareLink } from './Invite';

/** Costurile sunt verificate de server; aici sunt doar pentru afișare. */
const POWERS: { kind: AttackKind; name: string; cost: number }[] = [
  { kind: 'freeze', name: 'Îngheț', cost: 2 },
  { kind: 'fog', name: 'Ceață', cost: 2 },
  { kind: 'shield', name: 'Scut', cost: 3 },
  { kind: 'steal', name: 'Fur', cost: 5 },
];
const MAX_ENERGY = 5;

export type LiveEntry = { kind: 'host'; settings: DuelSettings; name: string; bot: boolean } | { kind: 'guest'; room: string };

interface Props {
  entry: LiveEntry;
  onHome: () => void;
}

type Snap = LiveState & { at: number };
type Peek = Extract<ServerMsg, { t: 'peek' }>;
type GameEvent = { seq: number; msg: Extract<ServerMsg, { t: 'hit' | 'did' | 'note' }> };

const ERRORS: Record<string, string> = {
  not_found: 'Camera nu mai există. Cere un link nou.',
  full: 'Duelul a început deja sau camera e plină.',
  invalid: 'Ceva n-a mers la crearea camerei.',
};

export function LiveDuel({ entry, onHome }: Props) {
  const [snap, setSnap] = useState<Snap | null>(null);
  const [you, setYou] = useState<number | null>(null);
  const [peek, setPeek] = useState<Peek | null>(null);
  const [error, setError] = useState('');
  const [event, setEvent] = useState<GameEvent | null>(null);
  const [name, setName] = useState(savedName);

  // Biletul de revenire: îl avem dacă am mai fost în camera asta (refresh, conexiune căzută).
  const seat = useRef<{ room: string; token: string } | null>(
    entry.kind === 'guest' && savedToken(entry.room) ? { room: entry.room, token: savedToken(entry.room)! } : null,
  );

  const hello = (): ClientMsg => {
    if (seat.current) return { t: 'rejoin', ...seat.current };
    if (entry.kind === 'guest') return { t: 'peek', room: entry.room };
    return { t: 'create', name: entry.name, settings: entry.settings, bot: entry.bot };
  };

  const send = useLiveSocket(hello, (msg) => {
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
        break;
      case 'peek':
        setPeek(msg);
        break;
      case 'hit':
      case 'did':
      case 'note':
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

  const shell = (title: string, body: ReactNode, back = 'Acasă') => (
    <main className="screen challenge">
      <header className="challenge-head">{title && <h1>{title}</h1>}</header>
      {body}
      <button className="secondary-btn push-down" onClick={onHome}>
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
          <p>{peek.open ? 'Fiecare primește grila lui. Rezolvi pe a ta, ataci pe a adversarului. Meciul pornește imediat ce intri.' : ERRORS.full}</p>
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

  if (!snap || you === null || !boards) return shell('Se conectează…', null);

  if (snap.phase === 'lobby') {
    return shell(
      '',
      <>
        <header className="challenge-head">
          <p className="eyebrow">{describeSettings(snap.settings)}</p>
          <h1>Trimite linkul</h1>
          <p>Meciul pornește singur, pentru amândoi, în clipa în care prietenul intră.</p>
        </header>
        <ShareLink url={liveUrl(snap.room)} text="Hai la un duel de integrame. Te aștept în cameră." cta="Trimite invitația" />
        <div className="waiting" role="status">
          <span className="waiting-dot" />
          Se așteaptă adversarul…
        </div>
      </>,
      'Renunță',
    );
  }

  return <Match boards={boards} snap={snap} you={you} send={send} event={event} onHome={onHome} />;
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
 * Pe grila ta, cuvintele luate de adversar sunt blocate și rămân ascunse.
 * Pe grila adversarului vezi tot ce s-a rezolvat, de oricare dintre voi.
 */
function lookAt(board: Board, claims: Claim[], boardIndex: number, you: number): BoardLook {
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
  const tones = board.cells.map((_, i): Tone | undefined => (revealed[i] !== undefined ? (revealed[i] === you ? 'me' : 'bot') : blocked[i] ? 'blocked' : undefined));
  return { owner, revealed, blocked, tones };
}

/* ---------- meciul ---------- */

interface MatchProps {
  boards: Board[];
  snap: Snap;
  you: number;
  send: (msg: ClientMsg) => void;
  event: GameEvent | null;
  onHome: () => void;
}

type Controls = { typeLetter: (ch: string) => boolean; backspace: () => void };

function Match({ boards, snap, you, send, event, onHome }: MatchProps) {
  const them = 1 - you;
  const playing = snap.phase === 'playing';
  const [active, setActive] = useState(you);
  const [hit, setHit] = useState({ frozenUntil: 0, fogUntil: 0 });
  const [banner, setBanner] = useState<{ text: string; tone: 'ice' | 'fog' | 'good'; until: number } | null>(null);
  const [shake, setShake] = useState(false);
  const controls = useRef<(Controls | null)[]>([null, null]);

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
    } else if (msg.t === 'hit') {
      setHit((h) => ({ ...h, fogUntil: t + msg.ms }));
      setBanner({ text: `${msg.by} ți-a ascuns definițiile`, tone: 'fog', until: t + msg.ms });
    } else if (msg.t === 'note') {
      setBanner({ text: 'Grila adversarului are scut', tone: 'ice', until: t + 2000 });
    } else {
      const text = { freeze: `Îngheț trimis: ${msg.to}`, fog: `I-ai ascuns definițiile: ${msg.to}`, shield: 'Scut pornit pe grila ta', steal: `Ai furat un cuvânt de la ${msg.to}` }[msg.kind];
      setBanner({ text, tone: 'good', until: t + 2500 });
    }
  }, [event]);

  const now = Date.now();
  const since = now - snap.at;
  const frozen = playing && now < hit.frozenUntil;
  const fogged = playing && now < hit.fogUntil;
  const shield = snap.shieldMs.map((ms) => Math.max(0, ms - since));
  const looks = boards.map((b, i) => lookAt(b, snap.claims.filter((c) => c.board === i), i, you));
  const left = playing ? snap.leftMs - since : snap.leftMs;
  const countdown = snap.phase === 'countdown' ? Math.max(1, Math.ceil((snap.startsInMs - since) / 1000)) : 0;
  const energy = snap.energy[you] ?? 0;
  const opponent = snap.players[them];
  const liveBanner = banner && now < banner.until ? banner : null;
  const stealable = snap.claims.some((c) => c.who === them && c.board === them);
  const outcome = snap.winner === null ? 'Egalitate' : snap.winner === you ? 'Ai câștigat!' : 'Ai pierdut';

  const onLetter = (ch: string) => {
    if (!controls.current[active]?.typeLetter(ch) && playing) setShake(true);
  };

  const tab = (index: number) => {
    const done = looks[index].owner.size;
    const total = boards[index].words.length;
    return (
      <button className="tab" aria-pressed={active === index} onClick={() => setActive(index)}>
        <MiniBoard board={boards[index]} tones={looks[index].tones} />
        <span className="tab-text">
          <strong>{index === you ? 'Grila ta' : 'Atacă'}</strong>
          <span>
            {index === you ? `${done} din ${total}` : `+15 pe cuvânt`}
            {shield[index] > 0 && ` · scut ${Math.ceil(shield[index] / 1000)}s`}
          </span>
        </span>
      </button>
    );
  };

  return (
    <main className="screen duel dark match">
      {liveBanner && (
        <div className={`banner banner-float banner-${liveBanner.tone}`} role="status">
          <span>{liveBanner.text}</span>
          <strong>{Math.max(0, Math.ceil((liveBanner.until - now) / 1000))}s</strong>
        </div>
      )}

      <header className="duel-head">
        <div className="player">
          <div className="avatar avatar-me">TU</div>
          <div className="player-info">
            <span className="player-name name-me">{snap.players[you]?.name}</span>
            <span className="player-score">{snap.scores[you]}</span>
          </div>
        </div>
        <h1 className={`timer${left < 30_000 && playing ? ' is-low' : ''}`}>{formatTime(left)}</h1>
        <div className="player player-right">
          <div className="player-info">
            <span className="player-name name-bot">{opponent?.online ? opponent.name : 'deconectat'}</span>
            <span className="player-score">{snap.scores[them]}</span>
          </div>
          <div className="avatar avatar-bot">{(opponent?.name ?? '?').slice(0, 2).toUpperCase()}</div>
        </div>
      </header>

      <div className="tabs">
        {tab(you)}
        {tab(them)}
      </div>

      <div className={`board-wrap${shake ? ' is-blocked' : ''}${frozen ? ' is-frozen' : ''}`} onAnimationEnd={(e) => e.target === e.currentTarget && setShake(false)}>
        {boards.map((board, i) => (
          <BoardPane
            key={i}
            board={board}
            index={i}
            look={looks[i]}
            raid={i !== you}
            active={active === i}
            canType={playing && !frozen && active === i && !(i !== you && shield[i] > 0)}
            lockedText={fogged ? 'Ceață! Definițiile revin imediat.' : i !== you && shield[i] > 0 ? `Scut activ: grila e protejată încă ${Math.ceil(shield[i] / 1000)}s` : undefined}
            playing={playing}
            send={send}
            controls={controls}
          />
        ))}
      </div>

      <div className="attacks" hidden={!snap.settings.attacks}>
        {POWERS.map((p) => (
          <button
            key={p.kind}
            className={`attack attack-${p.kind}`}
            disabled={!playing || energy < p.cost || (p.kind === 'steal' && !stealable) || (p.kind === 'shield' && shield[you] > 0)}
            onClick={() => send({ t: 'attack', kind: p.kind })}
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
            <span>Adversar: {opponent?.name}</span>
            <strong key={countdown}>{countdown}</strong>
            <span>Pe grila ta: 10 puncte pe cuvânt. Pe grila adversarului: 15, și cuvântul i se blochează.</span>
          </div>
        </div>
      )}

      {snap.phase === 'over' && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="live-over">
          <div className="sheet">
            <h2 id="live-over">{outcome}</h2>
            {snap.reason === 'left' && <p className="sheet-note">{snap.winner === you ? 'Adversarul a ieșit din meci.' : 'Ai fost deconectat prea mult timp.'}</p>}
            <div className="sheet-stats">
              <div>
                <strong>{snap.scores[you]}</strong>
                <span>punctele tale</span>
              </div>
              <div>
                <strong>{snap.scores[them]}</strong>
                <span>{opponent?.name}</span>
              </div>
              <div>
                <strong>{snap.claims.filter((c) => c.who === you && c.board !== you).length}</strong>
                <span>atacuri reușite</span>
              </div>
            </div>
            <button className="primary-btn" onClick={onHome}>
              Acasă
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

/* ---------- o grilă din meci (a ta sau a adversarului) ---------- */

interface PaneProps {
  board: Board;
  index: number;
  look: BoardLook;
  /** Grila adversarului: ce rezolvi aici e atac. */
  raid: boolean;
  active: boolean;
  canType: boolean;
  /** Text afișat în locul definiției (ceață, scut). */
  lockedText?: string;
  playing: boolean;
  send: (msg: ClientMsg) => void;
  controls: MutableRefObject<(Controls | null)[]>;
}

function BoardPane({ board, index, look, raid, active, canType, lockedText, playing, send, controls }: PaneProps) {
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

  const wordTone = (w: number): Tone | undefined => {
    const who = look.owner.get(w);
    if (who === undefined) return undefined;
    // Pe grila adversarului: ce a rezolvat el e albastru, atacurile tale sunt portocalii.
    // Pe grila ta: ce ai rezolvat e portocaliu, ce ți-a luat el e blocat.
    return raid ? (who === index ? 'bot' : 'me') : who === index ? 'me' : 'blocked';
  };
  const skip = (w: number) => look.owner.has(w);
  const selBlocked = !raid && look.owner.has(sel.word) && wordTone(sel.word) === 'blocked';

  return (
    <div className="pane" hidden={!active}>
      <BoardView board={board} entries={entries} sel={sel} cellTone={(c) => look.tones[c]} wordTone={wordTone} onCell={cw.selectCell} />
      <ClueCard
        word={board.words[sel.word]}
        onPrev={() => stepWord(-1, skip)}
        onNext={() => stepWord(1, skip)}
        hiddenText={lockedText ?? (selBlocked ? 'Blocat: adversarul l-a rezolvat înaintea ta.' : undefined)}
      />
    </div>
  );
}
