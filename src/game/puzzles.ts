import type { Puzzle } from './board';

/*
 * Grilele prototipului. Rândul 0 și coloana 0 sunt rama cu căsuțe de definiție,
 * deci literele încep de la rândul/coloana 1.
 */

export const PUZZLES: Puzzle[] = [
  {
    id: 'nr-142',
    title: 'Nr. 142',
    level: 'chill',
    rows: 6,
    cols: 6,
    words: [
      { answer: 'TREND', clue: 'Viral azi, uitat mâine', dir: 'across', row: 1, col: 1 },
      { answer: 'PROFA', display: 'PROFĂ', clue: 'Te ascultă fix când n-ai învățat', dir: 'across', row: 3, col: 1 },
      { answer: 'STIMA', display: 'STIMĂ', clue: 'Cea de sine scade lunea', dir: 'across', row: 5, col: 1 },
      { answer: 'TAPAS', clue: 'Gustări spaniole, porții mici', dir: 'down', row: 1, col: 1 },
      { answer: 'EMOJI', clue: 'Fețe galbene în loc de cuvinte', dir: 'down', row: 1, col: 3 },
      { answer: 'DRAMA', display: 'DRAMĂ', clue: 'Se lasă în grupul de WhatsApp', dir: 'down', row: 1, col: 5 },
    ],
    secret: {
      word: 'MOFT',
      cells: [
        [2, 3],
        [3, 3],
        [3, 4],
        [5, 2],
      ],
    },
  },
  {
    id: 'nr-143',
    title: 'Nr. 143',
    level: 'mediu',
    rows: 8,
    cols: 8,
    words: [
      { answer: 'TREND', clue: 'Viral azi, uitat mâine', dir: 'across', row: 1, col: 1 },
      { answer: 'AUDIO', clue: 'Îl trimiți când ți-e lene să scrii', dir: 'across', row: 3, col: 3 },
      { answer: 'STIMA', display: 'STIMĂ', clue: 'Cea de sine scade lunea', dir: 'across', row: 5, col: 1 },
      { answer: 'ROATA', display: 'ROATĂ', clue: 'A cincea e mereu în plus', dir: 'across', row: 7, col: 3 },
      { answer: 'TAPAS', clue: 'Gustări spaniole, porții mici', dir: 'down', row: 1, col: 1 },
      { answer: 'ERA', display: 'ERĂ', clue: 'A dinozaurilor s-a terminat prost', dir: 'down', row: 1, col: 3 },
      { answer: 'DRAMA', display: 'DRAMĂ', clue: 'Se lasă în grupul de WhatsApp', dir: 'down', row: 3, col: 5 },
      { answer: 'OPERA', display: 'OPERĂ', clue: 'Spectacol cu soprane sau browser uitat', dir: 'down', row: 3, col: 7 },
      { answer: 'IAR', clue: 'Din nou, pe scurt', dir: 'down', row: 5, col: 3 },
    ],
    secret: {
      word: 'MODA',
      cells: [
        [5, 4],
        [3, 7],
        [1, 5],
        [7, 5],
      ],
    },
  },
];
