import type { Word } from '../game/board';

interface Props {
  word: Word;
  onPrev: () => void;
  onNext: () => void;
  /** Când e setat, definiția e ascunsă și se afișează acest text (atacul Ceață). */
  hiddenText?: string;
}

function Chevron({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export function ClueCard({ word, onPrev, onNext, hiddenText }: Props) {
  return (
    <div className={`clue-card${hiddenText ? ' is-fogged' : ''}`}>
      <button className="clue-nav" aria-label="Definiția anterioară" onClick={onPrev}>
        <Chevron d="M15 5l-7 7 7 7" />
      </button>
      <div className="clue-body" aria-live="polite">
        <div className="clue-text">{hiddenText ?? word.clue}</div>
        <div className="clue-meta">
          {word.num} {word.dir === 'across' ? 'orizontal' : 'vertical'} · {word.answer.length} litere
        </div>
      </div>
      <button className="clue-nav" aria-label="Definiția următoare" onClick={onNext}>
        <Chevron d="M9 5l7 7-7 7" />
      </button>
    </div>
  );
}
