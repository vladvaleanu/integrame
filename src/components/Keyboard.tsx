const ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

interface Props {
  onLetter: (ch: string) => void;
  onBackspace: () => void;
}

export function Keyboard({ onLetter, onBackspace }: Props) {
  return (
    <div className="keyboard">
      {ROWS.map((row, r) => (
        <div key={row} className={`kb-row kb-row-${r}`}>
          {row.split('').map((ch) => (
            <button key={ch} className="key" onClick={() => onLetter(ch)}>
              {ch}
            </button>
          ))}
          {r === 2 && (
            <button className="key key-back" aria-label="Șterge" onClick={onBackspace}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 5h11v14H9l-6-7 6-7zM12 10l4 4M16 10l-4 4" />
              </svg>
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
