// Conturi, sesiuni și istoricul de joc. Cu DATABASE_URL stau în Postgres;
// fără, în memorie (dezvoltare locală: totul dispare la repornire).
//
// Un utilizator:  { id, username, displayName, color, passwordHash, createdAt }
// Un meci:        { category, size, seats, durationMs, hasBot, players: [{ userId, name, score, raids, place, won, bot }] }
//
// Meciurile cu boți se păstrează ca antrenament, dar nu intră în victorii și în clasament.

const RECENT_MATCHES = 10;
const LEADERBOARD_SIZE = 20;

function memoryAccounts() {
  let nextUser = 1;
  const users = [];
  const sessions = new Map();
  const matches = [];
  const solos = [];

  const statsFor = (id) => {
    const mine = matches.flatMap((m) => m.players.filter((p) => p.userId === id).map((p) => ({ m, p })));
    const ranked = mine.filter(({ m }) => !m.hasBot);
    const solo = solos.filter((s) => s.userId === id);
    return {
      duels: ranked.length,
      wins: ranked.filter(({ p }) => p.won).length,
      raids: mine.reduce((n, { p }) => n + p.raids, 0),
      points: mine.reduce((n, { p }) => n + p.score, 0),
      botMatches: mine.length - ranked.length,
      solos: solo.length,
      bestSoloMs: solo.length ? Math.min(...solo.map((s) => s.ms)) : null,
    };
  };

  return {
    kind: 'memory',
    async createUser(u) {
      if (users.some((x) => x.username === u.username)) return null;
      const row = { id: nextUser++, color: 'orange', createdAt: new Date().toISOString(), ...u };
      users.push(row);
      return { ...row };
    },
    async userByUsername(username) {
      const u = users.find((x) => x.username === username);
      return u ? { ...u } : null;
    },
    async userById(id) {
      const u = users.find((x) => x.id === id);
      return u ? { ...u } : null;
    },
    async updateUser(id, change) {
      const u = users.find((x) => x.id === id);
      if (!u) return null;
      // Doar câmpurile date se schimbă; unul lipsă nu trebuie să-l șteargă pe cel vechi.
      if (change.displayName !== undefined) u.displayName = change.displayName;
      if (change.color !== undefined) u.color = change.color;
      return { ...u };
    },
    async createSession(tokenHash, userId, expiresAt) {
      sessions.set(tokenHash, { userId, expiresAt });
    },
    async sessionUser(tokenHash) {
      const s = sessions.get(tokenHash);
      return s && s.expiresAt > Date.now() ? s.userId : null;
    },
    async deleteSession(tokenHash) {
      sessions.delete(tokenHash);
    },
    async recordMatch(match) {
      matches.push({ ...match, playedAt: new Date().toISOString() });
    },
    async recordSolo(solo) {
      solos.push({ ...solo, playedAt: new Date().toISOString() });
    },
    async profileStats(id) {
      const recent = matches
        .filter((m) => m.players.some((p) => p.userId === id))
        .slice(-RECENT_MATCHES)
        .reverse()
        .map((m) => ({ playedAt: m.playedAt, category: m.category, seats: m.seats, hasBot: m.hasBot, players: m.players.map((p) => ({ name: p.name, score: p.score, place: p.place, me: p.userId === id })) }));
      return { ...statsFor(id), recent };
    },
    async leaderboard() {
      return users
        .map((u) => ({ username: u.username, displayName: u.displayName, color: u.color, ...statsFor(u.id) }))
        .filter((u) => u.duels > 0)
        .sort((a, b) => b.wins - a.wins || a.duels - b.duels)
        .slice(0, LEADERBOARD_SIZE)
        .map(({ username, displayName, color, wins, duels }) => ({ username, displayName, color, wins, duels }));
    },
  };
}

async function postgresAccounts(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id            serial PRIMARY KEY,
      username      text NOT NULL UNIQUE,
      display_name  text NOT NULL,
      color         text NOT NULL DEFAULT 'orange',
      password_hash text NOT NULL,
      created_at    timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY,
      user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matches (
      id          serial PRIMARY KEY,
      played_at   timestamptz NOT NULL DEFAULT now(),
      category    text,
      size        integer NOT NULL,
      seats       integer NOT NULL,
      duration_ms integer NOT NULL,
      has_bot     boolean NOT NULL DEFAULT false
    );
    CREATE TABLE IF NOT EXISTS match_players (
      match_id integer NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id  integer REFERENCES users(id) ON DELETE SET NULL,
      name     text NOT NULL,
      score    integer NOT NULL,
      raids    integer NOT NULL,
      place    integer NOT NULL,
      won      boolean NOT NULL,
      bot      boolean NOT NULL DEFAULT false
    );
    CREATE INDEX IF NOT EXISTS match_players_user_idx ON match_players (user_id);
    CREATE INDEX IF NOT EXISTS match_players_match_idx ON match_players (match_id);
    CREATE TABLE IF NOT EXISTS solo_results (
      id        serial PRIMARY KEY,
      user_id   integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title     text NOT NULL,
      ms        integer NOT NULL,
      hints     integer NOT NULL,
      played_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS solo_results_user_idx ON solo_results (user_id);
  `);
  await pool.query('DELETE FROM sessions WHERE expires_at < now()');

  const USER = 'id, username, display_name AS "displayName", color, password_hash AS "passwordHash", created_at AS "createdAt"';
  return {
    kind: 'postgres',
    async createUser(u) {
      const res = await pool.query(`INSERT INTO users (username, display_name, password_hash) VALUES ($1, $2, $3) ON CONFLICT (username) DO NOTHING RETURNING ${USER}`, [
        u.username,
        u.displayName,
        u.passwordHash,
      ]);
      return res.rows[0] ?? null;
    },
    async userByUsername(username) {
      return (await pool.query(`SELECT ${USER} FROM users WHERE username = $1`, [username])).rows[0] ?? null;
    },
    async userById(id) {
      return (await pool.query(`SELECT ${USER} FROM users WHERE id = $1`, [id])).rows[0] ?? null;
    },
    async updateUser(id, change) {
      const res = await pool.query(`UPDATE users SET display_name = COALESCE($2, display_name), color = COALESCE($3, color) WHERE id = $1 RETURNING ${USER}`, [
        id,
        change.displayName ?? null,
        change.color ?? null,
      ]);
      return res.rows[0] ?? null;
    },
    async createSession(tokenHash, userId, expiresAt) {
      await pool.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [tokenHash, userId, new Date(expiresAt)]);
    },
    async sessionUser(tokenHash) {
      return (await pool.query('SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()', [tokenHash])).rows[0]?.user_id ?? null;
    },
    async deleteSession(tokenHash) {
      await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },
    async recordMatch(m) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query('INSERT INTO matches (category, size, seats, duration_ms, has_bot) VALUES ($1, $2, $3, $4, $5) RETURNING id', [
          m.category,
          m.size,
          m.seats,
          m.durationMs,
          m.hasBot,
        ]);
        for (const p of m.players) {
          await client.query('INSERT INTO match_players (match_id, user_id, name, score, raids, place, won, bot) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [
            rows[0].id,
            p.userId,
            p.name,
            p.score,
            p.raids,
            p.place,
            p.won,
            p.bot,
          ]);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async recordSolo(s) {
      await pool.query('INSERT INTO solo_results (user_id, title, ms, hints) VALUES ($1, $2, $3, $4)', [s.userId, s.title, s.ms, s.hints]);
    },
    async profileStats(id) {
      const duel = (
        await pool.query(
          `SELECT count(*) FILTER (WHERE NOT m.has_bot)::int AS duels,
                  count(*) FILTER (WHERE NOT m.has_bot AND p.won)::int AS wins,
                  count(*) FILTER (WHERE m.has_bot)::int AS "botMatches",
                  COALESCE(sum(p.raids), 0)::int AS raids,
                  COALESCE(sum(p.score), 0)::int AS points
             FROM match_players p JOIN matches m ON m.id = p.match_id
            WHERE p.user_id = $1`,
          [id],
        )
      ).rows[0];
      const solo = (await pool.query('SELECT count(*)::int AS solos, min(ms)::int AS "bestSoloMs" FROM solo_results WHERE user_id = $1', [id])).rows[0];
      const recent = (
        await pool.query(
          `SELECT m.played_at AS "playedAt", m.category, m.seats, m.has_bot AS "hasBot",
                  json_agg(json_build_object('name', p.name, 'score', p.score, 'place', p.place, 'me', p.user_id = $1) ORDER BY p.place) AS players
             FROM matches m JOIN match_players p ON p.match_id = m.id
            WHERE m.id IN (SELECT match_id FROM match_players WHERE user_id = $1)
            GROUP BY m.id
            ORDER BY m.played_at DESC
            LIMIT $2`,
          [id, RECENT_MATCHES],
        )
      ).rows.map((r) => ({ ...r, players: r.players.map((p) => ({ ...p, me: p.me === true })) }));
      return { ...duel, ...solo, recent };
    },
    async leaderboard() {
      return (
        await pool.query(
          `SELECT u.username, u.display_name AS "displayName", u.color,
                  count(*) FILTER (WHERE p.won)::int AS wins, count(*)::int AS duels
             FROM users u
             JOIN match_players p ON p.user_id = u.id
             JOIN matches m ON m.id = p.match_id AND NOT m.has_bot
            GROUP BY u.id
            ORDER BY wins DESC, duels ASC
            LIMIT $1`,
          [LEADERBOARD_SIZE],
        )
      ).rows;
    },
  };
}

export async function createAccounts(databaseUrl) {
  return databaseUrl ? postgresAccounts(databaseUrl) : memoryAccounts();
}
