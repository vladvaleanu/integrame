import { useEffect, useState } from 'react';
import type { Puzzle } from '../game/board';
import { type Challenge, type Run, challengeUrl, createChallenge, getChallenge, isMine, rememberMine, saveName, savedName } from '../game/api';
import { formatTime } from '../game/format';

function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>Numele tău</span>
      <input value={value} maxLength={16} placeholder="cum te știu prietenii" autoComplete="nickname" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function ShareLink({ id, text }: { id: string; text: string }) {
  const [note, setNote] = useState('');
  const url = challengeUrl(id);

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
          Trimite provocarea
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
  onHome: () => void;
}

export function ChallengeShare({ puzzle, run, onHome }: ShareProps) {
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
      const newId = await createChallenge(puzzle.id, clean, run);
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
        <p className="eyebrow">Integrama {puzzle.title}</p>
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
        <ShareLink id={id} text={`Am terminat integrama ${puzzle.title} în ${formatTime(run.totalMs)}. Mă bați?`} />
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
          Integrama {puzzle.title} · {puzzle.words.length} cuvinte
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
        <ShareLink id={challenge.id} text={`Am terminat integrama ${puzzle.title} în ${formatTime(challenge.totalMs)}. Mă bați?`} />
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
