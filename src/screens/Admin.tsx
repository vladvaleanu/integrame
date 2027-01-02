import { type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  type CategoryInput,
  type Library as LibraryData,
  type LibraryCategory,
  type LibraryWord,
  type WordInput,
  ApiError,
  SIZE_CHOICES,
  admin,
  generatePuzzle,
} from '../game/api';
import { type Board, answerAt, buildBoard } from '../game/board';
import { BoardView } from '../components/BoardView';

const PW_KEY = 'integrame.admin';

const ERRORS: Record<string, string> = {
  unauthorized: 'Parolă greșită.',
  admin_off: 'Adminul e oprit: pe server lipsește variabila ADMIN_PASSWORD.',
  invalid: 'Verifică datele: cuvântul are 3–9 litere, fără spații sau cifre; definiția și numele categoriei au cel puțin 3 caractere.',
  network: 'Nu am ajuns la server. Verifică conexiunea.',
  server: 'Serverul nu a răspuns. Încearcă din nou.',
};
const explain = (err: unknown) => ERRORS[err instanceof ApiError ? err.code : 'server'] ?? ERRORS.server;

function readPassword(): string {
  try {
    return sessionStorage.getItem(PW_KEY) ?? '';
  } catch {
    return '';
  }
}

export function Admin({ onHome }: { onHome: () => void }) {
  const [password, setPassword] = useState(readPassword);
  const [library, setLibrary] = useState<LibraryData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (pw: string) => {
    setBusy(true);
    setError('');
    try {
      setLibrary(await admin.library(pw));
      try {
        sessionStorage.setItem(PW_KEY, pw);
      } catch {
        /* fără stocare, parola se cere din nou la refresh */
      }
    } catch (err) {
      setLibrary(null);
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

  if (library === null) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void load(password);
    };
    return (
      <main className="admin admin-login">
        <h1>Admin</h1>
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

  return <Panel password={password} library={library} reload={() => load(password)} onHome={onHome} />;
}

/* ---------- panoul ---------- */

type Tab = 'words' | 'categories' | 'proposals';

interface PanelProps {
  password: string;
  library: LibraryData;
  /** Reîncarcă tot de pe server, după orice modificare. */
  reload: () => Promise<void>;
  onHome: () => void;
}

function Panel({ password, library, reload, onHome }: PanelProps) {
  const [tab, setTab] = useState<Tab>('words');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  /** Rulează o modificare, apoi reîncarcă biblioteca, ca ecranul să arate exact ce e pe server. */
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await reload();
      return true;
    } catch (err) {
      setError(explain(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const { words, categories, minCategoryWords } = library;
  const pendingWords = words.filter((w) => w.status === 'proposed');
  const pendingCats = categories.filter((c) => c.status === 'proposed');
  const pending = pendingWords.length + pendingCats.length;
  const shared = { password, library, run, busy };

  return (
    <main className="admin">
      <header className="admin-head">
        <div>
          <h1>Admin</h1>
          <p>
            {words.filter((w) => w.status === 'approved').length} cuvinte în joc, {categories.filter((c) => c.status === 'active').length} categorii la vedere. O categorie apare la jucători
            când are cel puțin {minCategoryWords} cuvinte active.
          </p>
        </div>
        <button className="secondary-btn" onClick={onHome}>
          Înapoi la joc
        </button>
      </header>

      <div className="admin-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'words'} onClick={() => setTab('words')}>
          Cuvinte
        </button>
        <button role="tab" aria-selected={tab === 'categories'} onClick={() => setTab('categories')}>
          Categorii
        </button>
        <button role="tab" aria-selected={tab === 'proposals'} onClick={() => setTab('proposals')}>
          Propuneri{pending > 0 && <span className="admin-badge">{pending}</span>}
        </button>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {tab === 'words' && <WordsTab {...shared} />}
      {tab === 'categories' && <CategoriesTab {...shared} />}
      {tab === 'proposals' && <ProposalsTab {...shared} pendingWords={pendingWords} pendingCats={pendingCats} />}
    </main>
  );
}

interface TabProps {
  password: string;
  library: LibraryData;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  busy: boolean;
}

function CategorySelect({ value, onChange, categories, empty }: { value: number | null; onChange: (v: number | null) => void; categories: LibraryCategory[]; empty: string }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
      <option value="">{empty}</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
          {c.status !== 'active' ? ` (${c.status === 'hidden' ? 'ascunsă' : 'propusă'})` : ''}
        </option>
      ))}
    </select>
  );
}

/* ---------- cuvinte ---------- */

const EMPTY_WORD: WordInput = { display: '', clue: '', active: true, categoryId: null, status: 'approved' };

function WordsTab({ password, library, run, busy }: TabProps) {
  const { words, categories } = library;
  const [draft, setDraft] = useState<WordInput>(EMPTY_WORD);
  const [editing, setEditing] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<number | null | 'none'>(null);

  const catName = (id: number | null) => categories.find((c) => c.id === id)?.name ?? 'fără categorie';
  const approved = useMemo(() => words.filter((w) => w.status === 'approved'), [words]);
  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    return approved.filter(
      (w) => (filter === null || (filter === 'none' ? w.categoryId === null : w.categoryId === filter)) && (!q || w.display.includes(q) || w.answer.includes(q) || w.clue.toUpperCase().includes(q)),
    );
  }, [approved, query, filter]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(() => (editing === null ? admin.addWord(password, draft) : admin.updateWord(password, editing, draft)));
    if (ok) {
      // După adăugare păstrăm categoria, ca să poți introduce mai multe cuvinte la rând în aceeași.
      setDraft({ ...EMPTY_WORD, categoryId: draft.categoryId });
      setEditing(null);
    }
  };

  const edit = (w: LibraryWord) => {
    setEditing(w.id);
    setDraft({ display: w.display, clue: w.clue, active: w.active, categoryId: w.categoryId, status: w.status });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const input = (w: LibraryWord, change: Partial<WordInput>): WordInput => ({ display: w.display, clue: w.clue, active: w.active, categoryId: w.categoryId, status: w.status, ...change });

  return (
    <>
      <form className="admin-card admin-form" onSubmit={save}>
        <label className="field">
          <span>Cuvânt (cu diacritice)</span>
          <input value={draft.display} maxLength={9} placeholder="GAȘCĂ" onChange={(e) => setDraft({ ...draft, display: e.target.value.toUpperCase() })} />
        </label>
        <label className="field admin-grow">
          <span>Definiție ({draft.clue.length}/80)</span>
          <input value={draft.clue} maxLength={80} placeholder="Grupul cu care ieși vinerea" onChange={(e) => setDraft({ ...draft, clue: e.target.value })} />
        </label>
        <label className="field">
          <span>Categorie</span>
          <CategorySelect value={draft.categoryId} onChange={(categoryId) => setDraft({ ...draft, categoryId })} categories={categories} empty="fără categorie" />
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
              setDraft(EMPTY_WORD);
            }}
          >
            Renunță
          </button>
        )}
      </form>
      <p className="admin-hint">Același cuvânt poate avea mai multe definiții sau poate sta în mai multe categorii: adaugă-l din nou, cu alt text sau altă categorie.</p>

      <div className="admin-form">
        <label className="field admin-grow">
          <span>Caută în bibliotecă</span>
          <input value={query} placeholder="cuvânt sau bucată de definiție" onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label className="field">
          <span>Arată</span>
          <select value={filter === null ? '' : filter} onChange={(e) => setFilter(e.target.value === '' ? null : e.target.value === 'none' ? 'none' : Number(e.target.value))}>
            <option value="">toate categoriile</option>
            <option value="none">fără categorie</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Cuvânt</th>
              <th scope="col">Definiție</th>
              <th scope="col">Categorie</th>
              <th scope="col">Stare</th>
              <th scope="col">Acțiuni</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((w) => (
              <tr key={w.id} className={w.active ? '' : 'is-off'}>
                <th scope="row">{w.display}</th>
                <td>
                  {w.clue}
                  {w.proposedBy && <span className="admin-by"> · propus de {w.proposedBy}</span>}
                </td>
                <td>{catName(w.categoryId)}</td>
                <td>
                  <button className="admin-link" disabled={busy} onClick={() => void run(() => admin.updateWord(password, w.id, input(w, { active: !w.active })))}>
                    {w.active ? 'activ' : 'oprit'}
                  </button>
                </td>
                <td className="admin-actions">
                  <button className="admin-link" onClick={() => edit(w)}>
                    Editează
                  </button>
                  <button
                    className="admin-link is-danger"
                    disabled={busy}
                    onClick={() => window.confirm(`Ștergi definitiv „${w.display}”?`) && void run(() => admin.removeWord(password, w.id))}
                  >
                    Șterge
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="admin-hint admin-pad">Niciun cuvânt nu se potrivește.</p>}
      </div>

      <GeneratorPreview categories={categories.filter((c) => c.status === 'active')} />
    </>
  );
}

/* ---------- categorii ---------- */

const EMPTY_CAT: CategoryInput = { name: '', description: '', status: 'active' };

function CategoriesTab({ password, library, run, busy }: TabProps) {
  const { words, categories, minCategoryWords } = library;
  const [draft, setDraft] = useState<CategoryInput>(EMPTY_CAT);
  const [editing, setEditing] = useState<number | null>(null);

  const count = (id: number) => words.filter((w) => w.categoryId === id && w.active && w.status === 'approved').length;
  const visible = categories.filter((c) => c.status !== 'proposed');

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(() => (editing === null ? admin.addCategory(password, draft) : admin.updateCategory(password, editing, draft)));
    if (ok) {
      setDraft(EMPTY_CAT);
      setEditing(null);
    }
  };

  return (
    <>
      <form className="admin-card admin-form" onSubmit={save}>
        <label className="field">
          <span>Nume categorie</span>
          <input value={draft.name} maxLength={30} placeholder="Fotbal" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="field admin-grow">
          <span>Descriere scurtă ({draft.description.length}/120)</span>
          <input value={draft.description} maxLength={120} placeholder="Ce vede jucătorul sub nume" onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
        <button className="primary-btn" disabled={busy || draft.name.trim().length < 3}>
          {editing === null ? 'Creează' : 'Salvează'}
        </button>
        {editing !== null && (
          <button
            type="button"
            className="secondary-btn"
            onClick={() => {
              setEditing(null);
              setDraft(EMPTY_CAT);
            }}
          >
            Renunță
          </button>
        )}
      </form>
      <p className="admin-hint">
        O categorie nouă e goală: adaugă-i cuvinte din fila „Cuvinte”. Apare la jucători când are {minCategoryWords} cuvinte active. O grilă pe categorie conține doar cuvinte din ea:
        cu cât are mai multe cuvinte (și mai multe scurte, de 3–5 litere), cu atât grilele ies mai pline și mai variate.
      </p>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Categorie</th>
              <th scope="col">Descriere</th>
              <th scope="col">Cuvinte</th>
              <th scope="col">La jucători</th>
              <th scope="col">Acțiuni</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((c) => {
              const n = count(c.id);
              const hidden = c.status === 'hidden';
              return (
                <tr key={c.id} className={hidden ? 'is-off' : ''}>
                  <th scope="row">{c.name}</th>
                  <td>
                    {c.description}
                    {c.proposedBy && <span className="admin-by"> · propusă de {c.proposedBy}</span>}
                  </td>
                  <td>{n}</td>
                  <td>{hidden ? 'ascunsă' : n >= minCategoryWords ? 'da' : `nu încă: mai trebuie ${minCategoryWords - n}`}</td>
                  <td className="admin-actions">
                    <button
                      className="admin-link"
                      onClick={() => {
                        setEditing(c.id);
                        setDraft({ name: c.name, description: c.description, status: c.status });
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Editează
                    </button>
                    <button
                      className="admin-link"
                      disabled={busy}
                      onClick={() => void run(() => admin.updateCategory(password, c.id, { name: c.name, description: c.description, status: hidden ? 'active' : 'hidden' }))}
                    >
                      {hidden ? 'Arată' : 'Ascunde'}
                    </button>
                    <button
                      className="admin-link is-danger"
                      disabled={busy}
                      onClick={() =>
                        window.confirm(`Ștergi categoria „${c.name}”? Cele ${n} cuvinte rămân în bibliotecă, fără categorie.`) && void run(() => admin.removeCategory(password, c.id))
                      }
                    >
                      Șterge
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ---------- propuneri din comunitate ---------- */

function ProposalsTab({ password, library, run, busy, pendingWords, pendingCats }: TabProps & { pendingWords: LibraryWord[]; pendingCats: LibraryCategory[] }) {
  const { categories } = library;
  const cat = (id: number | null) => categories.find((c) => c.id === id);
  const approveWord = (w: LibraryWord) => admin.updateWord(password, w.id, { display: w.display, clue: w.clue, active: true, categoryId: w.categoryId, status: 'approved' });

  /** Aprobă categoria împreună cu toate cuvintele propuse pentru ea. */
  const approveCategory = async (c: LibraryCategory) => {
    await admin.updateCategory(password, c.id, { name: c.name, description: c.description, status: 'active' });
    for (const w of pendingWords.filter((x) => x.categoryId === c.id)) await approveWord(w);
  };

  /** Respinge categoria și șterge cuvintele propuse odată cu ea. */
  const rejectCategory = async (c: LibraryCategory) => {
    for (const w of pendingWords.filter((x) => x.categoryId === c.id)) await admin.removeWord(password, w.id);
    await admin.removeCategory(password, c.id);
  };

  /** Corectează definiția înainte de aprobare. */
  const fixClue = (w: LibraryWord) => {
    const clue = window.prompt(`Definiția pentru „${w.display}”:`, w.clue);
    if (clue && clue.trim() !== w.clue) void run(() => admin.updateWord(password, w.id, { display: w.display, clue: clue.trim(), active: w.active, categoryId: w.categoryId, status: 'proposed' }));
  };

  if (pendingWords.length + pendingCats.length === 0) {
    return <p className="admin-card admin-hint">Nicio propunere în așteptare. Jucătorii trimit propuneri din joc, de la „Propune cuvinte sau o categorie”.</p>;
  }

  return (
    <>
      {pendingCats.length > 0 && (
        <section className="admin-card">
          <h2>Categorii propuse</h2>
          {pendingCats.map((c) => {
            const n = pendingWords.filter((w) => w.categoryId === c.id).length;
            return (
              <div key={c.id} className="admin-proposal">
                <div>
                  <strong>{c.name}</strong>
                  <p className="admin-hint">
                    {c.description || 'fără descriere'} · propusă de {c.proposedBy ?? 'anonim'} · vine cu {n} cuvinte (le vezi mai jos)
                  </p>
                </div>
                <div className="admin-row">
                  <button className="primary-btn" disabled={busy} onClick={() => void run(() => approveCategory(c))}>
                    Aprobă cu tot cu cuvinte
                  </button>
                  <button
                    className="secondary-btn is-danger"
                    disabled={busy}
                    onClick={() => window.confirm(`Respingi categoria „${c.name}” și cele ${n} cuvinte propuse cu ea?`) && void run(() => rejectCategory(c))}
                  >
                    Respinge
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      <section>
        <h2>Cuvinte propuse ({pendingWords.length})</h2>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Cuvânt</th>
                <th scope="col">Definiție</th>
                <th scope="col">Pentru categoria</th>
                <th scope="col">De la</th>
                <th scope="col">Acțiuni</th>
              </tr>
            </thead>
            <tbody>
              {pendingWords.map((w) => {
                const c = cat(w.categoryId);
                return (
                  <tr key={w.id}>
                    <th scope="row">{w.display}</th>
                    <td>{w.clue}</td>
                    <td>
                      {c?.name ?? 'fără categorie'}
                      {c?.status === 'proposed' && ' (propusă)'}
                    </td>
                    <td>{w.proposedBy ?? 'anonim'}</td>
                    <td className="admin-actions">
                      <button className="admin-link" disabled={busy} onClick={() => void run(() => approveWord(w))}>
                        Aprobă
                      </button>
                      <button className="admin-link" disabled={busy} onClick={() => fixClue(w)}>
                        Corectează
                      </button>
                      <button className="admin-link is-danger" disabled={busy} onClick={() => void run(() => admin.removeWord(password, w.id))}>
                        Respinge
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="admin-hint">Un cuvânt aprobat într-o categorie încă neaprobată intră în joc ca parte din toată biblioteca, dar categoria rămâne nevăzută până o aprobi.</p>
      </section>
    </>
  );
}

/* ---------- probă de generator ---------- */

function GeneratorPreview({ categories }: { categories: LibraryCategory[] }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [category, setCategory] = useState<number | null>(null);
  const [error, setError] = useState('');

  const make = async (size: number) => {
    setError('');
    try {
      setBoard(buildBoard(await generatePuzzle(size, category)));
    } catch {
      setError('Nu am putut genera o grilă.');
    }
  };

  return (
    <section className="admin-card admin-preview">
      <h2>Probă de generator</h2>
      <p className="admin-hint">Generează o grilă din biblioteca actuală, ca să vezi cum ies cuvintele și definițiile în joc. Categoriile cu prea puține cuvinte sunt ignorate aici, ca și la jucători.</p>
      <div className="admin-form">
        <label className="field">
          <span>Categorie</span>
          <CategorySelect value={category} onChange={setCategory} categories={categories} empty="toate" />
        </label>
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
