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
  {
    id: 'nr-144',
    title: 'Nr. 144',
    level: 'greu',
    rows: 10,
    cols: 10,
    words: [
      { answer: 'BONUS', clue: 'Îl iei când treci nivelul', dir: 'across', row: 1, col: 1 },
      { answer: 'NOR', clue: 'Acolo îți stau pozele din telefon', dir: 'across', row: 1, col: 7 },
      { answer: 'TASTA', display: 'TASTĂ', clue: 'Cea de Enter închide discuția', dir: 'across', row: 3, col: 3 },
      { answer: 'NISIP', clue: 'Îl aduci acasă în papuci, de la mare', dir: 'across', row: 5, col: 1 },
      { answer: 'EGO', clue: 'Crește cu fiecare like', dir: 'across', row: 5, col: 7 },
      { answer: 'FORTA', display: 'FORȚĂ', clue: 'Să fie cu tine, zic Jedi', dir: 'across', row: 7, col: 3 },
      { answer: 'CAMPION', clue: 'Ia cupa acasă', dir: 'across', row: 9, col: 3 },
      { answer: 'BACON', clue: 'Șuncă pe englezește, dar crocantă', dir: 'down', row: 1, col: 1 },
      { answer: 'NET', clue: 'Fără el, telefonul e doar ceas', dir: 'down', row: 1, col: 3 },
      { answer: 'RETRO', clue: 'Vechi, dar la modă', dir: 'down', row: 1, col: 9 },
      { answer: 'SUPER', clue: 'Mai mult decât bine', dir: 'down', row: 3, col: 5 },
      { answer: 'ARENA', display: 'ARENĂ', clue: 'Stadion pentru concerte mari', dir: 'down', row: 3, col: 7 },
      { answer: 'SEF', display: 'ȘEF', clue: 'Îți dă mail vineri la cinci', dir: 'down', row: 5, col: 3 },
      { answer: 'ORA', display: 'ORĂ', clue: 'La mate pare că ține trei', dir: 'down', row: 7, col: 4 },
      { answer: 'TOP', clue: 'Clasament sau bluză scurtă', dir: 'down', row: 7, col: 6 },
      { answer: 'FAN', clue: 'Știe toate versurile pe de rost', dir: 'down', row: 7, col: 9 },
    ],
    secret: {
      word: 'SPORT',
      cells: [
        [1, 5],
        [5, 5],
        [5, 9],
        [8, 4],
        [3, 3],
      ],
    },
  },
];
