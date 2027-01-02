import { useCallback, useEffect, useRef, useState } from 'react';
import { type Board, wordsByNum } from './board';

export interface Selection {
  word: number;
  cell: number;
}

/** Scoate diacriticele și întoarce litera mare, sau '' dacă nu e literă. */
function toLetter(key: string): string {
  if (key.length !== 1) return '';
  const base = key.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  return /^[A-Z]$/.test(base) ? base : '';
}

/**
 * Starea de tastare a unei integrame: ce a scris jucătorul, ce cuvânt și ce
 * căsuță sunt selectate. Regulile jocului (ce e blocat, cine a câștigat) rămân
 * în ecranul care folosește hook-ul și intră aici doar prin `canEdit`.
 */
export function useCrossword(board: Board, canEdit: (cell: number) => boolean, enabled: boolean) {
  const first = wordsByNum(board)[0];
  const [entries, setEntries] = useState<string[]>(() => board.cells.map(() => ''));
  const [sel, setSel] = useState<Selection>({ word: first.id, cell: first.cells[0] });

  // Sursa de adevăr sincronă: două taste apăsate rapid nu trebuie să vadă stare veche.
  const live = useRef({ entries, sel, canEdit, enabled });
  live.current.canEdit = canEdit;
  live.current.enabled = enabled;

  const commitEntries = useCallback((next: string[]) => {
    live.current.entries = next;
    setEntries(next);
  }, []);
  const commitSel = useCallback((next: Selection) => {
    live.current.sel = next;
    setSel(next);
  }, []);

  const selectWord = useCallback(
    (wordId: number) => {
      const { entries: e, canEdit: ok } = live.current;
      const cells = board.words[wordId].cells;
      const target = cells.find((c) => ok(c) && !e[c]) ?? cells.find((c) => ok(c)) ?? cells[0];
      commitSel({ word: wordId, cell: target });
    },
    [board, commitSel],
  );

  const selectCell = useCallback(
    (index: number) => {
      const cell = board.cells[index];
      if (cell.kind === 'def') return selectWord(cell.wordId);
      if (cell.kind !== 'letter') return;
      const cur = live.current.sel;
      if (index === cur.cell && cell.words.length > 1) {
        const other = cell.words.find((w) => w !== cur.word) ?? cur.word;
        return commitSel({ word: other, cell: index });
      }
      const dir = board.words[cur.word].dir;
      const word = cell.words.includes(cur.word)
        ? cur.word
        : (cell.words.find((w) => board.words[w].dir === dir) ?? cell.words[0]);
      commitSel({ word, cell: index });
    },
    [board, commitSel, selectWord],
  );

  /** Întoarce false dacă litera nu a putut fi scrisă (căsuță blocată). */
  const typeLetter = useCallback(
    (ch: string): boolean => {
      const { entries: e, sel: s, canEdit: ok, enabled: on } = live.current;
      if (!on) return false;
      const cells = board.words[s.word].cells;
      const pos = cells.indexOf(s.cell);
      let next = e;
      let written = false;
      if (ok(s.cell)) {
        next = e.slice();
        next[s.cell] = ch;
        commitEntries(next);
        written = true;
      }
      const free = (c: number) => ok(c) && !next[c];
      const target = cells.slice(pos + 1).find(free) ?? cells.find(free);
      if (target !== undefined) commitSel({ word: s.word, cell: target });
      return written;
    },
    [board, commitEntries, commitSel],
  );

  const backspace = useCallback(() => {
    const { entries: e, sel: s, canEdit: ok, enabled: on } = live.current;
    if (!on) return;
    const cells = board.words[s.word].cells;
    let target = s.cell;
    if (!ok(target) || !e[target]) {
      const before = cells.slice(0, cells.indexOf(s.cell)).reverse().find((c) => ok(c));
      if (before === undefined) return;
      target = before;
    }
    const next = e.slice();
    next[target] = '';
    commitEntries(next);
    commitSel({ word: s.word, cell: target });
  }, [board, commitEntries, commitSel]);

  /** Trece la cuvântul următor (sau anterior), sărind peste cele pentru care `skip` e true. */
  const stepWord = useCallback(
    (delta: 1 | -1, skip?: (wordId: number) => boolean) => {
      const order = wordsByNum(board);
      const start = order.findIndex((w) => w.id === live.current.sel.word);
      for (let k = 1; k <= order.length; k++) {
        const w = order[(start + delta * k + order.length * k) % order.length];
        if (!skip || !skip(w.id)) return selectWord(w.id);
      }
    },
    [board, selectWord],
  );

  /** Scrie litere direct în grilă (bot, furt de cuvânt), fără să miște cursorul. */
  const fill = useCallback(
    (cells: number[], letters: string[]) => {
      const next = live.current.entries.slice();
      cells.forEach((c, i) => (next[c] = letters[i]));
      commitEntries(next);
    },
    [commitEntries],
  );

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      // Când sunt două grile pe ecran, doar cea activă ascultă tastatura.
      if (!live.current.enabled || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === 'Backspace') {
        ev.preventDefault();
        backspace();
      } else if (ev.key === 'Tab' || ev.key === 'Enter') {
        ev.preventDefault();
        stepWord(ev.shiftKey ? -1 : 1);
      } else {
        const ch = toLetter(ev.key);
        if (ch) typeLetter(ch);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [backspace, stepWord, typeLetter]);

  return { entries, sel, selectCell, selectWord, typeLetter, backspace, stepWord, fill };
}

export type Crossword = ReturnType<typeof useCrossword>;
