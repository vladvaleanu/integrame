import type { Puzzle } from '../game/board';

interface Props {
  puzzles: Puzzle[];
  onSolo: (index: number) => void;
  /** Solo pe o grilă nouă, generată din biblioteca de cuvinte. */
  onGenerated: () => void;
  onDuel: () => void;
  busy: boolean;
}

export function Home({ puzzles, onSolo, onGenerated, onDuel, busy }: Props) {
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
        <h2>Duel</h2>
        <button className="big-btn big-btn-duel" onClick={onDuel}>
          <span className="big-btn-title">Duel pe două grile</span>
          <span className="big-btn-sub">Rezolvi pe a ta, ataci pe a adversarului</span>
        </button>
      </section>

      <section className="home-section">
        <h2>Solo, fără grabă</h2>
        <button className="big-btn big-btn-race" disabled={busy} onClick={onGenerated}>
          <span className="big-btn-title">{busy ? 'Se generează…' : 'Integramă nouă'}</span>
          <span className="big-btn-sub">Generată pe loc, alta de fiecare dată</span>
        </button>
        <div className="home-row">
          {puzzles.map((p, i) => (
            <button key={p.id} className="big-btn" onClick={() => onSolo(i)}>
              <span className="big-btn-title">{p.title}</span>
              <span className="big-btn-sub">{p.words.length} cuvinte</span>
            </button>
          ))}
        </div>
      </section>

      <p className="home-note">Prototip. Grilele numerotate sunt scrise de mână; restul vin din generator.</p>
    </main>
  );
}
