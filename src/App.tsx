import { useEffect, useState } from 'react';
import type { Puzzle } from './game/board';
import { generatePuzzle } from './game/api';
import { PUZZLES } from './game/puzzles';
import { Home } from './screens/Home';
import { Solo } from './screens/Solo';
import { DuelSetup } from './screens/Invite';
import { LiveDuel, type LiveEntry } from './screens/LiveDuel';
import { Admin } from './screens/Admin';

type Route =
  | { name: 'home' }
  /** `fixed` e poziția în lista de grile scrise de mână; fără el, grila e generată. */
  | { name: 'solo'; puzzle: Puzzle; fixed?: number }
  | { name: 'setup' }
  /** Duel: gazda vine din configurare, invitatul din link (/d/:room). */
  | { name: 'duel'; entry: LiveEntry }
  | { name: 'admin' };

const SOLO_SIZE = 8;

function routeFromUrl(): Route {
  if (/^\/admin\/?$/.test(location.pathname)) return { name: 'admin' };
  const match = /^\/d\/([A-Za-z0-9_-]{4,20})\/?$/.exec(location.pathname);
  return match ? { name: 'duel', entry: { kind: 'guest', room: match[1] } } : { name: 'home' };
}

export function App() {
  const [route, setRoute] = useState<Route>(routeFromUrl);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onPop = () => setRoute(routeFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const home = () => {
    if (location.pathname !== '/') history.pushState(null, '', '/');
    setRoute({ name: 'home' });
  };

  const playGenerated = async () => {
    setBusy(true);
    try {
      setRoute({ name: 'solo', puzzle: await generatePuzzle(SOLO_SIZE) });
    } catch {
      window.alert('Nu am putut genera o integramă. Verifică conexiunea și încearcă din nou.');
    } finally {
      setBusy(false);
    }
  };

  switch (route.name) {
    case 'solo': {
      const next = route.fixed !== undefined && route.fixed + 1 < PUZZLES.length ? route.fixed + 1 : null;
      return (
        <Solo
          key={route.puzzle.id}
          puzzle={route.puzzle}
          onHome={home}
          nextLabel={next === null ? 'Altă integramă generată' : 'Următoarea integramă'}
          onNext={next === null ? () => void playGenerated() : () => setRoute({ name: 'solo', puzzle: PUZZLES[next], fixed: next })}
        />
      );
    }

    case 'setup':
      return <DuelSetup onHome={home} onStart={(settings, name, bot) => setRoute({ name: 'duel', entry: { kind: 'host', settings, name, bot } })} />;

    case 'duel':
      return <LiveDuel entry={route.entry} onHome={home} />;

    case 'admin':
      return <Admin onHome={home} />;

    default:
      return (
        <Home
          puzzles={PUZZLES}
          busy={busy}
          onSolo={(i) => setRoute({ name: 'solo', puzzle: PUZZLES[i], fixed: i })}
          onGenerated={() => void playGenerated()}
          onDuel={() => setRoute({ name: 'setup' })}
        />
      );
  }
}
