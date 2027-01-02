import { useState } from 'react';
import type { Puzzle } from '../game/board';
import type { Category } from '../game/api';
import type { User } from '../game/account';
import { Avatar } from './Account';
import { RulesSheet } from '../components/Sheets';

interface Props {
  puzzles: Puzzle[];
  onSolo: (index: number) => void;
  /** Categoriile care se pot juca acum. */
  categories: Category[];
  /** Solo pe o grilă nouă, generată din categoria aleasă (null = din toate). */
  onGenerated: (category: number | null) => void;
  onDuel: () => void;
  onPropose: () => void;
  /** Contul curent, dacă jucătorul e autentificat. */
  me: User | null;
  onAccount: () => void;
  onLeaderboard: () => void;
  onFriends: () => void;
  /** Câte cereri de prietenie așteaptă răspuns. */
  friendRequests: number;
  /** Intră într-o cameră de duel după codul ei. */
  onJoinCode: (code: string) => void;
  busy: boolean;
}

export function Home({ puzzles, categories, onSolo, onGenerated, onDuel, onPropose, me, onAccount, onLeaderboard, onFriends, friendRequests, onJoinCode, busy }: Props) {
  const [rules, setRules] = useState(false);
  const [code, setCode] = useState('');
  const [category, setCategory] = useState<number | null>(null);
  const picked = categories.find((c) => c.id === category) ?? null;
  return (
    <main className="screen home">
      <button className="account-chip" onClick={onAccount}>
        {me ? (
          <>
            <Avatar name={me.displayName} color={me.color} size={32} />
            <span>{me.displayName}</span>
          </>
        ) : (
          <span>Intră în cont</span>
        )}
      </button>

      <header className="home-head">
        <div className="home-logo" aria-hidden="true">
          <span>I</span>
          <span>N</span>
          <span>T</span>
        </div>
        <h1>Integrame</h1>
        <p>Fără arhaisme. Fără râuri din Siberia.</p>
        {/* decor pentru ecrane late: două cuvinte încrucișate, ca într-o integramă */}
        <div className="hero-art" aria-hidden="true">
          {[
            ['S', 4, 1, 'mint'],
            ['O', 4, 2, 'mint'],
            ['D', 1, 3, 'orange'],
            ['U', 2, 3, 'orange'],
            ['E', 3, 3, 'orange'],
            ['L', 4, 3, 'yellow'],
            ['O', 4, 4, 'mint'],
          ].map(([ch, col, row, tone], i) => (
            <span key={i} className={`hero-tile hero-${tone}`} style={{ gridColumn: col, gridRow: row, animationDelay: `${i * 70}ms` }}>
              {ch}
            </span>
          ))}
        </div>
      </header>

      <section className="home-section">
        <h2>Duel</h2>
        <button className="big-btn big-btn-duel" onClick={onDuel}>
          <span className="big-btn-title">Duel în 2 sau în 3</span>
          <span className="big-btn-sub">Fiecare cu grila lui: rezolvi pe a ta, ataci pe ale celorlalți</span>
        </button>
        <form
          className="code-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim().length >= 4) onJoinCode(code.trim().toUpperCase());
          }}
        >
          <input aria-label="Codul camerei" value={code} maxLength={8} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="Ai un cod? Scrie-l aici" onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <button className="secondary-btn" disabled={code.trim().length < 4}>
            Intră
          </button>
        </form>
        <div className="link-row">
          <button className="text-btn" onClick={() => setRules(true)}>
            Cum se joacă duelul
          </button>
          <button className="text-btn" onClick={onLeaderboard}>
            Clasament
          </button>
          {me && (
            <button className="text-btn" onClick={onFriends}>
              Prieteni{friendRequests > 0 && <span className="admin-badge">{friendRequests}</span>}
            </button>
          )}
        </div>
      </section>

      <section className="home-section">
        <h2>Solo, fără grabă</h2>
        <div className="chips" role="group" aria-label="Categorie">
          <button className="chip" aria-pressed={category === null} onClick={() => setCategory(null)}>
            Toate
          </button>
          {categories.map((c) => (
            <button key={c.id} className="chip" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
        <button className="big-btn big-btn-race" disabled={busy} onClick={() => onGenerated(category)}>
          <span className="big-btn-title">{busy ? 'Se generează…' : picked ? picked.name : 'Integramă nouă'}</span>
          <span className="big-btn-sub">
            {picked ? `${picked.description || 'Grilă nouă din această categorie'}${picked.by ? ` · propusă de ${picked.by}` : ''}` : 'Generată pe loc, alta de fiecare dată'}
          </span>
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

      <section className="home-section">
        <h2>Comunitate</h2>
        <button className="big-btn" onClick={onPropose}>
          <span className="big-btn-title">Propune cuvinte sau o categorie</span>
          <span className="big-btn-sub">Ce trimiți intră în joc după ce e aprobat</span>
        </button>
      </section>

      <p className="home-note">Prototip. Grilele numerotate sunt scrise de mână; restul vin din generator.</p>

      {rules && <RulesSheet onClose={() => setRules(false)} />}
    </main>
  );
}
