import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from 'react';
import { ApiError } from '../game/api';
import { type Friend, type FriendLists, acceptFriend, addFriend, fetchFriends, removeFriend } from '../game/account';
import { Avatar } from './Account';

const ERRORS: Record<string, string> = {
  not_found: 'Nu există niciun cont cu acest nume.',
  self: 'Acela ești tu.',
  too_many: 'Ai atins numărul maxim de prieteni și cereri.',
  unauthorized: 'Trebuie să fii în cont ca să ai prieteni.',
  network: 'Nu am ajuns la server. Verifică conexiunea.',
};
const explain = (err: unknown) => ERRORS[err instanceof ApiError ? err.code : ''] ?? 'Ceva n-a mers. Încearcă din nou.';

interface Props {
  onProfile: (username: string) => void;
  onHome: () => void;
}

export function FriendsScreen({ onProfile, onHome }: Props) {
  const [lists, setLists] = useState<FriendLists | null>(null);
  const [username, setUsername] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => fetchFriends().then(setLists), []);

  useEffect(() => {
    reload().catch((err: unknown) => setNote(explain(err)));
    // Cine e online se schimbă des: reîmprospătăm lista cât timp ecranul e deschis.
    const id = setInterval(() => void reload().catch(() => undefined), 15_000);
    return () => clearInterval(id);
  }, [reload]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setNote('');
    try {
      await action();
      await reload();
      setNote(done);
    } catch (err) {
      setNote(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    const name = username.trim().toLowerCase();
    void run(async () => {
      const result = await addFriend(name);
      setNote(result === 'accepted' ? `Sunteți prieteni: ${name} îți trimisese deja o cerere.` : result === 'already' ? 'Există deja o cerere sau sunteți deja prieteni.' : `Cerere trimisă către ${name}.`);
      setUsername('');
    }, '');
  };

  const row = (f: Friend, actions: ReactNode) => (
    <li key={f.username}>
      <Avatar name={f.displayName} color={f.color} size={36} />
      <button className="ranking-name admin-link" onClick={() => onProfile(f.username)}>
        {f.displayName}
        <small>@{f.username}</small>
      </button>
      {actions}
    </li>
  );

  return (
    <main className="screen challenge profile">
      <header className="challenge-head">
        <p className="eyebrow">Cont</p>
        <h1>Prieteni</h1>
        <p>Adaugi un prieten după numele lui de cont. Pe prieteni îi poți chema direct la duel din sala de așteptare.</p>
      </header>

      <form className="code-row" onSubmit={add}>
        <input aria-label="Numele de cont al prietenului" value={username} maxLength={16} autoCapitalize="none" spellCheck={false} placeholder="numele lui de cont" onChange={(e) => setUsername(e.target.value.toLowerCase())} />
        <button className="secondary-btn" disabled={busy || username.trim().length < 3}>
          Adaugă
        </button>
      </form>
      <p className="share-note" role="status">
        {note}
      </p>

      {lists && lists.incoming.length > 0 && (
        <section className="scores">
          <h2>Cereri primite ({lists.incoming.length})</h2>
          <ul className="ranking">
            {lists.incoming.map((f) =>
              row(
                f,
                <>
                  <button className="admin-link" disabled={busy} onClick={() => void run(() => acceptFriend(f.username), `Acum ești prieten cu ${f.displayName}.`)}>
                    Acceptă
                  </button>
                  <button className="admin-link is-danger" disabled={busy} onClick={() => void run(() => removeFriend(f.username), 'Cerere refuzată.')}>
                    Refuză
                  </button>
                </>,
              ),
            )}
          </ul>
        </section>
      )}

      <section className="scores">
        <h2>Prietenii tăi{lists ? ` (${lists.friends.length})` : ''}</h2>
        {lists && lists.friends.length === 0 && <p className="scores-empty">Încă niciun prieten. Adaugă unul mai sus.</p>}
        {lists && lists.friends.length > 0 && (
          <ul className="ranking">
            {[...lists.friends]
              .sort((a, b) => Number(b.online) - Number(a.online))
              .map((f) =>
                row(
                  f,
                  <>
                    <span className={f.online ? 'presence is-on' : 'presence'}>{f.online ? 'online' : 'offline'}</span>
                    <button
                      className="admin-link is-danger"
                      disabled={busy}
                      onClick={() => window.confirm(`Îl ștergi pe ${f.displayName} din prieteni?`) && void run(() => removeFriend(f.username), 'Prieten șters.')}
                    >
                      Șterge
                    </button>
                  </>,
                ),
              )}
          </ul>
        )}
      </section>

      {lists && lists.outgoing.length > 0 && (
        <section className="scores">
          <h2>Cereri trimise</h2>
          <ul className="ranking">
            {lists.outgoing.map((f) =>
              row(
                f,
                <button className="admin-link" disabled={busy} onClick={() => void run(() => removeFriend(f.username), 'Cerere retrasă.')}>
                  Retrage
                </button>,
              ),
            )}
          </ul>
        </section>
      )}

      <button className="secondary-btn push-down" onClick={onHome}>
        Acasă
      </button>
    </main>
  );
}
