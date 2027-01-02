// Biblioteca de cuvinte. Cu DATABASE_URL stă în Postgres; fără, în memorie
// (dezvoltare locală: modificările dispar la repornire).
import { SEED_WORDS } from './words.seed.js';
import { toAnswer } from './generate.js';

const seedRows = () => SEED_WORDS.map(([display, clue]) => ({ answer: toAnswer(display), display, clue, active: true }));

function memoryStore() {
  let nextId = 1;
  const words = seedRows().map((w) => ({ id: nextId++, ...w }));
  return {
    kind: 'memory',
    async listWords() {
      return words.map((w) => ({ ...w }));
    },
    async addWord(w) {
      const row = { id: nextId++, ...w };
      words.push(row);
      return { ...row };
    },
    async updateWord(id, w) {
      const row = words.find((x) => x.id === id);
      if (!row) return null;
      Object.assign(row, w);
      return { ...row };
    },
    async deleteWord(id) {
      const i = words.findIndex((x) => x.id === id);
      if (i === -1) return false;
      words.splice(i, 1);
      return true;
    },
  };
}

async function postgresStore(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS words (
      id         serial PRIMARY KEY,
      answer     text NOT NULL,
      display    text NOT NULL,
      clue       text NOT NULL,
      active     boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS words_answer_idx ON words (answer);
  `);

  const { rows } = await pool.query('SELECT count(*)::int AS n FROM words');
  if (rows[0].n === 0) {
    const seed = seedRows();
    await pool.query(
      'INSERT INTO words (answer, display, clue) SELECT * FROM unnest($1::text[], $2::text[], $3::text[])',
      [seed.map((w) => w.answer), seed.map((w) => w.display), seed.map((w) => w.clue)],
    );
  }

  const COLS = 'id, answer, display, clue, active';
  return {
    kind: 'postgres',
    async listWords() {
      return (await pool.query(`SELECT ${COLS} FROM words ORDER BY answer, id`)).rows;
    },
    async addWord(w) {
      const res = await pool.query(`INSERT INTO words (answer, display, clue, active) VALUES ($1, $2, $3, $4) RETURNING ${COLS}`, [w.answer, w.display, w.clue, w.active]);
      return res.rows[0];
    },
    async updateWord(id, w) {
      const res = await pool.query(`UPDATE words SET answer = $2, display = $3, clue = $4, active = $5 WHERE id = $1 RETURNING ${COLS}`, [id, w.answer, w.display, w.clue, w.active]);
      return res.rows[0] ?? null;
    },
    async deleteWord(id) {
      return (await pool.query('DELETE FROM words WHERE id = $1', [id])).rowCount === 1;
    },
  };
}

export async function createStore(databaseUrl) {
  return databaseUrl ? postgresStore(databaseUrl) : memoryStore();
}

/**
 * Cuvintele active, ținute în memorie pentru generator. Adminul apelează
 * `refresh()` după fiecare modificare, ca următoarea grilă să o vadă imediat.
 */
export async function createWordBank(store) {
  let active = [];
  const refresh = async () => {
    active = (await store.listWords()).filter((w) => w.active).map((w) => ({ answer: w.answer, display: w.display, clue: w.clue }));
  };
  await refresh();
  return { words: () => active, refresh };
}
