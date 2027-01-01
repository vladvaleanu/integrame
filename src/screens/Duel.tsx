import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { type Board, type Puzzle, answerAt, buildBoard, isWordCorrect } from '../game/board';
import { useCrossword } from '../game/useCrossword';
import { BoardView, type Tone } from '../components/BoardView';
import { ClueCard } from '../components/ClueCard';
import { Keyboard } from '../components/Keyboard';
import { formatTime } from '../game/format';
import type { DuelSettings, RunClaim } from '../game/api';

interface Props {
  puzzle: Puzzle;
  onHome: () => void;
  /** Butonul principal de la final: revanșă contra botului sau clasamentul provocării. */
  onAgain: () => void;
  againLabel?: string;
  /** Cursa înregistrată a unui jucător real. Fără ea, adversarul e botul. */
  opponent?: { name: string; claims: RunClaim[] };
  onFinish?: (result: { mine: number; theirs: number; ms: number }) => void;
  /** Setările alese de cel care a trimis provocarea. Fără ele se aplică cele din RULES. */
  settings?: DuelSettings;
}

type Who = 'me' | 'bot';
type Phase = 'ready' | 'playing' | 'over';

/* Parametrii duelului. În produsul final vin din aplicația de admin. */
const RULES = {
  durationMs: 180_000,
  maxEnergy: 5,
  startEnergy: 1,
  energyEveryMs: 12_000,
  cost: { freeze: 2, fog: 3, steal: 5 },
  freezeBotMs: 7_000,
  fogBotMs: 9_000,
  botBaseMs: 9_000,
  botPerLetterMs: 1_400,
  botJitterMs: 6_000,
  botAttackMinMs: 22_000,
  botAttackJitterMs: 10_000,
  freezeMeMs: 5_000,
  fogMeMs: 6_000,
};

const BOT_NAME = 'mara_bot';

interface Banner {
  text: string;
  tone: 'ice' | 'fog' | 'good';
  until: number;
}

/** Starea simulării. Trăiește într-un ref, ca bucla de joc să nu depindă de re-randări. */
interface Sim {
  claims: { word: number; who: Who }[];
  energy: number;
  energyAt: number;
  endsAt: number;
  last: number;
  /** clock și delay contează doar pentru o cursă înregistrată: ceasul ei și cât a fost întârziată. */
  bot: { target: number | null; progress: number; need: number; frozenUntil: number; nextAttackAt: number; clock: number; delay: number };
  startedAt: number;
  overAt: number;
  me: { frozenWord: number | null; frozenUntil: number; fogUntil: number };
  banner: Banner | null;
}

function newSim(): Sim {
  return {
    claims: [],
    energy: RULES.startEnergy,
    energyAt: 0,
    endsAt: 0,
    last: 0,
    bot: { target: null, progress: 0, need: 0, frozenUntil: 0, nextAttackAt: 0, clock: 0, delay: 0 },
    startedAt: 0,
    overAt: 0,
    me: { frozenWord: null, frozenUntil: 0, fogUntil: 0 },
    banner: null,
  };
}

const owned = (sim: Sim, word: number) => sim.claims.some((c) => c.word === word);

/** Fiecare căsuță aparține primului care a luat un cuvânt ce trece prin ea. */
function cellOwners(board: Board, sim: Sim): (Who | null)[] {
  const out: (Who | null)[] = board.cells.map(() => null);
  for (const claim of sim.claims) {
    for (const c of board.words[claim.word].cells) out[c] ??= claim.who;
  }
  return out;
}

export function Duel({ puzzle, onHome, onAgain, againLabel = 'Revanșă', opponent, onFinish, settings }: Props) {
  const duration = settings?.durationMs ?? RULES.durationMs;
  const attacksOn = settings?.attacks ?? true;
  const oppName = opponent?.name ?? BOT_NAME;
  const ghost = useRef(opponent);
  const board = useMemo(() => buildBoard(puzzle), [puzzle]);
  const simRef = useRef<Sim>(newSim());
  const sim = simRef.current;
  const [phase, setPhase] = useState<Phase>('ready');
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [shake, setShake] = useState(false);

  const owners = cellOwners(board, sim);
  const frozenCells = new Set(sim.me.frozenWord === null ? [] : board.words[sim.me.frozenWord].cells.filter((c) => !owners[c]));

  const editRef = useRef<(cell: number) => boolean>(() => false);
  editRef.current = (c) => !owners[c] && !frozenCells.has(c);
  const cw = useCrossword(board, (c) => editRef.current(c), phase === 'playing');
  const live = useRef(cw);
  live.current = cw;

  /** Dă un cuvânt cuiva și, odată cu el, orice alt cuvânt completat de literele lui. */
  const claim = useCallback(
    (who: Who, wordId: number) => {
      const s = simRef.current;
      const entries = live.current.entries.slice();
      const word = board.words[wordId];
      word.cells.forEach((c) => (entries[c] = answerAt(board, c)));
      s.claims.push({ word: wordId, who });
      for (const w of board.words) {
        if (!owned(s, w.id) && isWordCorrect(board, w, entries)) s.claims.push({ word: w.id, who });
      }
      live.current.fill(word.cells, word.cells.map((c) => answerAt(board, c)));
    },
    [board],
  );

  // Cuvintele completate corect de jucător devin ale lui.
  useEffect(() => {
    if (phase !== 'playing') return;
    const s = simRef.current;
    let gained = 0;
    for (const w of board.words) {
      if (!owned(s, w.id) && isWordCorrect(board, w, cw.entries)) {
        s.claims.push({ word: w.id, who: 'me' });
        gained++;
      }
    }
    if (gained) {
      s.energy = Math.min(RULES.maxEnergy, s.energy + gained);
      live.current.stepWord(1, (id) => owned(s, id));
      rerender();
    }
  }, [board, cw.entries, phase]);

  // Bucla de joc: timp, energie, bot.
  useEffect(() => {
    if (phase !== 'playing') return;
    const id = setInterval(() => {
      const s = simRef.current;
      const now = Date.now();
      const dt = now - s.last;
      s.last = now;

      if (now - s.energyAt >= RULES.energyEveryMs) {
        s.energyAt = now;
        s.energy = Math.min(RULES.maxEnergy, s.energy + 1);
      }

      if (s.me.frozenWord !== null && now >= s.me.frozenUntil) s.me.frozenWord = null;
      if (s.banner && now >= s.banner.until) s.banner = null;

      const moveOffTaken = () => {
        // Dacă adversarul a luat cuvântul la care lucra jucătorul, mută-l pe următorul liber.
        if (owned(s, live.current.sel.word)) live.current.stepWord(1, (w) => owned(s, w));
      };

      if (ghost.current && now >= s.bot.frozenUntil) {
        // Cursă înregistrată: cuvintele apar la momentele la care le-a rezolvat jucătorul real.
        s.bot.clock += dt;
        for (const g of ghost.current.claims) {
          if (g.atMs + s.bot.delay <= s.bot.clock && board.words[g.word] && !owned(s, g.word)) {
            claim('bot', g.word);
            moveOffTaken();
          }
        }
      } else if (now >= s.bot.frozenUntil) {
        if (s.bot.target === null || owned(s, s.bot.target)) {
          const free = board.words.filter((w) => !owned(s, w.id));
          const pick = free[Math.floor(Math.random() * free.length)];
          if (pick) {
            s.bot.target = pick.id;
            s.bot.progress = 0;
            s.bot.need = RULES.botBaseMs + pick.answer.length * RULES.botPerLetterMs + Math.random() * RULES.botJitterMs;
          }
        } else {
          s.bot.progress += dt;
          if (s.bot.progress >= s.bot.need) {
            claim('bot', s.bot.target);
            s.bot.target = null;
            moveOffTaken();
          }
        }
      }

      if (!ghost.current && now >= s.bot.nextAttackAt) {
        s.bot.nextAttackAt = now + RULES.botAttackMinMs + Math.random() * RULES.botAttackJitterMs;
        const target = live.current.sel.word;
        if (!owned(s, target) && Math.random() < 0.6) {
          s.me.frozenWord = target;
          s.me.frozenUntil = now + RULES.freezeMeMs;
          s.banner = { text: `${BOT_NAME} ți-a înghețat un cuvânt`, tone: 'ice', until: s.me.frozenUntil };
        } else {
          s.me.fogUntil = now + RULES.fogMeMs;
          s.banner = { text: `${BOT_NAME} ți-a ascuns definiția`, tone: 'fog', until: s.me.fogUntil };
        }
      }

      if (now >= s.endsAt || s.claims.length >= board.words.length) {
        s.overAt = now;
        setPhase('over');
      }
      rerender();
    }, 200);
    return () => clearInterval(id);
  }, [board, claim, phase]);

  const start = () => {
    const now = Date.now();
    const s = simRef.current;
    s.last = now;
    s.startedAt = now;
    s.energyAt = now;
    s.endsAt = now + duration;
    s.bot.nextAttackAt = now + RULES.botAttackMinMs;
    setPhase('playing');
  };

  const spend = (cost: number, act: (s: Sim, now: number) => string) => {
    const s = simRef.current;
    if (phase !== 'playing' || s.energy < cost) return;
    const now = Date.now();
    s.energy -= cost;
    s.banner = { text: act(s, now), tone: 'good', until: now + 2500 };
    rerender();
  };

  const botWords = sim.claims.filter((c) => c.who === 'bot');
  const attackFreeze = () =>
    spend(RULES.cost.freeze, (s, now) => {
      s.bot.frozenUntil = now + RULES.freezeBotMs;
      return `L-ai înghețat pe ${oppName}`;
    });
  const attackFog = () =>
    spend(RULES.cost.fog, (s) => {
      s.bot.need += RULES.fogBotMs;
      s.bot.delay += RULES.fogBotMs;
      return `${oppName} nu-și mai vede definiția`;
    });
  const attackSteal = () => {
    if (botWords.length === 0) return;
    spend(RULES.cost.steal, () => {
      const pick = botWords[Math.floor(Math.random() * botWords.length)];
      pick.who = 'me';
      return `Ai furat ${board.words[pick.word].display ?? board.words[pick.word].answer}`;
    });
  };

  const onLetter = (ch: string) => {
    if (!cw.typeLetter(ch) && phase === 'playing') setShake(true);
  };

  const now = Date.now();
  const mine = sim.claims.filter((c) => c.who === 'me').length;
  const theirs = botWords.length;
  const total = board.words.length;
  const left = phase === 'ready' ? duration : sim.endsAt - now;
  const fogged = phase === 'playing' && now < sim.me.fogUntil;
  const botFrozen = phase === 'playing' && now < sim.bot.frozenUntil;
  const wordOwner = (id: number): Who | undefined => sim.claims.find((c) => c.word === id)?.who;
  const cellTone = (c: number): Tone | undefined => owners[c] ?? (frozenCells.has(c) ? 'frozen' : undefined);
  const skipOwned = (id: number) => owned(sim, id);
  const finish = useRef(onFinish);
  finish.current = onFinish;
  useEffect(() => {
    if (phase !== 'over') return;
    const s = simRef.current;
    finish.current?.({
      mine: s.claims.filter((c) => c.who === 'me').length,
      theirs: s.claims.filter((c) => c.who === 'bot').length,
      ms: s.overAt - s.startedAt,
    });
  }, [phase]);

  const outcome = mine > theirs ? 'Ai câștigat!' : mine < theirs ? 'Ai pierdut' : 'Egalitate';

  return (
    <main className="screen duel dark">
      <div className="duel-slot">
        <h1 className={sim.banner ? 'duel-title is-hidden' : 'duel-title'}>{opponent ? `Provocare · contra ${oppName}` : 'Duel rapid · contra unui bot'}</h1>
        {sim.banner && (
          <div className={`banner banner-${sim.banner.tone}`} role="status">
            <span>{sim.banner.text}</span>
            <strong>{Math.max(0, Math.ceil((sim.banner.until - now) / 1000))}s</strong>
          </div>
        )}
      </div>

      <header className="duel-head">
        <div className="player">
          <div className="avatar avatar-me">TU</div>
          <div className="player-info">
            <span className="player-name name-me">tu</span>
            <span className="player-score">{mine}</span>
          </div>
        </div>
        <div className={`timer${left < 30_000 && phase === 'playing' ? ' is-low' : ''}`}>{formatTime(left)}</div>
        <div className="player player-right">
          <div className="player-info">
            <span className="player-name name-bot">{botFrozen ? 'înghețat' : oppName}</span>
            <span className="player-score">{theirs}</span>
          </div>
          <div className={`avatar avatar-bot${botFrozen ? ' is-frozen' : ''}`}>{oppName.slice(0, 2).toUpperCase()}</div>
        </div>
      </header>

      <div className="score-bar" aria-label={`Scor ${mine} la ${theirs} din ${total} cuvinte`}>
        {board.words.map((_, i) => (
          <span key={i} className={i < mine ? 'seg seg-me' : i >= total - theirs ? 'seg seg-bot' : 'seg'} />
        ))}
      </div>

      <div className={shake ? 'board-wrap is-blocked' : 'board-wrap'} onAnimationEnd={(e) => e.target === e.currentTarget && setShake(false)}>
        <BoardView board={board} entries={cw.entries} sel={cw.sel} cellTone={cellTone} wordTone={wordOwner} onCell={cw.selectCell} />
      </div>

      <ClueCard
        word={board.words[cw.sel.word]}
        onPrev={() => cw.stepWord(-1, skipOwned)}
        onNext={() => cw.stepWord(1, skipOwned)}
        hiddenText={fogged ? 'Ceață! Definiția revine imediat.' : undefined}
      />

      <div className="attacks" hidden={!attacksOn}>
        <button className="attack attack-ice" disabled={sim.energy < RULES.cost.freeze} onClick={attackFreeze}>
          <span className="attack-name">Îngheț</span>
          <span className="attack-cost">{RULES.cost.freeze} energie</span>
        </button>
        <button className="attack attack-fog" disabled={sim.energy < RULES.cost.fog} onClick={attackFog}>
          <span className="attack-name">Ceață</span>
          <span className="attack-cost">{RULES.cost.fog} energie</span>
        </button>
        <button className="attack attack-steal" disabled={sim.energy < RULES.cost.steal || theirs === 0} onClick={attackSteal}>
          <span className="attack-name">Fur</span>
          <span className="attack-cost">{RULES.cost.steal} energie</span>
        </button>
        <div className="energy" aria-label={`Energie ${sim.energy} din ${RULES.maxEnergy}`}>
          <div className="energy-pips">
            {Array.from({ length: RULES.maxEnergy }, (_, i) => (
              <span key={i} className={i < sim.energy ? 'pip is-on' : 'pip'} />
            ))}
          </div>
          <span className="energy-label">
            {sim.energy} din {RULES.maxEnergy}
          </span>
        </div>
      </div>

      <Keyboard onLetter={onLetter} onBackspace={cw.backspace} />

      {phase === 'ready' && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="duel-ready">
          <div className="sheet">
            <h2 id="duel-ready">{opponent ? 'Provocare' : 'Duel rapid'}</h2>
            <ul className="rules">
              <li>
                {opponent
                  ? `Joci contra cursei înregistrate de ${oppName}: cuvintele apar pe grilă exact când au fost rezolvate. Cine completează primul un cuvânt îl ia.`
                  : 'Aceeași grilă pentru amândoi. Cine completează primul un cuvânt îl ia.'}
              </li>
              <li>Câștigă cine are mai multe cuvinte după {formatTime(duration)}.</li>
              <li>{attacksOn ? 'Fiecare cuvânt luat îți dă energie pentru atacuri: Îngheț, Ceață, Fur.' : 'Fără atacuri: contează doar viteza.'}</li>
            </ul>
            <button className="primary-btn" onClick={start}>
              Start
            </button>
            <button className="secondary-btn" onClick={onHome}>
              Înapoi
            </button>
          </div>
        </div>
      )}

      {phase === 'over' && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="duel-over">
          <div className="sheet">
            <h2 id="duel-over">{outcome}</h2>
            <div className="sheet-stats">
              <div>
                <strong>{mine}</strong>
                <span>cuvintele tale</span>
              </div>
              <div>
                <strong>{theirs}</strong>
                <span>{oppName}</span>
              </div>
            </div>
            <button className="primary-btn" onClick={onAgain}>
              {againLabel}
            </button>
            <button className="secondary-btn" onClick={onHome}>
              Acasă
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
