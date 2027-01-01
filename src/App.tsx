import { useState } from 'react';
import { PUZZLES } from './game/puzzles';
import { Home } from './screens/Home';
import { Solo } from './screens/Solo';
import { Duel } from './screens/Duel';

type Route = { name: 'home' } | { name: 'solo'; puzzle: number } | { name: 'duel'; round: number };

export function App() {
  const [route, setRoute] = useState<Route>({ name: 'home' });
  const home = () => setRoute({ name: 'home' });

  if (route.name === 'solo') {
    const next = route.puzzle + 1 < PUZZLES.length ? route.puzzle + 1 : null;
    return (
      <Solo
        key={route.puzzle}
        puzzle={PUZZLES[route.puzzle]}
        onHome={home}
        onNext={next === null ? undefined : () => setRoute({ name: 'solo', puzzle: next })}
      />
    );
  }

  if (route.name === 'duel') {
    // Duelul folosește grila cea mai mare; `round` doar forțează un joc nou la revanșă.
    return (
      <Duel
        key={route.round}
        puzzle={PUZZLES[PUZZLES.length - 1]}
        onHome={home}
        onRematch={() => setRoute({ name: 'duel', round: route.round + 1 })}
      />
    );
  }

  return (
    <Home
      puzzles={PUZZLES}
      onSolo={(puzzle) => setRoute({ name: 'solo', puzzle })}
      onDuel={() => setRoute({ name: 'duel', round: 0 })}
    />
  );
}
