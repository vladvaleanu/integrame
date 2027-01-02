import { type FormEvent, useEffect, useState } from 'react';
import { type Category, ApiError, saveName, savedName, sendProposal } from '../game/api';
import { NameField } from './Invite';

interface Props {
  categories: Category[];
  onHome: () => void;
}

interface Row {
  display: string;
  clue: string;
}

const MIN_NEW = 5;
const MAX_ROWS = 25;
const blank = (n: number): Row[] => Array.from({ length: n }, () => ({ display: '', clue: '' }));

function explain(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Ceva n-a mers. Încearcă din nou.';
  switch (err.code) {
    case 'invalid_word':
      return `Cuvântul de pe rândul ${Number(err.detail.index) + 1} nu e bun: trebuie 3–9 litere, fără spații sau cifre, și o definiție de cel puțin 3 caractere.`;
    case 'invalid_category':
      return 'Numele categoriei trebuie să aibă cel puțin 3 caractere.';
    case 'too_few_words':
      return `O categorie nouă are nevoie de cel puțin ${MIN_NEW} cuvinte ca să pornească.`;
    case 'category_exists':
      return 'Există deja o categorie cu acest nume. Alege-o din listă și propune cuvinte pentru ea.';
    case 'too_many':
      return 'Ai trimis multe propuneri în ultima oră. Mai încearcă puțin mai târziu.';
    case 'network':
      return 'Nu am ajuns la server. Verifică conexiunea.';
    default:
      return 'Ceva n-a mers. Verifică datele și încearcă din nou.';
  }
}

/** Pagina prin care jucătorii propun cuvinte pentru o categorie sau o categorie nouă. Totul trece prin aprobarea adminului. */
export function Propose({ categories, onHome }: Props) {
  const [fresh, setFresh] = useState(categories.length === 0);
  const [categoryId, setCategoryId] = useState<number | null>(categories[0]?.id ?? null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [author, setAuthor] = useState(savedName);
  const [rows, setRows] = useState<Row[]>(() => blank(3));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<number | null>(null);

  // Când pagina e deschisă direct din link, categoriile sosesc după primul desen.
  useEffect(() => {
    if (categoryId === null && categories.length > 0) {
      setCategoryId(categories[0].id);
      setFresh(false);
    }
  }, [categories, categoryId]);

  const filled = rows.filter((r) => r.display.trim() || r.clue.trim());
  const setRow = (i: number, change: Partial<Row>) => setRows((all) => all.map((r, k) => (k === i ? { ...r, ...change } : r)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      saveName(author.trim());
      const words = filled.map((r) => ({ display: r.display.trim(), clue: r.clue.trim() }));
      const target = fresh ? { category: { name: name.trim(), description: description.trim() } } : { categoryId: categoryId ?? undefined };
      const { added } = await sendProposal({ author: author.trim(), words, ...target });
      setSent(added);
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  if (sent !== null) {
    return (
      <main className="screen challenge">
        <header className="challenge-head">
          <p className="eyebrow">Propunere trimisă</p>
          <h1>Mulțumim!</h1>
          <p>
            {sent === 0
              ? 'Cuvintele tale existau deja în bibliotecă, cu aceleași definiții.'
              : `${sent} ${sent === 1 ? 'cuvânt a ajuns' : 'cuvinte au ajuns'} la verificare. ${fresh ? 'Categoria și cuvintele apar' : 'Apar'} în joc după ce sunt aprobate.`}
          </p>
        </header>
        <button
          className="primary-btn"
          onClick={() => {
            setSent(null);
            setRows(blank(3));
          }}
        >
          Mai propun
        </button>
        <button className="secondary-btn push-down" onClick={onHome}>
          Acasă
        </button>
      </main>
    );
  }

  return (
    <main className="screen challenge propose">
      <header className="challenge-head">
        <p className="eyebrow">Din comunitate</p>
        <h1>Propune cuvinte</h1>
        <p>Scrie cuvinte cu definiții în tonul jocului: scurte, clare, cu puțin umor. Fără arhaisme. Tot ce trimiți e verificat înainte să intre în joc.</p>
      </header>

      <form className="propose-form" onSubmit={submit}>
        <fieldset className="choices">
          <legend>Pentru ce categorie</legend>
          <div className="choice-row">
            <button type="button" className="choice" aria-pressed={!fresh} disabled={categories.length === 0} onClick={() => setFresh(false)}>
              <strong>Una existentă</strong>
            </button>
            <button type="button" className="choice" aria-pressed={fresh} onClick={() => setFresh(true)}>
              <strong>Categorie nouă</strong>
            </button>
          </div>
        </fieldset>

        {fresh ? (
          <>
            <label className="field">
              <span>Numele categoriei</span>
              <input value={name} maxLength={30} placeholder="Fotbal, Gaming, Manele…" onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field">
              <span>Despre ce e, într-o propoziție</span>
              <input value={description} maxLength={120} placeholder="Ce vede jucătorul sub nume" onChange={(e) => setDescription(e.target.value)} />
            </label>
          </>
        ) : (
          <label className="field">
            <span>Categoria</span>
            <select value={categoryId ?? ''} onChange={(e) => setCategoryId(Number(e.target.value))}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.words} cuvinte)
                </option>
              ))}
            </select>
          </label>
        )}

        <fieldset className="choices">
          <legend>
            Cuvinte ({filled.length}
            {fresh ? `, minimum ${MIN_NEW}` : ''})
          </legend>
          {rows.map((r, i) => (
            <div key={i} className="propose-row">
              <input aria-label={`Cuvântul ${i + 1}`} value={r.display} maxLength={9} placeholder="CUVÂNT" onChange={(e) => setRow(i, { display: e.target.value.toUpperCase() })} />
              <input aria-label={`Definiția cuvântului ${i + 1}`} value={r.clue} maxLength={80} placeholder="definiția lui" onChange={(e) => setRow(i, { clue: e.target.value })} />
            </div>
          ))}
          {rows.length < MAX_ROWS && (
            <button type="button" className="text-btn" onClick={() => setRows((all) => [...all, ...blank(2)])}>
              Adaugă încă două rânduri
            </button>
          )}
        </fieldset>

        <NameField value={author} onChange={setAuthor} />

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary-btn" disabled={busy || filled.length === 0 || (fresh && name.trim().length < 3)}>
          {busy ? 'Se trimite…' : 'Trimite propunerea'}
        </button>
      </form>

      <button className="secondary-btn" onClick={onHome}>
        Acasă
      </button>
    </main>
  );
}
