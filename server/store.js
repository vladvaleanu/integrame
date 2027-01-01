// Unde se păstrează provocările. Cu DATABASE_URL folosește Postgres; fără,
// ține totul în memorie (dezvoltare locală: datele dispar la repornire).
import { randomBytes } from 'node:crypto';

const MAX_ATTEMPTS_SHOWN = 30;

const newId = () => randomBytes(6).toString('base64url');

function memoryStore() {
  const challenges = new Map();
  return {
    kind: 'memory',
    async createChallenge(c) {
      const id = newId();
      challenges.set(id, { ...c, id, createdAt: new Date().toISOString(), attempts: [] });
      return id;
    },
    async getChallenge(id) {
      const c = challenges.get(id);
      return c ? { ...c, attempts: c.attempts.slice(-MAX_ATTEMPTS_SHOWN) } : null;
    },
    async addAttempt(id, a) {
      const c = challenges.get(id);
      if (!c) return false;
      c.attempts.push({ ...a, createdAt: new Date().toISOString() });
      return true;
    },
  };
}

async function postgresStore(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS challenges (
      id           text PRIMARY KEY,
      puzzle_id    text NOT NULL,
      creator_name text NOT NULL,
      total_ms     integer NOT NULL,
      claims       jsonb NOT NULL,
      created_at   timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE challenges ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}';
    CREATE TABLE IF NOT EXISTS attempts (
      id           bigserial PRIMARY KEY,
      challenge_id text NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
      name         text NOT NULL,
      mine         integer NOT NULL,
      theirs       integer NOT NULL,
      ms           integer NOT NULL,
      created_at   timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS attempts_challenge_idx ON attempts (challenge_id, id);
  `);

  return {
    kind: 'postgres',
    async createChallenge(c) {
      const id = newId();
      await pool.query(
        'INSERT INTO challenges (id, puzzle_id, creator_name, total_ms, claims, settings) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, c.puzzleId, c.creatorName, c.totalMs, JSON.stringify(c.claims), JSON.stringify(c.settings)],
      );
      return id;
    },
    async getChallenge(id) {
      const { rows } = await pool.query('SELECT * FROM challenges WHERE id = $1', [id]);
      if (rows.length === 0) return null;
      const attempts = await pool.query(
        'SELECT name, mine, theirs, ms, created_at FROM attempts WHERE challenge_id = $1 ORDER BY id DESC LIMIT $2',
        [id, MAX_ATTEMPTS_SHOWN],
      );
      const c = rows[0];
      return {
        id: c.id,
        puzzleId: c.puzzle_id,
        creatorName: c.creator_name,
        totalMs: c.total_ms,
        claims: c.claims,
        settings: c.settings,
        createdAt: c.created_at,
        attempts: attempts.rows.reverse().map((a) => ({ name: a.name, mine: a.mine, theirs: a.theirs, ms: a.ms, createdAt: a.created_at })),
      };
    },
    async addAttempt(id, a) {
      const res = await pool.query(
        'INSERT INTO attempts (challenge_id, name, mine, theirs, ms) SELECT $1, $2, $3, $4, $5 WHERE EXISTS (SELECT 1 FROM challenges WHERE id = $1)',
        [id, a.name, a.mine, a.theirs, a.ms],
      );
      return res.rowCount === 1;
    },
  };
}

export async function createStore(databaseUrl) {
  return databaseUrl ? postgresStore(databaseUrl) : memoryStore();
}
