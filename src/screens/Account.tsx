import { type FormEvent, useEffect, useState } from 'react';
import { ApiError } from '../game/api';
import {
  type RankedPlayer,
  type Relation,
  type Stats,
  type User,
  AVATAR_COLORS,
  acceptFriend,
  addFriend,
  fetchLeaderboard,
  fetchProfile,
  initials,
  login,
  logout,
  register,
  removeFriend,
  updateMe,
} from '../game/account';
import { formatTime } from '../game/format';
import { Loader } from '../components/Sheets';

const ERRORS: Record<string, string> = {
  bad_username: 'Numele de cont are 3–16 caractere: litere mici, cifre, punct sau liniuță jos.',
  bad_password: 'Parola trebuie să aibă cel puțin 8 caractere.',
  username_taken: 'Numele de cont e deja luat. Alege altul.',
  bad_login: 'Nume de cont sau parolă greșită.',
  bad_name: 'Numele afișat trebuie să aibă cel puțin 2 caractere.',
  too_many: 'Prea multe încercări. Mai încearcă peste câteva minute.',
  network: 'Nu am ajuns la server. Verifică conexiunea.',
};
const explain = (err: unknown) => ERRORS[err instanceof ApiError ? err.code : ''] ?? 'Ceva n-a mers. Încearcă din nou.';

export function Avatar({ name, color, size = 44 }: { name: string; color: string; size?: number }) {
  return (
    <span className={`user-avatar color-${color}`} style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

/* ---------- intrare și cont nou ---------- */

interface AuthProps {
  onDone: (user: User) => void;
  onHome: () => void;
}

export function AuthScreen({ onDone, onHome }: AuthProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fresh = mode === 'register';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onDone(await (fresh ? register : login)(username.trim(), password));
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen challenge">
      <header className="challenge-head">
        <p className="eyebrow">Cont</p>
        <h1>{fresh ? 'Cont nou' : 'Intră în cont'}</h1>
        <p>Cu un cont îți păstrezi numele, victoriile și istoricul de meciuri. Poți juca și fără.</p>
      </header>

      <div className="choice-row">
        <button className="choice" aria-pressed={!fresh} onClick={() => setMode('login')}>
          <strong>Am cont</strong>
        </button>
        <button className="choice" aria-pressed={fresh} onClick={() => setMode('register')}>
          <strong>Cont nou</strong>
        </button>
      </div>

      <form className="propose-form" onSubmit={submit}>
        <label className="field">
          <span>Nume de cont</span>
          <input value={username} maxLength={16} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="de exemplu radu.m" onChange={(e) => setUsername(e.target.value.toLowerCase())} />
        </label>
        <label className="field">
          <span>Parolă{fresh ? ' (minimum 8 caractere)' : ''}</span>
          <input type="password" value={password} maxLength={100} autoComplete={fresh ? 'new-password' : 'current-password'} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {fresh && <p className="home-hint">Nu cerem e-mail, deci o parolă uitată nu se poate recupera deocamdată. Alege una pe care o ții minte.</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary-btn" disabled={busy || username.trim().length < 3 || password.length < (fresh ? 8 : 1)}>
          {busy ? 'Un moment…' : fresh ? 'Creează contul' : 'Intră'}
        </button>
      </form>

      <button className="secondary-btn push-down" onClick={onHome}>
        Acasă
      </button>
    </main>
  );
}

/* ---------- profil ---------- */

interface ProfileProps {
  username: string;
  /** Contul curent; dacă profilul e al lui, se poate edita. */
  me: User | null;
  onMeChange: (user: User | null) => void;
  onHome: () => void;
}

function matchLine(m: Stats['recent'][number]) {
  const mine = m.players.find((p) => p.me);
  const others = m.players.filter((p) => !p.me).map((p) => `${p.name} ${p.score}`);
  return { mine, others: others.join(', ') };
}

export function ProfileScreen({ username, me, onMeChange, onHome }: ProfileProps) {
  const [data, setData] = useState<{ user: User; stats: Stats; relation: Relation } | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    let alive = true;
    setData(null);
    fetchProfile(username)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setName(d.user.displayName);
      })
      .catch((err: unknown) => alive && setError(err instanceof ApiError && err.code === 'not_found' ? 'Nu există niciun cont cu acest nume.' : 'Nu am putut încărca profilul.'));
    return () => {
      alive = false;
    };
  }, [username]);

  if (!data) {
    return (
      <main className="screen challenge">
        {error ? (
          <header className="challenge-head">
            <h1>Ups</h1>
            <p role="alert">{error}</p>
          </header>
        ) : (
          <Loader label="Se încarcă profilul…" />
        )}
        <button className="secondary-btn push-down" onClick={onHome}>
          Acasă
        </button>
      </main>
    );
  }

  const { user, stats, relation } = data;

  /** Schimbă legătura de prietenie cu acest profil și o arată imediat. */
  const befriend = async (action: () => Promise<unknown>, next: Relation | null) => {
    setNote('');
    try {
      const result = await action();
      setData({ ...data, relation: next ?? (result === 'accepted' ? 'friends' : 'outgoing') });
    } catch (err) {
      setNote(explain(err));
    }
  };
  const own = me?.id === user.id;
  const rate = stats.duels ? Math.round((stats.wins / stats.duels) * 100) : 0;

  const save = async (change: { displayName?: string; color?: string }) => {
    setNote('');
    try {
      const updated = await updateMe(change);
      onMeChange(updated);
      setData({ user: updated, stats, relation: 'self' });
      setNote('Salvat');
    } catch (err) {
      setNote(explain(err));
    }
  };

  return (
    <main className="screen challenge profile">
      <header className="profile-head">
        <Avatar name={user.displayName} color={user.color} size={72} />
        <div>
          <h1>{user.displayName}</h1>
          <p>
            @{user.username} · din {new Date(user.createdAt).toLocaleDateString('ro-RO', { month: 'long', year: 'numeric' })}
          </p>
        </div>
      </header>

      {me && relation !== 'self' && (
        <div className="friend-bar">
          {relation === 'none' && (
            <button className="primary-btn" onClick={() => void befriend(() => addFriend(user.username), null)}>
              Adaugă prieten
            </button>
          )}
          {relation === 'incoming' && (
            <button className="primary-btn" onClick={() => void befriend(() => acceptFriend(user.username), 'friends')}>
              Acceptă cererea de prietenie
            </button>
          )}
          {relation === 'outgoing' && (
            <button className="secondary-btn" onClick={() => void befriend(() => removeFriend(user.username), 'none')}>
              Cerere trimisă · retrage
            </button>
          )}
          {relation === 'friends' && (
            <button className="secondary-btn" onClick={() => window.confirm(`Îl ștergi pe ${user.displayName} din prieteni?`) && void befriend(() => removeFriend(user.username), 'none')}>
              Sunteți prieteni · șterge
            </button>
          )}
          {note && (
            <p className="share-note" role="status">
              {note}
            </p>
          )}
        </div>
      )}

      <dl className="stat-grid">
        <div>
          <dt>Dueluri</dt>
          <dd>{stats.duels}</dd>
        </div>
        <div>
          <dt>Victorii</dt>
          <dd>{stats.wins}</dd>
        </div>
        <div>
          <dt>Rată de victorie</dt>
          <dd>{stats.duels ? `${rate}%` : '–'}</dd>
        </div>
        <div>
          <dt>Atacuri reușite</dt>
          <dd>{stats.raids}</dd>
        </div>
        <div>
          <dt>Solo rezolvate</dt>
          <dd>{stats.solos}</dd>
        </div>
        <div>
          <dt>Cel mai bun solo</dt>
          <dd>{stats.bestSoloMs === null ? '–' : formatTime(stats.bestSoloMs)}</dd>
        </div>
        <div>
          <dt>Cuvinte aprobate</dt>
          <dd>{stats.contributions}</dd>
        </div>
        <div>
          <dt>Antrenamente cu boți</dt>
          <dd>{stats.botMatches}</dd>
        </div>
      </dl>
      <p className="home-hint">Victoriile și clasamentul numără doar duelurile cu oameni. Meciurile cu boți sunt antrenament.</p>

      <section className="scores">
        <h2>Ultimele meciuri</h2>
        {stats.recent.length === 0 ? (
          <p className="scores-empty">Niciun meci încă.</p>
        ) : (
          <ul>
            {stats.recent.map((m, i) => {
              const { mine, others } = matchLine(m);
              return (
                <li key={i} className={mine?.place === 1 ? 'is-win' : ''}>
                  <span className="scores-name">
                    Locul {mine?.place} din {m.seats} · {mine?.score} p
                    <small>
                      {m.category ?? 'toate categoriile'}
                      {m.hasBot ? ' · cu boți' : ''} · contra {others}
                    </small>
                  </span>
                  <span className="scores-tag">{new Date(m.playedAt).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' })}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {own && (
        <section className="admin-card profile-edit">
          <h2>Contul tău</h2>
          <label className="field">
            <span>Nume afișat în joc</span>
            <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="color-row" role="group" aria-label="Culoarea avatarului">
            {AVATAR_COLORS.map((c) => (
              <button key={c} className={`color-dot color-${c}`} aria-label={`Culoarea ${c}`} aria-pressed={user.color === c} onClick={() => void save({ color: c })} />
            ))}
          </div>
          <button className="primary-btn" disabled={name.trim().length < 2 || name.trim() === user.displayName} onClick={() => void save({ displayName: name.trim() })}>
            Salvează numele
          </button>
          <p className="share-note" role="status">
            {note}
          </p>
          <button
            className="secondary-btn is-danger"
            onClick={() =>
              void logout().then(() => {
                onMeChange(null);
                onHome();
              })
            }
          >
            Ieși din cont
          </button>
        </section>
      )}

      <button className="secondary-btn" onClick={onHome}>
        Acasă
      </button>
    </main>
  );
}

/* ---------- clasament ---------- */

export function LeaderboardScreen({ onProfile, onHome }: { onProfile: (username: string) => void; onHome: () => void }) {
  const [players, setPlayers] = useState<RankedPlayer[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetchLeaderboard()
      .then(setPlayers)
      .catch(() => setError(true));
  }, []);

  return (
    <main className="screen challenge profile">
      <header className="challenge-head">
        <p className="eyebrow">Dueluri cu oameni</p>
        <h1>Clasament</h1>
        <p>Primii 20 după victorii. Meciurile cu boți nu se pun.</p>
      </header>

      {error && <p role="alert">Nu am putut încărca clasamentul.</p>}
      {players && players.length === 0 && <p className="scores-empty">Încă nimeni. Primul duel cu un om te pune aici.</p>}
      {players && players.length > 0 && (
        <ol className="ranking">
          {players.map((p, i) => (
            <li key={p.username}>
              <span className="ranking-place">{i + 1}</span>
              <Avatar name={p.displayName} color={p.color} size={36} />
              <button className="ranking-name admin-link" onClick={() => onProfile(p.username)}>
                {p.displayName}
              </button>
              <span className="ranking-raids">{p.duels} dueluri</span>
              <strong>{p.wins}</strong>
            </li>
          ))}
        </ol>
      )}

      <button className="secondary-btn push-down" onClick={onHome}>
        Acasă
      </button>
    </main>
  );
}
