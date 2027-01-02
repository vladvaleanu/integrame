import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { type LibraryWord, type WordInput, SIZE_CHOICES, admin, generatePuzzle } from '../game/api';
import { type Board, answerAt, buildBoard } from '../game/board';
import { BoardView } from '../components/BoardView';

const PW_KEY = 'integrame.admin';

const ERRORS: Record<string, string> = {
  unauthorized: 'Parolă greșită.',
  admin_off: 'Adminul e oprit: pe server lipsește variabila ADMIN_PASSWORD.',
  invalid: 'Cuvântul trebuie să aibă 3–9 litere, fără spații sau cifre, iar definiția 3–80 de caractere.',
  server: 'Serverul nu a răspuns. Încearcă din nou.',
};
const explain = (err: unknown) => ERRORS[err instanceof Error ? err.message : 'server'] ?? ERRORS.server;

function readPassword(): string {
  try {
    return sessionStorage.getItem(PW_KEY) ?? '';
  } catch {
    return '';
  }
}

export function Admin({ onHome }: { onHome: () => void }) {
  const [password, setPassword] = useState(readPassword);
  const [words, setWords] = useState<LibraryWord[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (pw: string) => {
    setBusy(true);
    setError('');
    try {
      setWords(await admin.list(pw));
      try {
        sessionStorage.setItem(PW_KEY, pw);
      } catch {
        /* fără stocare, parola se cere din nou la refresh */
      }
    } catch (err) {
      setWords(null);
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (password) void load(password);
    // o singură încercare la deschidere, cu parola ținută minte în această filă
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (words === null) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void load(password);
    };
    return (
      <main className="admin admin-login">
        <h1>Biblioteca de cuvinte</h1>
        <form onSubmit={submit} className="admin-card">
          <label className="field">
            <span>Parola de admin</span>
            <input type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button className="primary-btn" disabled={busy || !password}>
            {busy ? 'Se verifică…' : 'Intră'}
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
        <button className="secondary-btn" onClick={onHome}>
          Înapoi la joc
        </button>
      </main>
    );
  }

  return <Library password={password} words={words} setWords={setWords} onHome={onHome} />;
}

/* ---------- biblioteca ---------- */

interface LibraryProps {
  password: string;
  words: LibraryWord[];
  setWords: (words: LibraryWord[]) => void;
  onHome: () => void;
}

const EMPTY: WordInput = { display: '', clue: '', active: true };

function Library({ password, words, setWords, onHome }: LibraryProps) {
  const [draft, setDraft] = useState<WordInput>(EMPTY);
  const [editing, setEditing] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    return q ? words.filter((w) => w.display.includes(q) || w.answer.includes(q) || w.clue.toUpperCase().includes(q)) : words;
  }, [words, query]);
  const activeCount = words.filter((w) => w.active).length;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (editing === null) {
        setWords([...words, await admin.add(password, draft)]);
      } else {
        const updated = await admin.update(password, editing, draft);
        setWords(words.map((w) => (w.id === editing ? updated : w)));
      }
      setDraft(EMPTY);
      setEditing(null);
    });
  };

  const edit = (w: LibraryWord) => {
    setEditing(w.id);
    setDraft({ display: w.display, clue: w.clue, active: w.active });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggle = (w: LibraryWord) =>
    void run(async () => {
      const updated = await admin.update(password, w.id, { display: w.display, clue: w.clue, active: !w.active });
      setWords(words.map((x) => (x.id === w.id ? updated : x)));
    });

  const remove = (w: LibraryWord) => {
    if (!window.confirm(`Ștergi definitiv „${w.display}”?`)) return;
    void run(async () => {
      await admin.remove(password, w.id);
      setWords(words.filter((x) => x.id !== w.id));
    });
  };

  return (
    <main className="admin">
      <header className="admin-head">
        <div>
          <h1>Biblioteca de cuvinte</h1>
          <p>
            {words.length} intrări, {activeCount} active. Generatorul de grile folosește doar cuvintele active; o modificare se vede de la următoarea grilă.
          </p>
        </div>
        <button className="secondary-btn" onClick={onHome}>
          Înapoi la joc
        </button>
      </header>

      <form className="admin-card admin-form" onSubmit={save}>
        <label className="field">
          <span>Cuvânt (cu diacritice)</span>
          <input value={draft.display} maxLength={9} placeholder="GAȘCĂ" onChange={(e) => setDraft({ ...draft, display: e.target.value.toUpperCase() })} />
        </label>
        <label className="field admin-grow">
          <span>Definiție ({draft.clue.length}/80)</span>
          <input value={draft.clue} maxLength={80} placeholder="Grupul cu care ieși vinerea" onChange={(e) => setDraft({ ...draft, clue: e.target.value })} />
        </label>
        <button className="primary-btn" disabled={busy || !draft.display || !draft.clue}>
          {editing === null ? 'Adaugă' : 'Salvează'}
        </button>
        {editing !== null && (
          <button
            type="button"
            className="secondary-btn"
            onClick={() => {
              setEditing(null);
              setDraft(EMPTY);
            }}
          >
            Renunță
          </button>
        )}
      </form>
      <p className="admin-hint">Același cuvânt poate avea mai multe definiții: adaugă-l din nou cu alt text, iar generatorul alege una la întâmplare.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <label className="field">
        <span>Caută în bibliotecă</span>
        <input value={query} placeholder="cuvânt sau bucată de definiție" onChange={(e) => setQuery(e.target.value)} />
      </label>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Cuvânt</th>
              <th scope="col">Litere</th>
              <th scope="col">Definiție</th>
              <th scope="col">Stare</th>
              <th scope="col">Acțiuni</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((w) => (
              <tr key={w.id} className={w.active ? '' : 'is-off'}>
                <th scope="row">{w.display}</th>
                <td>{w.answer.length}</td>
                <td>{w.clue}</td>
                <td>
                  <button className="admin-link" disabled={busy} onClick={() => toggle(w)}>
                    {w.active ? 'activ' : 'oprit'}
                  </button>
                </td>
                <td className="admin-actions">
                  <button className="admin-link" onClick={() => edit(w)}>
                    Editează
                  </button>
                  <button className="admin-link is-danger" disabled={busy} onClick={() => remove(w)}>
                    Șterge
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="admin-hint">Niciun cuvânt nu se potrivește căutării.</p>}
      </div>

      <GeneratorPreview />
    </main>
  );
}

/* ---------- probă de generator ---------- */

function GeneratorPreview() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');

  const make = async (size: number) => {
    setError('');
    try {
      setBoard(buildBoard(await generatePuzzle(size)));
    } catch {
      setError('Nu am putut genera o grilă.');
    }
  };

  return (
    <section className="admin-card admin-preview">
      <h2>Probă de generator</h2>
      <p className="admin-hint">Generează o grilă din biblioteca actuală, ca să vezi cum ies cuvintele și definițiile tale în joc.</p>
      <div className="admin-row">
        {SIZE_CHOICES.map((c) => (
          <button key={c.size} className="secondary-btn" onClick={() => void make(c.size)}>
            {c.label} ({c.size}×{c.size})
          </button>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {board && (
        <div className="admin-preview-body">
          <BoardView board={board} entries={board.cells.map((_, i) => answerAt(board, i))} sel={{ word: -1, cell: -1 }} cellTone={() => undefined} onCell={() => undefined} />
          <ol className="admin-words">
            {[...board.words]
              .sort((a, b) => a.num - b.num)
              .map((w) => (
                <li key={w.id} value={w.num}>
                  <strong>{w.display ?? w.answer}</strong> · {w.dir === 'across' ? 'orizontal' : 'vertical'} · {w.clue}
                </li>
              ))}
          </ol>
        </div>
      )}
    </section>
  );
}
