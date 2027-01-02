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

type Route =
  | { name: 'home' }
  /** `fixed` e poziția în lista de grile scrise de mână; fără el, grila e generată. */
  | { name: 'solo'; puzzle: Puzzle; fixed?: number; category?: number | null }
  | { name: 'setup' }
  /** Duel: gazda vine din configurare, invitatul din link (/d/:room). */
  | { name: 'duel'; entry: LiveEntry }
  /** Pagina prin care jucătorii propun cuvinte și categorii (/propune). */
  | { name: 'propose' }
  | { name: 'admin' };

const SOLO_SIZE = 8;

function routeFromUrl(): Route {
  if (/^\/admin\/?$/.test(location.pathname)) return { name: 'admin' };
  if (/^\/propune\/?$/.test(location.pathname)) return { name: 'propose' };
  const match = /^\/d\/([A-Za-z0-9_-]{4,20})\/?$/.exec(location.pathname);
  return match ? { name: 'duel', entry: { kind: 'guest', room: match[1] } } : { name: 'home' };
}

export function App() {
  const [route, setRoute] = useState<Route>(routeFromUrl);
  const [busy, setBusy] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);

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
      return <LiveDuel entry={route.entry} onHome={home} />;

    case 'propose':
      return <Propose categories={categories} onHome={home} />;

    case 'admin':
      return <Admin onHome={home} />;

    default:
      return (
        <Home
          puzzles={PUZZLES}
          busy={busy}
          categories={categories}
          onPropose={() => {
            history.pushState(null, '', '/propune');
            setRoute({ name: 'propose' });
          }}
          onSolo={(i) => setRoute({ name: 'solo', puzzle: PUZZLES[i], fixed: i })}
          onGenerated={(category) => void playGenerated(category)}
          onDuel={() => setRoute({ name: 'setup' })}
        />
      );
  }
}
