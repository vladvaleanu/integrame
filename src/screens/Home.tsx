import type { Puzzle } from '../game/board';

interface Props {
  puzzles: Puzzle[];
  onSolo: (index: number) => void;
  onDuel: () => void;
  onRace: (index: number) => void;
}

export function Home({ puzzles, onSolo, onDuel, onRace }: Props) {
  return (
    <main className="screen home">
      <header className="home-head">
        <div className="home-logo" aria-hidden="true">
          <span>I</span>
          <span>N</span>
          <span>T</span>
        </div>
        <h1>Integrame</h1>
        <p>Fără arhaisme. Fără râuri din Siberia.</p>
      </header>

      <section className="home-section">
        <h2>Solo, fără grabă</h2>
        {puzzles.map((p, i) => (
          <button key={p.id} className="big-btn" onClick={() => onSolo(i)}>
            <span className="big-btn-title">Integrama {p.title}</span>
            <span className="big-btn-sub">
              {p.words.length} cuvinte · nivel {p.level}
            </span>
          </button>
        ))}
      </section>

      <section className="home-section">
        <h2>Provoacă un prieten</h2>
        <div className="home-row">
          {puzzles.map((p, i) => (
            <button key={p.id} className="big-btn big-btn-race" onClick={() => onRace(i)}>
              <span className="big-btn-title">{p.title}</span>
              <span className="big-btn-sub">{p.words.length} cuvinte</span>
            </button>
          ))}
        </div>
        <p className="home-hint">Rezolvi contra cronometrului, apoi trimiți linkul. Prietenul joacă duelul contra cursei tale.</p>
      </section>

      <section className="home-section">
        <h2>Duel de probă</h2>
        <button className="big-btn big-btn-duel" onClick={onDuel}>
          <span className="big-btn-title">Duel rapid</span>
          <span className="big-btn-sub">3 minute, aceeași grilă, contra unui bot</span>
        </button>
      </section>

      <p className="home-note">Prototip: în duelul de probă adversarul este un bot, nu un jucător real.</p>
    </main>
  );
}
