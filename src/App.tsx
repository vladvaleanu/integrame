import { useEffect, useState } from 'react';
import type { Puzzle } from './game/board';
import { type Challenge, type DuelSettings, type Run, addAttempt } from './game/api';
import { PUZZLES } from './game/puzzles';
import { Home } from './screens/Home';
import { Solo } from './screens/Solo';
import { Duel } from './screens/Duel';
import { ChallengeLanding, ChallengeSetup, ChallengeShare } from './screens/Challenge';
import { LiveDuel, type LiveEntry } from './screens/LiveDuel';

type Route =
  | { name: 'home' }
  | { name: 'solo'; puzzle: number }
  | { name: 'duel'; round: number }
  /** Provocarea: configurezi duelul, faci cursa cronometrată, trimiți linkul. */
  | { name: 'setup' }
  | { name: 'race'; puzzle: number; settings: DuelSettings }
  | { name: 'share'; puzzle: number; run: Run; settings: DuelSettings }
  /** Pagina unei provocări primite prin link (/c/:id). */
  | { name: 'challenge'; id: string; visit: number }
  | { name: 'ghost'; challenge: Challenge; puzzle: Puzzle; player: string }
  /** Duel live: gazda vine din configurare, invitatul din link (/d/:room). */
  | { name: 'live'; entry: LiveEntry };

function routeFromUrl(): Route {
  const match = /^\/([cd])\/([A-Za-z0-9_-]{4,20})\/?$/.exec(location.pathname);
  if (!match) return { name: 'home' };
  return match[1] === 'd' ? { name: 'live', entry: { kind: 'guest', room: match[2] } } : { name: 'challenge', id: match[2], visit: 0 };
}

export function App() {
  const [route, setRoute] = useState<Route>(routeFromUrl);

  useEffect(() => {
    const onPop = () => setRoute(routeFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const home = () => {
    if (location.pathname !== '/') history.pushState(null, '', '/');
    setRoute({ name: 'home' });
  };

  switch (route.name) {
    case 'solo': {
      const next = route.puzzle + 1 < PUZZLES.length ? route.puzzle + 1 : null;
      return (
        <Solo
          key={`solo-${route.puzzle}`}
          puzzle={PUZZLES[route.puzzle]}
          onHome={home}
          onNext={next === null ? undefined : () => setRoute({ name: 'solo', puzzle: next })}
        />
      );
    }

    case 'setup':
      return (
        <ChallengeSetup
          puzzles={PUZZLES}
          onHome={home}
          onLive={(puzzle, settings, name) => setRoute({ name: 'live', entry: { kind: 'host', puzzle: PUZZLES[puzzle], settings, name } })}
          onStart={(puzzle, settings) => setRoute({ name: 'race', puzzle, settings })}
        />
      );

    case 'live':
      return <LiveDuel entry={route.entry} puzzles={PUZZLES} onHome={home} />;

    case 'race':
      return (
        <Solo
          key={`race-${route.puzzle}`}
          puzzle={PUZZLES[route.puzzle]}
          onHome={home}
          onRaceDone={(run) => setRoute({ name: 'share', puzzle: route.puzzle, run, settings: route.settings })}
        />
      );

    case 'share':
      return <ChallengeShare puzzle={PUZZLES[route.puzzle]} run={route.run} settings={route.settings} onHome={home} />;

    case 'duel':
      // Duelul cu botul folosește grila cea mai mare; `round` doar forțează un joc nou la revanșă.
      return (
        <Duel
          key={route.round}
          puzzle={PUZZLES[PUZZLES.length - 1]}
          onHome={home}
          onAgain={() => setRoute({ name: 'duel', round: route.round + 1 })}
        />
      );

    case 'challenge':
      return (
        <ChallengeLanding
          key={route.visit}
          id={route.id}
          puzzles={PUZZLES}
          onHome={home}
          onPlay={(challenge, puzzle, player) => setRoute({ name: 'ghost', challenge, puzzle, player })}
        />
      );

    case 'ghost': {
      const { challenge, puzzle, player } = route;
      return (
        <Duel
          puzzle={puzzle}
          opponent={{ name: challenge.creatorName, claims: challenge.claims }}
          settings={challenge.settings}
          againLabel="Vezi clasamentul"
          onHome={home}
          onAgain={() => setRoute({ name: 'challenge', id: challenge.id, visit: Date.now() })}
          onFinish={(result) => {
            // Rezultatul se salvează în fundal; dacă pică rețeaua, duelul tot s-a jucat.
            addAttempt(challenge.id, { name: player, ...result }).catch(() => undefined);
          }}
        />
      );
    }

    default:
      return (
        <Home
          puzzles={PUZZLES}
          onSolo={(puzzle) => setRoute({ name: 'solo', puzzle })}
          onDuel={() => setRoute({ name: 'duel', round: 0 })}
          onInvite={() => setRoute({ name: 'setup' })}
        />
      );
  }
}
