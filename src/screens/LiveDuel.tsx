import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { type Board, type Puzzle, answerAt, buildBoard, isWordCorrect } from '../game/board';
import { type DuelSettings, describeSettings, saveName, savedName } from '../game/api';
import { type AttackKind, type ClientMsg, type LiveState, type ServerMsg, liveUrl, saveToken, savedToken, useLiveSocket } from '../game/live';
import { useCrossword } from '../game/useCrossword';
import { BoardView, type Tone } from '../components/BoardView';
import { ClueCard } from '../components/ClueCard';
import { Keyboard } from '../components/Keyboard';
import { formatTime } from '../game/format';
import { NameField, ShareLink } from './Challenge';

/** Costurile sunt verificate de server; aici sunt doar pentru afișare. */
const COST: Record<AttackKind, number> = { freeze: 2, fog: 3, steal: 5 };
const MAX_ENERGY = 5;

export type LiveEntry = { kind: 'host'; puzzle: Puzzle; settings: DuelSettings; name: string } | { kind: 'guest'; room: string };

interface Props {
  entry: LiveEntry;
  puzzles: Puzzle[];
  onHome: () => void;
}

type Snap = LiveState & { at: number };
type Peek = Extract<ServerMsg, { t: 'peek' }>;
type GameEvent = { seq: number; msg: Extract<ServerMsg, { t: 'hit' | 'did' }> };

const ERRORS: Record<string, string> = {
  not_found: 'Camera nu mai există. Cere un link nou.',
  full: 'Duelul a început deja sau camera e plină.',
  invalid: 'Ceva n-a mers la crearea camerei.',
};

export function LiveDuel({ entry, puzzles, onHome }: Props) {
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
    return { t: 'create', name: entry.name, puzzleId: entry.puzzle.id, words: entry.puzzle.words.length, settings: entry.settings };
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
        setSnap({ ...msg, at: Date.now() });
        break;
      case 'peek':
        setPeek(msg);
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

  const puzzleId = snap?.puzzleId ?? peek?.puzzleId;
  const puzzle = puzzles.find((p) => p.id === puzzleId);
  const board = useMemo(() => (puzzle ? buildBoard(puzzle) : null), [puzzle]);

  if (error || (puzzleId && !puzzle)) {
    return (
      <main className="screen challenge">
        <header className="challenge-head">
          <h1>Ups</h1>
          <p role="alert">{error || 'Integrama acestui duel nu mai există.'}</p>
        </header>
        <button className="secondary-btn push-down" onClick={onHome}>
          Acasă
        </button>
      </main>
    );
  }

  // Invitatul, înainte să intre: vede cine îl cheamă și cu ce reguli.
  if (!snap && peek && puzzle) {
    const join = () => {
      const clean = name.trim();
      saveName(clean);
      if (entry.kind === 'guest') send({ t: 'join', room: entry.room, name: clean });
    };
    return (
      <main className="screen challenge">
        <header className="challenge-head">
          <p className="eyebrow">
            Integrama {puzzle.title} · {describeSettings(peek.settings)}
          </p>
          <h1>{peek.host} te invită la duel</h1>
          <p>{peek.open ? 'Jucați aceeași grilă, în același timp. Meciul pornește imediat ce intri.' : ERRORS.full}</p>
        </header>
        {peek.open && (
          <>
            <NameField value={name} onChange={setName} />
            <button className="primary-btn" onClick={join}>
              Intră în duel
            </button>
          </>
        )}
        <button className="secondary-btn push-down" onClick={onHome}>
          Acasă
        </button>
      </main>
    );
  }

  if (!snap || you === null || !board || !puzzle) {
    return (
      <main className="screen challenge">
        <header className="challenge-head">
          <h1>Se conectează…</h1>
        </header>
        <button className="secondary-btn push-down" onClick={onHome}>
          Acasă
        </button>
      </main>
    );
  }

  if (snap.phase === 'lobby') {
    return (
      <main className="screen challenge">
        <header className="challenge-head">
          <p className="eyebrow">
            Integrama {puzzle.title} · {describeSettings(snap.settings)}
          </p>
          <h1>Trimite linkul</h1>
          <p>Meciul pornește singur, pentru amândoi, în clipa în care prietenul intră.</p>
        </header>
        <ShareLink url={liveUrl(snap.room)} text={`Hai la un duel de integrame, ${puzzle.title}. Te aștept în cameră.`} cta="Trimite invitația" />
        <div className="waiting" role="status">
          <span className="waiting-dot" />
          Se așteaptă adversarul…
        </div>
        <button className="secondary-btn push-down" onClick={onHome}>
          Renunță
        </button>
      </main>
    );
  }

  return <LiveBoard board={board} snap={snap} you={you} send={send} event={event} onHome={onHome} />;
}

/* ---------- meciul propriu-zis ---------- */

interface BoardProps {
  board: Board;
  snap: Snap;
  you: number;
  send: (msg: ClientMsg) => void;
  event: GameEvent | null;
  onHome: () => void;
}

function LiveBoard({ board, snap, you, send, event, onHome }: BoardProps) {
  const them = 1 - you;
  const playing = snap.phase === 'playing';
  const [hit, setHit] = useState<{ frozenWord: number | null; frozenUntil: number; fogUntil: number }>({ frozenWord: null, frozenUntil: 0, fogUntil: 0 });
  const [banner, setBanner] = useState<{ text: string; tone: 'ice' | 'fog' | 'good'; until: number } | null>(null);
  const [shake, setShake] = useState(false);

  // Ceasul și bannerele se redesenează local, între două mesaje de la server.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (snap.phase === 'over') return;
    const id = setInterval(rerender, 250);
    return () => clearInterval(id);
  }, [snap.phase]);

  const now = Date.now();
  const owner = new Map(snap.claims.map((c) => [c.word, c.who]));
  const isOwned = (word: number) => owner.has(word);

  // Fiecare căsuță aparține primului care a luat un cuvânt ce trece prin ea.
  const cellOwner: (number | undefined)[] = [];
  for (const c of snap.claims) {
    for (const i of board.words[c.word]?.cells ?? []) cellOwner[i] ??= c.who;
  }
  const frozen = hit.frozenWord !== null && now < hit.frozenUntil;
  const frozenCells = new Set(frozen ? board.words[hit.frozenWord!].cells.filter((c) => cellOwner[c] === undefined) : []);

  const editRef = useRef<(cell: number) => boolean>(() => false);
  editRef.current = (c) => cellOwner[c] === undefined && !frozenCells.has(c);
  const cw = useCrossword(board, (c) => editRef.current(c), playing);
  const { entries, sel, fill, stepWord } = cw;

  // Cuvintele luate (de oricine) apar pe grilă cu literele corecte.
  useEffect(() => {
    const cells: number[] = [];
    for (const c of snap.claims) {
      for (const i of board.words[c.word]?.cells ?? []) {
        if (entries[i] !== answerAt(board, i) && !cells.includes(i)) cells.push(i);
      }
    }
    if (cells.length) fill(cells, cells.map((i) => answerAt(board, i)));
    const taken = new Set(snap.claims.map((c) => c.word));
    if (playing && taken.has(sel.word)) stepWord(1, (w) => taken.has(w));
  }, [board, snap.claims, entries, sel.word, playing, fill, stepWord]);

  // Un cuvânt completat corect se anunță serverului o singură dată; el decide cine a fost primul.
  const announced = useRef(new Set<number>());
  useEffect(() => {
    if (!playing) return;
    const taken = new Set(snap.claims.map((c) => c.word));
    for (const w of board.words) {
      if (!taken.has(w.id) && !announced.current.has(w.id) && isWordCorrect(board, w, entries)) {
        announced.current.add(w.id);
        send({ t: 'claim', word: w.id });
      }
    }
  }, [board, entries, playing, snap.claims, send]);

  // Atacuri primite și confirmări pentru cele date.
  const selWord = useRef(sel.word);
  selWord.current = sel.word;
  useEffect(() => {
    if (!event) return;
    const t = Date.now();
    const { msg } = event;
    if (msg.t === 'hit' && msg.kind === 'freeze') {
      setHit((h) => ({ ...h, frozenWord: selWord.current, frozenUntil: t + msg.ms }));
      setBanner({ text: `${msg.by} ți-a înghețat un cuvânt`, tone: 'ice', until: t + msg.ms });
    } else if (msg.t === 'hit') {
      setHit((h) => ({ ...h, fogUntil: t + msg.ms }));
      setBanner({ text: `${msg.by} ți-a ascuns definiția`, tone: 'fog', until: t + msg.ms });
    } else {
      const text = msg.kind === 'freeze' ? `I-ai înghețat un cuvânt: ${msg.to}` : msg.kind === 'fog' ? `I-ai ascuns definiția: ${msg.to}` : `Ai furat un cuvânt de la ${msg.to}`;
      setBanner({ text, tone: 'good', until: t + 2500 });
    }
  }, [event]);

  const mine = snap.claims.filter((c) => c.who === you).length;
  const theirs = snap.claims.length - mine;
  const total = board.words.length;
  const energy = snap.energy[you] ?? 0;
  const opponent = snap.players[them];
  const left = playing ? snap.leftMs - (now - snap.at) : snap.leftMs;
  const countdown = snap.phase === 'countdown' ? Math.max(1, Math.ceil((snap.startsInMs - (now - snap.at)) / 1000)) : 0;
  const fogged = playing && now < hit.fogUntil;
  const liveBanner = banner && now < banner.until ? banner : null;
  const tone = (who: number | undefined): Tone | undefined => (who === undefined ? undefined : who === you ? 'me' : 'bot');
  const outcome = snap.winner === null ? 'Egalitate' : snap.winner === you ? 'Ai câștigat!' : 'Ai pierdut';
  const attack = (kind: AttackKind) => send({ t: 'attack', kind });

  const onLetter = (ch: string) => {
    if (!cw.typeLetter(ch) && playing) setShake(true);
  };

  return (
    <main className="screen duel dark">
      <div className="duel-slot">
        <h1 className={liveBanner ? 'duel-title is-hidden' : 'duel-title'}>Duel live · {describeSettings(snap.settings)}</h1>
        {liveBanner && (
          <div className={`banner banner-${liveBanner.tone}`} role="status">
            <span>{liveBanner.text}</span>
            <strong>{Math.max(0, Math.ceil((liveBanner.until - now) / 1000))}s</strong>
          </div>
        )}
      </div>

      <header className="duel-head">
        <div className="player">
          <div className="avatar avatar-me">TU</div>
          <div className="player-info">
            <span className="player-name name-me">{snap.players[you]?.name}</span>
            <span className="player-score">{mine}</span>
          </div>
        </div>
        <div className={`timer${left < 30_000 && playing ? ' is-low' : ''}`}>{formatTime(left)}</div>
        <div className="player player-right">
          <div className="player-info">
            <span className="player-name name-bot">{opponent?.online ? opponent.name : 'deconectat'}</span>
            <span className="player-score">{theirs}</span>
          </div>
          <div className="avatar avatar-bot">{(opponent?.name ?? '?').slice(0, 2).toUpperCase()}</div>
        </div>
      </header>

      <div className="score-bar" aria-label={`Scor ${mine} la ${theirs} din ${total} cuvinte`}>
        {board.words.map((_, i) => (
          <span key={i} className={i < mine ? 'seg seg-me' : i >= total - theirs ? 'seg seg-bot' : 'seg'} />
        ))}
      </div>

      <div className={shake ? 'board-wrap is-blocked' : 'board-wrap'} onAnimationEnd={(e) => e.target === e.currentTarget && setShake(false)}>
        <BoardView
          board={board}
          entries={entries}
          sel={sel}
          cellTone={(c) => tone(cellOwner[c]) ?? (frozenCells.has(c) ? 'frozen' : undefined)}
          wordTone={(w) => tone(owner.get(w))}
          onCell={cw.selectCell}
        />
      </div>

      <ClueCard
        word={board.words[sel.word]}
        onPrev={() => stepWord(-1, isOwned)}
        onNext={() => stepWord(1, isOwned)}
        hiddenText={fogged ? 'Ceață! Definiția revine imediat.' : undefined}
      />

      <div className="attacks" hidden={!snap.settings.attacks}>
        <button className="attack attack-ice" disabled={!playing || energy < COST.freeze} onClick={() => attack('freeze')}>
          <span className="attack-name">Îngheț</span>
          <span className="attack-cost">{COST.freeze} energie</span>
        </button>
        <button className="attack attack-fog" disabled={!playing || energy < COST.fog} onClick={() => attack('fog')}>
          <span className="attack-name">Ceață</span>
          <span className="attack-cost">{COST.fog} energie</span>
        </button>
        <button className="attack attack-steal" disabled={!playing || energy < COST.steal || theirs === 0} onClick={() => attack('steal')}>
          <span className="attack-name">Fur</span>
          <span className="attack-cost">{COST.steal} energie</span>
        </button>
        <div className="energy" aria-label={`Energie ${energy} din ${MAX_ENERGY}`}>
          <div className="energy-pips">
            {Array.from({ length: MAX_ENERGY }, (_, i) => (
              <span key={i} className={i < energy ? 'pip is-on' : 'pip'} />
            ))}
          </div>
          <span className="energy-label">
            {energy} din {MAX_ENERGY}
          </span>
        </div>
      </div>

      <Keyboard onLetter={onLetter} onBackspace={cw.backspace} />

      {snap.phase === 'countdown' && (
        <div className="overlay overlay-center" role="status">
          <div className="countdown">
            <span>{opponent?.name} a intrat</span>
            <strong key={countdown}>{countdown}</strong>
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
                <strong>{mine}</strong>
                <span>cuvintele tale</span>
              </div>
              <div>
                <strong>{theirs}</strong>
                <span>{opponent?.name}</span>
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
