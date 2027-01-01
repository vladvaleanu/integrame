export type Dir = 'across' | 'down';

/** Un cuvânt din integramă. row/col sunt poziția primei litere (de la 0). */
export interface WordDef {
  answer: string;
  /** Forma cu diacritice, pentru afișare. Răspunsul se tastează fără diacritice. */
  display?: string;
  clue: string;
  dir: Dir;
  row: number;
  col: number;
}

export interface Puzzle {
  id: string;
  title: string;
  level: string;
  rows: number;
  cols: number;
  words: WordDef[];
  /** Cuvântul secret: literele din aceste căsuțe, în ordine. */
  secret: { word: string; cells: [row: number, col: number][] };
}

export interface Word extends WordDef {
  id: number;
  /** Numărul afișat în căsuța de definiție. */
  num: number;
  cells: number[];
  defCell: number;
}

export type Cell =
  | { kind: 'black' }
  | { kind: 'def'; wordId: number; dir: Dir; num: number }
  | { kind: 'letter'; answer: string; words: number[]; secretPos?: number };

export interface Board {
  puzzle: Puzzle;
  cells: Cell[];
  words: Word[];
}

/**
 * Construiește grila din lista de cuvinte. Căsuța de definiție a fiecărui cuvânt
 * stă imediat înaintea primei litere (în stânga sau deasupra), ca în integramele
 * clasice. Aruncă eroare dacă grila nu e validă, ca greșelile de conținut să
 * iasă la iveală imediat, nu în timpul jocului.
 */
export function buildBoard(puzzle: Puzzle): Board {
  const { rows, cols } = puzzle;
  const cells: Cell[] = Array.from({ length: rows * cols }, () => ({ kind: 'black' }) as Cell);
  const at = (r: number, c: number) => {
    if (r < 0 || c < 0 || r >= rows || c >= cols) {
      throw new Error(`[${puzzle.id}] poziție în afara grilei: ${r},${c}`);
    }
    return r * cols + c;
  };

  const words: Word[] = puzzle.words.map((w, id) => {
    const dr = w.dir === 'down' ? 1 : 0;
    const dc = w.dir === 'across' ? 1 : 0;
    const idxs: number[] = [];
    for (let k = 0; k < w.answer.length; k++) {
      const idx = at(w.row + dr * k, w.col + dc * k);
      const ch = w.answer[k];
      const existing = cells[idx];
      if (existing.kind === 'letter') {
        if (existing.answer !== ch) {
          throw new Error(`[${puzzle.id}] ${w.answer}: conflict de literă la ${idx}`);
        }
        existing.words.push(id);
      } else if (existing.kind === 'def') {
        throw new Error(`[${puzzle.id}] ${w.answer}: trece peste o căsuță de definiție`);
      } else {
        cells[idx] = { kind: 'letter', answer: ch, words: [id] };
      }
      idxs.push(idx);
    }
    return { ...w, id, num: 0, cells: idxs, defCell: at(w.row - dr, w.col - dc) };
  });

  for (const w of words) {
    if (cells[w.defCell].kind !== 'black') {
      throw new Error(`[${puzzle.id}] ${w.answer}: căsuța de definiție e ocupată`);
    }
    cells[w.defCell] = { kind: 'def', wordId: w.id, dir: w.dir, num: 0 };
  }

  // Orice șir de două sau mai multe litere alăturate trebuie să fie un cuvânt declarat;
  // altfel grila ar conține „cuvinte” apărute din greșeală, fără definiție.
  const declared = new Set(words.map((w) => `${w.dir}:${w.cells[0]}:${w.cells.length}`));
  const isLetter = (r: number, c: number) => r >= 0 && c >= 0 && r < rows && c < cols && cells[r * cols + c].kind === 'letter';
  for (const dir of ['across', 'down'] as const) {
    const dr = dir === 'down' ? 1 : 0;
    const dc = dir === 'across' ? 1 : 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!isLetter(r, c) || isLetter(r - dr, c - dc)) continue;
        let len = 1;
        while (isLetter(r + dr * len, c + dc * len)) len++;
        if (len > 1 && !declared.has(`${dir}:${r * cols + c}:${len}`)) {
          throw new Error(`[${puzzle.id}] litere alăturate fără cuvânt la rândul ${r}, coloana ${c} (${dir})`);
        }
      }
    }
  }

  [...words]
    .sort((a, b) => a.defCell - b.defCell)
    .forEach((w, i) => {
      w.num = i + 1;
      const def = cells[w.defCell];
      if (def.kind === 'def') def.num = i + 1;
    });

  puzzle.secret.cells.forEach(([r, c], k) => {
    const cell = cells[at(r, c)];
    if (cell.kind !== 'letter' || cell.answer !== puzzle.secret.word[k]) {
      throw new Error(`[${puzzle.id}] cuvântul secret nu se potrivește la litera ${k + 1}`);
    }
    cell.secretPos = k + 1;
  });

  return { puzzle, cells, words };
}

export function answerAt(board: Board, cell: number): string {
  const c = board.cells[cell];
  return c.kind === 'letter' ? c.answer : '';
}

export function isWordCorrect(board: Board, word: Word, entries: string[]): boolean {
  return word.cells.every((c) => entries[c] === answerAt(board, c));
}

/** Cuvintele în ordinea numerelor din căsuțele de definiție. */
export function wordsByNum(board: Board): Word[] {
  return [...board.words].sort((a, b) => a.num - b.num);
}
