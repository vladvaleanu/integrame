import { useEffect, useMemo, useRef, useState } from 'react';
import { type Puzzle, answerAt, buildBoard, isWordCorrect } from '../game/board';
import { useCrossword } from '../game/useCrossword';
import { BoardView } from '../components/BoardView';
import { ClueCard } from '../components/ClueCard';
import { Keyboard } from '../components/Keyboard';
import { formatTime } from '../game/format';
import { ConfirmSheet, Confetti } from '../components/Sheets';
import { recordSolo } from '../game/account';

interface Props {
  puzzle: Puzzle;
  onHome: () => void;
  onNext?: () => void;
  /** Eticheta butonului „următoarea”: altă grilă din listă sau una nou generată. */
  nextLabel?: string;
}

const HINTS = 3;

export function Solo({ puzzle, onHome, onNext, nextLabel = 'Următoarea integramă' }: Props) {
  const board = useMemo(() => buildBoard(puzzle), [puzzle]);
  const lockedRef = useRef<boolean[]>([]);
  const [finishedIn, setFinishedIn] = useState<number | null>(null);
  const cw = useCrossword(board, (c) => !lockedRef.current[c], finishedIn === null);

  const solved = useMemo(() => board.words.map((w) => isWordCorrect(board, w, cw.entries)), [board, cw.entries]);
  const locked = useMemo(
    () => board.cells.map((c) => c.kind === 'letter' && c.words.some((w) => solved[w])),
    [board, solved],
  );
  lockedRef.current = locked;
  const solvedCount = solved.filter(Boolean).length;
  const done = solvedCount === board.words.length;

  const startedAt = useRef(Date.now());
  const [hints, setHints] = useState(HINTS);
  // Câte indicii au rămas, citit la final când se salvează rezultatul.
  const hintsRef = useRef(HINTS);
  hintsRef.current = hints;
  const [wrong, setWrong] = useState<ReadonlySet<number>>(new Set());
  const [toast, setToast] = useState('');
  const [leaving, setLeaving] = useState(false);
  // Ieșirea cere confirmare doar dacă ai ceva de pierdut.
  const askLeave = () => (finishedIn === null && cw.entries.some(Boolean) ? setLeaving(true) : onHome());

  useEffect(() => {
    if (!done || finishedIn !== null) return;
    const ms = Date.now() - startedAt.current;
    setFinishedIn(ms);
    recordSolo(puzzle.title, ms, HINTS - hintsRef.current);
  }, [done, finishedIn, puzzle.title]);

  // După ce un cuvânt e rezolvat, sari la următorul nerezolvat.
  const { sel, stepWord } = cw;
  useEffect(() => {
    if (!done && solved[sel.word]) stepWord(1, (id) => solved[id]);
  }, [done, solved, sel.word, stepWord]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 1800);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (wrong.size === 0) return;
    const t = setTimeout(() => setWrong(new Set()), 700);
    return () => clearTimeout(t);
  }, [wrong]);

  const check = () => {
    const bad = new Set<number>();
    cw.entries.forEach((e, i) => {
      if (e && !locked[i] && e !== answerAt(board, i)) bad.add(i);
    });
    setWrong(bad);
    setToast(bad.size ? `${bad.size} ${bad.size === 1 ? 'literă greșită' : 'litere greșite'}` : 'Totul e corect până aici');
  };

  const hint = () => {
    if (hints === 0) return setToast('Nu mai ai indicii');
    if (locked[sel.cell]) return;
    cw.typeLetter(answerAt(board, sel.cell));
    setHints(hints - 1);
  };

  const share = async () => {
    const used = HINTS - hints;
    const text = `Integrama ${puzzle.title}: ${formatTime(finishedIn ?? 0)}, ${used === 0 ? 'fără indicii' : `${used} indicii`}. Tu în cât o faci?`;
    try {
      await navigator.clipboard.writeText(text);
      setToast('Rezultat copiat');
    } catch {
      setToast('Nu am putut copia rezultatul');
    }
  };

  const word = board.words[sel.word];

  return (
    <main className="screen solo">
      <header className="top-bar">
        <button className="icon-btn" aria-label="Înapoi" onClick={askLeave}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <div className="top-title">
          <h1>Integrama {puzzle.title}</h1>
          <p>
            {solvedCount} din {board.words.length} cuvinte
          </p>
        </div>
        <div className="level-chip">{puzzle.level}</div>
      </header>

      <BoardView
        board={board}
        entries={cw.entries}
        sel={sel}
        cellTone={(c) => (locked[c] ? 'solved' : undefined)}
        wordTone={(w) => (solved[w] ? 'solved' : undefined)}
        wrong={wrong}
        onCell={cw.selectCell}
      />

      <div className="tools-row">
        <div className="secret" hidden={puzzle.secret.cells.length === 0}>
          <span className="secret-label">Cuvânt secret</span>
          <div className="secret-slots">
            {puzzle.secret.cells.map(([r, c], k) => {
              const idx = r * puzzle.cols + c;
              return (
                <span key={k} className={`secret-slot${locked[idx] ? ' is-found' : ''}`}>
                  {locked[idx] ? answerAt(board, idx) : k + 1}
                </span>
              );
            })}
          </div>
        </div>
        <div className="tool-btns">
          <button className="tool-btn" onClick={hint} aria-label={`Indiciu, ${hints} rămase`}>
            <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" />
            </svg>
            <span className="tool-count">{hints}</span>
          </button>
          <button className="tool-btn" onClick={check} aria-label="Verifică literele">
            <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </button>
        </div>
      </div>

      <ClueCard word={word} onPrev={() => stepWord(-1, (id) => solved[id])} onNext={() => stepWord(1, (id) => solved[id])} />

      <Keyboard onLetter={cw.typeLetter} onBackspace={cw.backspace} />

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}

      {leaving && (
        <ConfirmSheet
          title="Ieși din integramă?"
          text="Ce ai completat până acum se pierde."
          confirm="Ieși"
          cancel="Rămân"
          onConfirm={onHome}
          onCancel={() => setLeaving(false)}
        />
      )}

      {finishedIn !== null && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="solo-done">
          <Confetti />
          <div className="sheet">
            <h2 id="solo-done">Rezolvată!</h2>
            <div className="sheet-stats">
              <div>
                <strong>{formatTime(finishedIn)}</strong>
                <span>timp</span>
              </div>
              <div>
                <strong>{HINTS - hints}</strong>
                <span>indicii folosite</span>
              </div>
              {puzzle.secret.word && (
                <div>
                  <strong>{puzzle.secret.word}</strong>
                  <span>cuvânt secret</span>
                </div>
              )}
            </div>
            <button className="primary-btn" onClick={share}>
              Copiază rezultatul
            </button>
            {onNext && (
              <button className="secondary-btn" onClick={onNext}>
                {nextLabel}
              </button>
            )}
            <button className="secondary-btn" onClick={onHome}>
              Acasă
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
