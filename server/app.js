// Tot ce ține de server, adunat într-un loc: bibliotecă, conturi, API și dueluri live.
// Îl folosesc și serverul de producție (server/index.js), și cel de dezvoltare (vite.config.ts),
// ca să nu existe două feluri de a porni jocul.
import { createAccounts } from './accounts.js';
import { createApi } from './api.js';
import { createAuth } from './auth.js';
import { generatePuzzle, targetWords } from './generate.js';
import { attachLive, isOnline } from './live.js';
import { createStore, createWordBank } from './store.js';

/**
 * @param databaseUrl   adresa Postgres; fără ea, totul stă în memorie
 * @param adminPassword parola paginii /admin; fără ea, adminul e oprit
 */
export async function createApp({ databaseUrl, adminPassword }) {
  const store = await createStore(databaseUrl);
  const accounts = await createAccounts(databaseUrl);
  const bank = await createWordBank(store);
  const auth = createAuth(accounts, store.countContributions, isOnline);
  const api = createApi(store, bank, adminPassword, auth.userOf);

  /** Câte o grilă pentru fiecare jucător al unui duel, fără cuvinte comune între ele. */
  function duelPuzzles(size, count, categoryId) {
    const used = new Set();
    const title = bank.category(categoryId)?.name;
    const pool = bank.words(categoryId);
    return Array.from({ length: count }, () => {
      let puzzle = generatePuzzle(pool, size, used, title);
      // O categorie mică nu ajunge pentru grile complet diferite: atunci preferăm să repetăm
      // cuvinte între grilele jucătorilor decât să ieșim din categorie sau să dăm o grilă aproape goală.
      if (used.size > 0 && puzzle.words.length < targetWords(size) * 0.6) puzzle = generatePuzzle(pool, size, new Set(), title);
      for (const w of puzzle.words) used.add(w.answer);
      return puzzle;
    });
  }

  return {
    kind: store.kind,
    /** Răspunde la cererile /api/…; întoarce true dacă cererea a fost a lui. */
    handle: async (req, res) => (await auth.handle(req, res)) || (await api(req, res)),
    /** Leagă duelurile live (WebSocket, /ws) de un server HTTP. */
    attach: (httpServer) =>
      attachLive(httpServer, duelPuzzles, bank.category, {
        userOf: auth.userOf,
        onMatch: (match) => accounts.recordMatch(match),
        /** Invitațiile directe merg doar între prieteni. */
        friendId: async (myId, username) => {
          const other = await accounts.userByUsername(username);
          return other && (await accounts.relation(myId, other.id)) === 'friends' ? other.id : null;
        },
      }),
  };
}
