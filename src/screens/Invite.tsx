import { useState } from 'react';
import { type Category, type DuelSettings, DEFAULT_SETTINGS, DURATION_CHOICES, SIZE_CHOICES, saveName, savedName } from '../game/api';
import { session } from '../game/account';

export function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  // Cu cont, numele e cel al contului: serverul îl folosește oricum pe acela.
  if (session.user) {
    return (
      <p className="playing-as">
        Joci ca <strong>{session.user.displayName}</strong>
      </p>
    );
  }
  return (
    <label className="field">
      <span>Numele tău</span>
      <input value={value} maxLength={16} placeholder="cum te știu prietenii" autoComplete="nickname" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function ShareLink({ url, text, cta }: { url: string; text: string; cta: string }) {
  const [note, setNote] = useState('');
  const canShare = typeof navigator.share === 'function';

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
      {canShare && (
        <button className="primary-btn" onClick={share}>
          {cta}
        </button>
      )}
      <button className={canShare ? 'secondary-btn' : 'primary-btn'} onClick={copy}>
        Copiază linkul
      </button>
      <p className="share-note" role="status">
        {note}
      </p>
    </div>
  );
}

interface SetupProps {
  /** Categoriile care se pot juca acum. */
  categories: Category[];
  /** Pornește un duel: cu un prieten (cameră cu link) sau cu botul. */
  onStart: (settings: DuelSettings, name: string, bot: boolean) => void;
  onHome: () => void;
}

export function DuelSetup({ categories, onStart, onHome }: SetupProps) {
  const [name, setName] = useState(savedName);
  const [settings, setSettings] = useState<DuelSettings>(DEFAULT_SETTINGS);

  const start = (bot: boolean) => {
    saveName(name.trim());
    onStart(settings, name.trim(), bot);
  };

  return (
    <main className="screen challenge setup">
      <header className="challenge-head">
        <p className="eyebrow">Duel</p>
        <h1>Configurează duelul</h1>
        <p>Fiecare primește o grilă nouă, generată pe loc. Rezolvi pe a ta și ataci pe ale celorlalți.</p>
      </header>

      <fieldset className="choices">
        <legend>Jucători</legend>
        <div className="choice-row">
          <button className="choice" aria-pressed={settings.players === 2} onClick={() => setSettings((s) => ({ ...s, players: 2 }))}>
            <strong>Duel în 2</strong>
            <span>unu la unu</span>
          </button>
          <button className="choice" aria-pressed={settings.players === 3} onClick={() => setSettings((s) => ({ ...s, players: 3 }))}>
            <strong>Duel în 3</strong>
            <span>toți contra toți</span>
          </button>
        </div>
      </fieldset>

      <label className="field">
        <span>Categorie</span>
        <select value={settings.category ?? ''} onChange={(e) => setSettings((s) => ({ ...s, category: e.target.value === '' ? null : Number(e.target.value) }))}>
          <option value="">Toate categoriile</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="choices">
        <legend>Mărimea grilelor</legend>
        <div className="choice-row">
          {SIZE_CHOICES.map((c) => (
            <button key={c.size} className="choice" aria-pressed={settings.size === c.size} onClick={() => setSettings((s) => ({ ...s, size: c.size }))}>
              <strong>{c.label}</strong>
              <span>{c.hint}</span>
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
        <legend>Puteri (Îngheț, Ceață, Scut, Fur)</legend>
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

      <button className="primary-btn push-down" onClick={() => start(false)}>
        {settings.players === 3 ? 'Invită doi prieteni' : 'Invită un prieten'}
      </button>
      <button className="secondary-btn" onClick={() => start(true)}>
        {settings.players === 3 ? 'Joacă cu doi boți' : 'Joacă cu un bot'}
      </button>
      <button className="secondary-btn" onClick={onHome}>
        Acasă
      </button>
    </main>
  );
}
