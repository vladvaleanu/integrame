import { useEffect, useState } from 'react';
import type { Puzzle } from './game/board';
import { type Category, generatePuzzle, listCategories } from './game/api';
import { PUZZLES } from './game/puzzles';
import { Home } from './screens/Home';
import { Solo } from './screens/Solo';
import { DuelSetup } from './screens/Invite';
import { LiveDuel, type LiveEntry } from './screens/LiveDuel';
import { Admin } from './screens/Admin';
import { Propose } from './screens/Propose';
import { AuthScreen, LeaderboardScreen, ProfileScreen } from './screens/Account';
import { type User, fetchFriends, fetchMe } from './game/account';
import { FriendsScreen } from './screens/Friends';
import { usePresence } from './game/presence';
import { describeSettings } from './game/api';

type Route =
  | { name: 'home' }
  /** `fixed` e poziția în lista de grile scrise de mână; fără el, grila e generată. */
  | { name: 'solo'; puzzle: Puzzle; fixed?: number; category?: number | null }
  | { name: 'setup' }
  /** Duel: gazda vine din configurare, invitatul din link (/d/:room). */
  | { name: 'duel'; entry: LiveEntry }
  /** Pagina prin care jucătorii propun cuvinte și categorii (/propune). */
  | { name: 'propose' }
  /** Intrare în cont sau cont nou (/cont). */
  | { name: 'auth' }
  /** Profilul unui jucător (/u/:username). */
  | { name: 'profile'; username: string }
  | { name: 'leaderboard' }
  | { name: 'friends' }
  | { name: 'admin' };

const SOLO_SIZE = 8;

function routeFromUrl(): Route {
  if (/^\/admin\/?$/.test(location.pathname)) return { name: 'admin' };
  if (/^\/propune\/?$/.test(location.pathname)) return { name: 'propose' };
  if (/^\/cont\/?$/.test(location.pathname)) return { name: 'auth' };
  if (/^\/clasament\/?$/.test(location.pathname)) return { name: 'leaderboard' };
  if (/^\/prieteni\/?$/.test(location.pathname)) return { name: 'friends' };
  const profile = /^\/u\/([a-z0-9_.]{3,16})\/?$/.exec(location.pathname);
  if (profile) return { name: 'profile', username: profile[1] };
  const match = /^\/d\/([A-Za-z0-9_-]{4,20})\/?$/.exec(location.pathname);
  return match ? { name: 'duel', entry: { kind: 'guest', room: match[1] } } : { name: 'home' };
}

export function App() {
  const [route, setRoute] = useState<Route>(routeFromUrl);
  const [busy, setBusy] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [me, setMe] = useState<User | null>(null);

  useEffect(() => {
    fetchMe()
      .then(setMe)
      .catch(() => undefined); // fără răspuns, jocul merge ca pentru un vizitator
  }, []);

  // Prezență și invitații directe, cât timp jucătorul e în cont.
  const { invites, dismiss } = usePresence(me);
  const [friendRequests, setFriendRequests] = useState(0);
  const onHomeScreen = route.name === 'home';
  useEffect(() => {
    if (!me || !onHomeScreen) return;
    fetchFriends()
      .then((l) => setFriendRequests(l.incoming.length))
      .catch(() => undefined);
  }, [me, onHomeScreen]);

  /** Schimbă ecranul și adresa din bară, ca linkul să poată fi trimis sau redeschis. */
  const go = (next: Route, path: string) => {
    if (location.pathname !== path) history.pushState(null, '', path);
    setRoute(next);
  };

  // Categoriile se pot schimba oricând din admin: le recitim de fiecare dată când se ajunge acasă.
  const atHome = route.name === 'home';
  useEffect(() => {
    if (!atHome && categories.length > 0) return;
    listCategories()
      .then(setCategories)
      .catch(() => undefined); // fără categorii, jocul merge pe toată biblioteca
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atHome]);

  useEffect(() => {
    const onPop = () => setRoute(routeFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const home = () => {
    if (location.pathname !== '/') history.pushState(null, '', '/');
    setRoute({ name: 'home' });
  };

  const playGenerated = async (category: number | null) => {
    setBusy(true);
    try {
      setRoute({ name: 'solo', puzzle: await generatePuzzle(SOLO_SIZE, category), category });
    } catch {
      window.alert('Nu am putut genera o integramă. Verifică conexiunea și încearcă din nou.');
    } finally {
      setBusy(false);
    }
  };

  // Invitația apare peste orice ecran, mai puțin în timpul unui duel, ca să nu-l întrerupă.
  const invite = route.name === 'duel' ? undefined : invites[0];
  const inviteToast = invite && (
    <div className="invite-toast" role="alertdialog" aria-label="Invitație la duel">
      <p>
        <strong>{invite.from}</strong> te invită la duel
        <small>{describeSettings(invite.settings)}</small>
      </p>
      <div className="invite-actions">
        <button
          className="primary-btn"
          onClick={() => {
            dismiss(invite.room, false);
            go({ name: 'duel', entry: { kind: 'guest', room: invite.room, auto: true } }, `/d/${invite.room}`);
          }}
        >
          Intră
        </button>
        <button className="secondary-btn" onClick={() => dismiss(invite.room, true)}>
          Nu acum
        </button>
      </div>
    </div>
  );

  return (
    <>
      {screen()}
      {inviteToast}
    </>
  );

  function screen() {
  switch (route.name) {
    case 'solo': {
      const next = route.fixed !== undefined && route.fixed + 1 < PUZZLES.length ? route.fixed + 1 : null;
      return (
        <Solo
          key={route.puzzle.id}
          puzzle={route.puzzle}
          onHome={home}
          nextLabel={next === null ? 'Altă integramă generată' : 'Următoarea integramă'}
          onNext={next === null ? () => void playGenerated(route.category ?? null) : () => setRoute({ name: 'solo', puzzle: PUZZLES[next], fixed: next })}
        />
      );
    }

    case 'setup':
      return <DuelSetup categories={categories} onHome={home} onStart={(settings, name, bot) => setRoute({ name: 'duel', entry: { kind: 'host', settings, name, bot } })} />;

    case 'duel':
      // Cheia face ca o invitație acceptată să deschidă camera nouă, nu să rămână pe cea veche.
      return <LiveDuel key={route.entry.kind === 'guest' ? route.entry.room : 'host'} entry={route.entry} onHome={home} />;

    case 'propose':
      return <Propose categories={categories} onHome={home} />;

    case 'auth':
      return (
        <AuthScreen
          onHome={home}
          onDone={(user) => {
            setMe(user);
            go({ name: 'profile', username: user.username }, `/u/${user.username}`);
          }}
        />
      );

    case 'profile':
      return <ProfileScreen key={route.username} username={route.username} me={me} onMeChange={setMe} onHome={home} />;

    case 'friends':
      return <FriendsScreen onHome={home} onProfile={(username) => go({ name: 'profile', username }, `/u/${username}`)} />;

    case 'leaderboard':
      return <LeaderboardScreen onHome={home} onProfile={(username) => go({ name: 'profile', username }, `/u/${username}`)} />;

    case 'admin':
      return <Admin onHome={home} />;

    default:
      return (
        <Home
          puzzles={PUZZLES}
          busy={busy}
          categories={categories}
          onPropose={() => go({ name: 'propose' }, '/propune')}
          me={me}
          onAccount={() => (me ? go({ name: 'profile', username: me.username }, `/u/${me.username}`) : go({ name: 'auth' }, '/cont'))}
          onLeaderboard={() => go({ name: 'leaderboard' }, '/clasament')}
          onFriends={() => go({ name: 'friends' }, '/prieteni')}
          friendRequests={friendRequests}
          onJoinCode={(code) => go({ name: 'duel', entry: { kind: 'guest', room: code } }, `/d/${code}`)}
          onSolo={(i) => setRoute({ name: 'solo', puzzle: PUZZLES[i], fixed: i })}
          onGenerated={(category) => void playGenerated(category)}
          onDuel={() => setRoute({ name: 'setup' })}
        />
      );
  }
  }
}
