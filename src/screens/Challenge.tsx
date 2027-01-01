import { useEffect, useState } from 'react';
import type { Puzzle } from '../game/board';
import {
  type Challenge,
  type DuelSettings,
  type Run,
  DEFAULT_SETTINGS,
  DURATION_CHOICES,
  challengeUrl,
  createChallenge,
  describeSettings,
  getChallenge,
  isMine,
  rememberMine,
  saveName,
  savedName,
} from '../game/api';
import { formatTime } from '../game/format';

export function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>Numele tău</span>
      <input value={value} maxLength={16} placeholder="cum te știu prietenii" autoComplete="nickname" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function ShareLink({ url, text, cta = 'Trimite provocarea' }: { url: string; text: string; cta?: string }) {
  const [note, setNote] = useState('');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setNote('Link copiat');
    } catch {
      setNote('Copiază linkul de mai sus de mână');
    }
  };

  const share = async () => {
    try {
      await navigator.share({ text, url });
    } catch {
      /* jucătorul a închis fereastra de trimitere */
    }
  };

  return (
    <div className="share">
      <div className="link-box">{url}</div>
      {typeof navigator.share === 'function' && (
        <button className="primary-btn" onClick={share}>
          {cta}
        </button>
      )}
      <button className={typeof navigator.share === 'function' ? 'secondary-btn' : 'primary-btn'} onClick={copy}>
        Copiază linkul
      </button>
      <p className="share-note" role="status">
        {note}
      </p>
    </div>
  );
}

/* ---------- după cursă: creezi provocarea și o trimiți ---------- */

interface ShareProps {
  puzzle: Puzzle;
  run: Run;
  settings: DuelSettings;
  onHome: () => void;
}

export function ChallengeShare({ puzzle, run, settings, onHome }: ShareProps) {
  const [name, setName] = useState(savedName);
  const [id, setId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const clean = name.trim();
      saveName(clean);
      const newId = await createChallenge(puzzle.id, clean, run, settings);
      rememberMine(newId);
      setId(newId);
    } catch {
      setError('Nu am putut crea provocarea. Încearcă din nou.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen challenge">
      <header className="challenge-head">
        <p className="eyebrow">
          Integrama {puzzle.title} · {describeSettings(settings)}
        </p>
        <h1>{formatTime(run.totalMs)}</h1>
        <p>Ăsta e timpul de bătut. Cine primește linkul joacă aceeași grilă contra cursei tale, cuvânt cu cuvânt.</p>
      </header>

      {id === null ? (
        <>
          <NameField value={name} onChange={setName} />
          <button className="primary-btn" disabled={busy} onClick={create}>
            {busy ? 'Se creează…' : 'Creează provocarea'}
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </>
      ) : (
        <ShareLink url={challengeUrl(id)} text={`Am terminat integrama ${puzzle.title} în ${formatTime(run.totalMs)}. Mă bați?`} />
      )}

      <button className="secondary-btn push-down" onClick={onHome}>
        Acasă
      </button>
    </main>
  );
}

/* ---------- pagina de la link: accepți provocarea sau vezi rezultatele ---------- */

interface LandingProps {
  id: string;
  puzzles: Puzzle[];
  onPlay: (challenge: Challenge, puzzle: Puzzle, name: string) => void;
  onHome: () => void;
}

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; challenge: Challenge; puzzle: Puzzle };

export function ChallengeLanding({ id, puzzles, onPlay, onHome }: LandingProps) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [name, setName] = useState(savedName);

  useEffect(() => {
    let alive = true;
    getChallenge(id)
      .then((challenge) => {
        if (!alive) return;
        const puzzle = puzzles.find((p) => p.id === challenge.puzzleId);
        setLoad(puzzle ? { state: 'ready', challenge, puzzle } : { state: 'error', message: 'Integrama acestei provocări nu mai există.' });
      })
      .catch((err: Error) => {
        if (!alive) return;
        setLoad({ state: 'error', message: err.message === 'not_found' ? 'Provocarea nu există sau linkul e greșit.' : 'Nu am putut încărca provocarea.' });
      });
    return () => {
      alive = false;
    };
  }, [id, puzzles]);

  if (load.state !== 'ready') {
    return (
      <main className="screen challenge">
        <header className="challenge-head">
          <h1>{load.state === 'loading' ? 'Se încarcă…' : 'Ups'}</h1>
          {load.state === 'error' && <p role="alert">{load.message}</p>}
        </header>
        <button className="secondary-btn push-down" onClick={onHome}>
          Acasă
        </button>
      </main>
    );
  }

  const { challenge, puzzle } = load;
  const mine = isMine(challenge.id);
  const start = () => {
    const clean = name.trim();
    saveName(clean);
    onPlay(challenge, puzzle, clean);
  };

  return (
    <main className="screen challenge">
      <header className="challenge-head">
        <p className="eyebrow">
          Integrama {puzzle.title} · {puzzle.words.length} cuvinte · {describeSettings(challenge.settings)}
        </p>
        {mine ? (
          <>
            <h1>Provocarea ta</h1>
            <p>Ai terminat în {formatTime(challenge.totalMs)}. Trimite linkul și vezi aici cine te bate.</p>
          </>
        ) : (
          <>
            <h1>{challenge.creatorName} te provoacă</h1>
            <p>
              A terminat în {formatTime(challenge.totalMs)}. Jucați aceeași grilă: cuvintele adversarului apar exact când le-a rezolvat. Ia mai multe.
            </p>
          </>
        )}
      </header>

      {mine ? (
        <ShareLink url={challengeUrl(challenge.id)} text={`Am terminat integrama ${puzzle.title} în ${formatTime(challenge.totalMs)}. Mă bați?`} />
      ) : (
        <>
          <NameField value={name} onChange={setName} />
          <button className="primary-btn" onClick={start}>
            Acceptă provocarea
          </button>
        </>
      )}

      <section className="scores">
        <h2>Cine a încercat</h2>
        {challenge.attempts.length === 0 ? (
          <p className="scores-empty">Încă nimeni. {mine ? 'Trimite linkul.' : 'Fii primul.'}</p>
        ) : (
          <ul>
            {challenge.attempts.map((a, i) => (
              <li key={i} className={a.mine > a.theirs ? 'is-win' : a.mine < a.theirs ? 'is-loss' : ''}>
                <span className="scores-name">{a.name}</span>
                <span className="scores-result">
                  {a.mine}–{a.theirs}
                </span>
                <span className="scores-tag">{a.mine > a.theirs ? 'a câștigat' : a.mine < a.theirs ? 'a pierdut' : 'egal'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <button className="secondary-btn push-down" onClick={onHome}>
        Acasă
      </button>
    </main>
  );
}

/* ---------- înainte de cursă: configurezi duelul ---------- */

interface SetupProps {
  puzzles: Puzzle[];
  /** Duel live: creezi camera, trimiți linkul, meciul pornește când intră prietenul. */
  onLive: (puzzle: number, settings: DuelSettings, name: string) => void;
  /** Provocare decalată: joci tu întâi, prietenul joacă mai târziu contra cursei tale. */
  onStart: (puzzle: number, settings: DuelSettings) => void;
  onHome: () => void;
}

export function ChallengeSetup({ puzzles, onLive, onStart, onHome }: SetupProps) {
  const [name, setName] = useState(savedName);
  const [puzzle, setPuzzle] = useState(0);
  const [settings, setSettings] = useState<DuelSettings>(DEFAULT_SETTINGS);

  return (
    <main className="screen challenge">
      <header className="challenge-head">
        <p className="eyebrow">Invită un prieten</p>
        <h1>Configurează duelul</h1>
        <p>Alegi regulile, primești linkul, iar meciul pornește când prietenul intră în cameră.</p>
      </header>

      <fieldset className="choices">
        <legend>Grila</legend>
        <div className="choice-row">
          {puzzles.map((p, i) => (
            <button key={p.id} className="choice" aria-pressed={puzzle === i} onClick={() => setPuzzle(i)}>
              <strong>{p.title}</strong>
              <span>
                {p.words.length} cuvinte · {p.level}
              </span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="choices">
        <legend>Durata duelului</legend>
        <div className="choice-row">
          {DURATION_CHOICES.map((ms) => (
            <button key={ms} className="choice" aria-pressed={settings.durationMs === ms} onClick={() => setSettings((s) => ({ ...s, durationMs: ms }))}>
              <strong>{ms / 60_000} min</strong>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="choices">
        <legend>Atacuri (Îngheț, Ceață, Fur)</legend>
        <div className="choice-row">
          <button className="choice" aria-pressed={settings.attacks} onClick={() => setSettings((s) => ({ ...s, attacks: true }))}>
            <strong>Permise</strong>
            <span>mai mult haos</span>
          </button>
          <button className="choice" aria-pressed={!settings.attacks} onClick={() => setSettings((s) => ({ ...s, attacks: false }))}>
            <strong>Fără</strong>
            <span>doar viteză</span>
          </button>
        </div>
      </fieldset>

      <NameField value={name} onChange={setName} />

      <button
        className="primary-btn push-down"
        onClick={() => {
          saveName(name.trim());
          onLive(puzzle, settings, name.trim());
        }}
      >
        Creează camera
      </button>
      <button className="secondary-btn" onClick={() => onStart(puzzle, settings)}>
        Prietenul nu e online: joacă tu întâi
      </button>
      <button className="secondary-btn" onClick={onHome}>
        Acasă
      </button>
    </main>
  );
}
