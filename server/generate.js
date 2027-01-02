// Generatorul de integrame: construiește o grilă nouă din biblioteca de cuvinte.
//
// Respectă aceleași reguli pe care le verifică jocul (src/game/board.ts):
//   - rândul 0 și coloana 0 sunt rama, literele stau de la 1 încolo;
//   - fiecare cuvânt are căsuța lui de definiție imediat înaintea primei litere;
//   - două litere alăturate fac mereu parte dintr-un cuvânt declarat.

/** „GAȘCĂ” → „GASCA”: forma fără diacritice, cea care se tastează. */
export function toAnswer(display) {
  return String(display)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

const TARGET_WORDS = { 7: 7, 8: 9, 10: 14 };
export const SIZES = [7, 8, 10];
/** Câte cuvinte țintește o grilă de mărimea dată. */
export const targetWords = (size) => TARGET_WORDS[size] ?? TARGET_WORDS[8];

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** O încercare de construcție. Întoarce cuvintele așezate. */
function attempt(pool, N, target) {
  const grid = new Array(N * N).fill(null); // { ch, across, down }
  const defs = new Set();
  const placed = [];
  const used = new Set();
  const isLetter = (r, c) => r >= 0 && c >= 0 && r < N && c < N && grid[r * N + c] !== null;

  /** Numărul de încrucișări dacă așezarea e validă, altfel -1. */
  const crossings = (answer, dir, r, c) => {
    const L = answer.length;
    const dr = dir === 'down' ? 1 : 0;
    const dc = 1 - dr;
    if (r < 1 || c < 1 || r + dr * (L - 1) > N - 1 || c + dc * (L - 1) > N - 1) return -1;
    const defCell = (r - dr) * N + (c - dc);
    if (grid[defCell] !== null || defs.has(defCell)) return -1;
    if (isLetter(r + dr * L, c + dc * L)) return -1;
    let cross = 0;
    for (let k = 0; k < L; k++) {
      const rr = r + dr * k;
      const cc = c + dc * k;
      const idx = rr * N + cc;
      if (defs.has(idx)) return -1;
      const cell = grid[idx];
      if (cell) {
        if (cell.ch !== answer[k] || cell[dir]) return -1;
        cross++;
      } else if (isLetter(rr + dc, cc + dr) || isLetter(rr - dc, cc - dr)) {
        return -1; // ar lipi litere care nu formează un cuvânt
      }
    }
    return cross;
  };

  const place = (word, dir, r, c) => {
    const dr = dir === 'down' ? 1 : 0;
    const dc = 1 - dr;
    for (let k = 0; k < word.answer.length; k++) {
      const idx = (r + dr * k) * N + (c + dc * k);
      grid[idx] ??= { ch: word.answer[k], across: false, down: false };
      grid[idx][dir] = true;
    }
    defs.add((r - dr) * N + (c - dc));
    used.add(word.answer);
    placed.push({ answer: word.answer, display: word.display, clue: word.clue, dir, row: r, col: c });
  };

  // Primul cuvânt: unul lung, orizontal, undeva în grilă.
  const long = (w) => w.answer.length >= Math.min(5, N - 2);
  const first = pool.find((w) => !w.avoid && long(w)) ?? pool.find(long) ?? pool[0];
  if (!first) return placed;
  place(first, 'across', 1 + Math.floor(Math.random() * (N - 1)), 1 + Math.floor(Math.random() * (N - first.answer.length)));

  // Unde apare fiecare literă, în fiecare cuvânt.
  const byLetter = new Map();
  for (const w of pool) {
    for (let k = 0; k < w.answer.length; k++) {
      if (!byLetter.has(w.answer[k])) byLetter.set(w.answer[k], []);
      byLetter.get(w.answer[k]).push({ w, k });
    }
  }

  while (placed.length < target) {
    const options = [];
    for (let idx = 0; idx < grid.length; idx++) {
      const cell = grid[idx];
      if (!cell) continue;
      const r = Math.floor(idx / N);
      const c = idx % N;
      for (const dir of ['across', 'down']) {
        if (cell[dir]) continue;
        const dr = dir === 'down' ? 1 : 0;
        const dc = 1 - dr;
        for (const { w, k } of byLetter.get(cell.ch) ?? []) {
          if (used.has(w.answer)) continue;
          const sr = r - dr * k;
          const sc = c - dc * k;
          const cross = crossings(w.answer, dir, sr, sc);
          if (cross >= 1 && cross < w.answer.length) {
            options.push({ w, dir, r: sr, c: sc, score: cross * 3 + w.answer.length * 0.5 + Math.random() * 2 });
          }
        }
      }
    }
    if (options.length === 0) break;
    // Un cuvânt de ocolit intră doar când nu se mai potrivește niciunul dintre celelalte.
    const clean = options.filter((o) => !o.w.avoid);
    const usable = clean.length ? clean : options;
    usable.sort((a, b) => b.score - a.score);
    const pick = usable[Math.floor(Math.random() * Math.min(3, usable.length))];
    place(pick.w, pick.dir, pick.r, pick.c);
  }
  return placed;
}

/**
 * Generează o integramă.
 * @param words   cuvintele din care se alege: [{ answer, display, clue }]. Același cuvânt poate apărea cu
 *                mai multe definiții. Pentru o categorie se dau doar cuvintele ei: grila nu se completează
 *                niciodată din altă parte, chiar dacă iese cu mai puține cuvinte.
 * @param size    latura grilei, cu tot cu ramă (7, 8 sau 10)
 * @param exclude răspunsuri interzise complet
 * @param title   numele afișat al grilei (de obicei numele categoriei)
 * @param avoid   răspunsuri de ocolit pe cât se poate (cele de pe grilele celorlalți jucători): apar doar
 *                dacă altfel grila ar rămâne mai goală, cum se întâmplă la categoriile mici
 */
export function generatePuzzle(words, size, exclude = new Set(), title = 'Generată', avoid = new Set()) {
  const N = SIZES.includes(size) ? size : 8;
  const target = TARGET_WORDS[N];

  // O singură definiție per cuvânt, aleasă la întâmplare dintre cele din bibliotecă.
  const byAnswer = new Map();
  for (const w of shuffle(words)) {
    if (w.answer.length >= 3 && w.answer.length <= N - 1 && !exclude.has(w.answer) && !byAnswer.has(w.answer)) byAnswer.set(w.answer, w);
  }
  const candidates = [...byAnswer.values()].map((w) => ({ ...w, avoid: avoid.has(w.answer) }));

  // Cea mai bună încercare: cât mai multe cuvinte, dar un cuvânt de ocolit „costă” cât un cuvânt și
  // jumătate. Așa o grilă plină cu o repetare bate una pe jumătate goală, dar nu una aproape la fel de plină.
  const search = (cost) => {
    let found = [];
    let foundQuality = -Infinity;
    for (let i = 0; i < 80 && foundQuality < target; i++) {
      const placed = attempt(shuffle(candidates), N, target);
      const q = placed.length - cost * placed.filter((w) => avoid.has(w.answer)).length;
      if (q > foundQuality) {
        found = placed;
        foundQuality = q;
      }
    }
    return found;
  };
  let best = search(1.5);
  // Categorie prea mică pentru încă o grilă diferită: decât o grilă pe jumătate goală, mai bine
  // una plină în care o parte din cuvinte se repetă de pe grilele celorlalți.
  if (avoid.size > 0 && best.length < target * 0.6) best = search(0.25);

  return {
    id: `gen-${Math.random().toString(36).slice(2, 9)}`,
    title,
    level: N === 7 ? 'mică' : N === 8 ? 'medie' : 'mare',
    rows: N,
    cols: N,
    words: best,
    secret: { word: '', cells: [] },
  };
}
