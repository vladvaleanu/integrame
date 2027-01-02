import type { CSSProperties } from 'react';
import type { Board } from '../game/board';
import type { Selection } from '../game/useCrossword';

/** blocked = cuvânt luat de adversar pe grila ta: nu-l mai poți lua și nu-i vezi literele. */
export type Tone = 'solved' | 'me' | 'bot' | 'frozen' | 'blocked';

interface Props {
  board: Board;
  entries: string[];
  sel: Selection;
  /** Culoarea unei căsuțe cu literă: rezolvată, a mea, a adversarului, înghețată. */
  cellTone: (cell: number) => Tone | undefined;
  /** Culoarea căsuței de definiție, după cine a luat cuvântul. */
  wordTone?: (wordId: number) => Tone | undefined;
  wrong?: ReadonlySet<number>;
  onCell: (cell: number) => void;
}

const ARROW = { down: 'M2 3h8l-4 7z', across: 'M3 2v8l7-4z' };

function Lock() {
  return (
    <svg className="cell-ice" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11" />
    </svg>
  );
}

/** Grila în miniatură: doar culorile, fără litere. Arată dintr-o privire cine ce a luat. */
export function MiniBoard({ board, tones }: { board: Board; tones: (Tone | undefined)[] }) {
  const style = { '--cols': board.puzzle.cols } as CSSProperties;
  return (
    <span className="mini" style={style} aria-hidden="true">
      {board.cells.map((cell, i) => (
        <span key={i} className={cell.kind === 'letter' ? `mini-cell${tones[i] ? ` t-${tones[i]}` : ''}` : 'mini-cell is-off'} />
      ))}
    </span>
  );
}

function Snowflake() {
  return (
    <svg className="cell-ice" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17M9.5 3.5L12 6l2.5-2.5M9.5 20.5L12 18l2.5 2.5" />
    </svg>
  );
}

export function BoardView({ board, entries, sel, cellTone, wordTone, wrong, onCell }: Props) {
  const { rows, cols } = board.puzzle;
  const active = new Set(board.words[sel.word]?.cells ?? []);
  const style = { '--cols': cols, '--rows': rows } as CSSProperties;

  return (
    <div className="board" style={style} role="grid" aria-label="Integramă">
      {board.cells.map((cell, i) => {
        if (cell.kind === 'black') return <div key={i} className="cell black" />;

        if (cell.kind === 'def') {
          const word = board.words[cell.wordId];
          const tone = wordTone?.(cell.wordId);
          const cls = ['cell', 'def', tone && `t-${tone}`, sel.word === cell.wordId && 'is-active'].filter(Boolean).join(' ');
          return (
            <button
              key={i}
              className={cls}
              onClick={() => onCell(i)}
              aria-label={`Definiția ${cell.num}, ${cell.dir === 'across' ? 'orizontal' : 'vertical'}: ${word.clue}`}
            >
              <span className="def-num">{cell.num}</span>
              {tone === 'blocked' ? (
                <Lock />
              ) : (
                <svg className="def-arrow" aria-hidden="true" viewBox="0 0 12 12">
                  <path d={ARROW[cell.dir]} fill="currentColor" />
                </svg>
              )}
            </button>
          );
        }

        const tone = cellTone(i);
        const cls = [
          'cell',
          'letter',
          tone && `t-${tone}`,
          active.has(i) && 'is-active',
          sel.cell === i && 'is-cursor',
          wrong?.has(i) && 'is-wrong',
        ]
          .filter(Boolean)
          .join(' ');
        const delay = { '--d': `${(Math.floor(i / cols) + (i % cols)) * 35}ms` } as CSSProperties;
        return (
          <button key={i} className={cls} style={delay} onClick={() => onCell(i)} aria-label={entries[i] ? `Litera ${entries[i]}` : 'Căsuță goală'}>
            {tone === 'blocked' ? (
              <Lock />
            ) : tone === 'frozen' && !entries[i] ? (
              <Snowflake />
            ) : (
              <span key={entries[i]} className="ch">
                {entries[i]}
              </span>
            )}
            {cell.secretPos && <span className="secret-mark">{cell.secretPos}</span>}
          </button>
        );
      })}
    </div>
  );
}
