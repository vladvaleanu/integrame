// Biblioteca de cuvinte și categoriile ei. Cu DATABASE_URL stau în Postgres;
// fără, în memorie (dezvoltare locală: modificările dispar la repornire).
//
// Un cuvânt:     { id, answer, display, clue, active, categoryId, status, proposedBy, proposerId }
//                proposerId e contul celui care l-a propus, dacă era autentificat.
// O categorie:   { id, slug, name, description, status, proposedBy }
//
// status la cuvinte:   'approved' (în joc) | 'proposed' (așteaptă aprobarea adminului)
// status la categorii: 'active' (oferită jucătorilor) | 'hidden' (doar în admin) | 'proposed'
import { SEED_CATEGORIES } from './words.seed.js';
import { toAnswer } from './generate.js';

/** Câte cuvinte active trebuie să aibă o categorie ca să fie oferită jucătorilor. */
export const MIN_CATEGORY_WORDS = 15;

/** „Muzică și filme” → „muzica-si-filme”. */
function slugify(name) {
  return (
    toAnswer(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'categorie'
  );
}

function uniqueSlug(name, taken) {
  const base = slugify(name);
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

function memoryStore() {
  let nextCat = 1;
  let nextWord = 1;
  const categories = [];
  const words = [];
  for (const c of SEED_CATEGORIES) {
    // Un pachet cu `into` adaugă cuvinte într-o categorie existentă; celelalte își creează categoria.
    const target = c.into ? categories.find((x) => x.slug === c.into) : null;
    if (c.into && !target) continue;
    const id = target ? target.id : nextCat++;
    if (!target) categories.push({ id, slug: c.slug, name: c.name, description: c.description, status: 'active', proposedBy: null });
    for (const [display, clue] of c.words) {
      words.push({ id: nextWord++, answer: toAnswer(display), display, clue, active: true, categoryId: id, status: 'approved', proposedBy: null, proposerId: null });
    }
  }

  return {
    kind: 'memory',
    async listCategories() {
      return categories.map((c) => ({ ...c }));
    },
    async addCategory(c) {
      const row = { id: nextCat++, slug: uniqueSlug(c.name, new Set(categories.map((x) => x.slug))), ...c };
      categories.push(row);
      return { ...row };
    },
    async updateCategory(id, c) {
      const row = categories.find((x) => x.id === id);
      if (!row) return null;
      Object.assign(row, c);
      return { ...row };
    },
    async deleteCategory(id) {
      const i = categories.findIndex((x) => x.id === id);
      if (i === -1) return false;
      categories.splice(i, 1);
      for (const w of words) if (w.categoryId === id) w.categoryId = null;
      return true;
    },
    async listWords() {
      return words.map((w) => ({ ...w }));
    },
    async addWord(w) {
      const row = { id: nextWord++, ...w };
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
    async countContributions(userId) {
      return words.filter((w) => w.proposerId === userId && w.status === 'approved').length;
    },
  };
}

async function postgresStore(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS categories (
      id          serial PRIMARY KEY,
      slug        text NOT NULL UNIQUE,
      name        text NOT NULL,
      description text NOT NULL DEFAULT '',
      status      text NOT NULL DEFAULT 'active',
      proposed_by text,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS words (
      id         serial PRIMARY KEY,
      answer     text NOT NULL,
      display    text NOT NULL,
      clue       text NOT NULL,
      active     boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE words ADD COLUMN IF NOT EXISTS category_id integer REFERENCES categories(id) ON DELETE SET NULL;
    ALTER TABLE words ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'approved';
    ALTER TABLE words ADD COLUMN IF NOT EXISTS proposed_by text;
    ALTER TABLE words ADD COLUMN IF NOT EXISTS proposer_id integer;
    CREATE INDEX IF NOT EXISTS words_answer_idx ON words (answer);
    CREATE INDEX IF NOT EXISTS words_category_idx ON words (category_id);
  `);

  // Pachetele de pornire (server/words.seed.js) se aplică o singură dată fiecare; seed_log ține minte
  // care au fost aplicate, ca o categorie ștearsă sau redenumită din admin să nu reapară la repornire.
  await pool.query('CREATE TABLE IF NOT EXISTS seed_log (slug text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const applied = new Set((await pool.query('SELECT slug FROM seed_log')).rows.map((r) => r.slug));
  for (const c of SEED_CATEGORIES) {
    if (applied.has(c.slug)) continue;
    if (c.into) {
      // Pachet suplimentar: cuvintele merg în categoria țintă, dacă mai există. Ce e deja acolo nu se dublează.
      const target = (await pool.query('SELECT id FROM categories WHERE slug = $1', [c.into])).rows[0];
      if (target) {
        const have = new Set((await pool.query('SELECT answer FROM words WHERE category_id = $1', [target.id])).rows.map((r) => r.answer));
        const fresh = c.words.filter(([display]) => !have.has(toAnswer(display)));
        if (fresh.length) {
          await pool.query(
            'INSERT INTO words (answer, display, clue, category_id) SELECT a, d, c, $4 FROM unnest($1::text[], $2::text[], $3::text[]) AS t(a, d, c)',
            [fresh.map(([display]) => toAnswer(display)), fresh.map(([display]) => display), fresh.map(([, clue]) => clue), target.id],
          );
        }
      }
      await pool.query('INSERT INTO seed_log (slug) VALUES ($1) ON CONFLICT DO NOTHING', [c.slug]);
      continue;
    }
    const existing = (await pool.query('SELECT id FROM categories WHERE slug = $1', [c.slug])).rows[0];
    if (!existing) {
      const id = (await pool.query('INSERT INTO categories (slug, name, description) VALUES ($1, $2, $3) RETURNING id', [c.slug, c.name, c.description])).rows[0].id;
      const answers = c.words.map(([display]) => toAnswer(display));
      // Cuvintele dinaintea categoriilor (fără categorie) își găsesc locul; restul se adaugă.
      const moved = (await pool.query('UPDATE words SET category_id = $1 WHERE category_id IS NULL AND answer = ANY($2::text[]) RETURNING answer', [id, answers])).rows.map((r) => r.answer);
      const fresh = c.words.filter(([display]) => !moved.includes(toAnswer(display)));
      if (fresh.length) {
        await pool.query(
          'INSERT INTO words (answer, display, clue, category_id) SELECT a, d, c, $4 FROM unnest($1::text[], $2::text[], $3::text[]) AS t(a, d, c)',
          [fresh.map(([display]) => toAnswer(display)), fresh.map(([display]) => display), fresh.map(([, clue]) => clue), id],
        );
      }
    }
    await pool.query('INSERT INTO seed_log (slug) VALUES ($1) ON CONFLICT DO NOTHING', [c.slug]);
  }

  const CAT = 'id, slug, name, description, status, proposed_by AS "proposedBy"';
  const WORD = 'id, answer, display, clue, active, category_id AS "categoryId", status, proposed_by AS "proposedBy", proposer_id AS "proposerId"';
  return {
    kind: 'postgres',
    async listCategories() {
      return (await pool.query(`SELECT ${CAT} FROM categories ORDER BY name`)).rows;
    },
    async addCategory(c) {
      const taken = new Set((await pool.query('SELECT slug FROM categories')).rows.map((r) => r.slug));
      const res = await pool.query(`INSERT INTO categories (slug, name, description, status, proposed_by) VALUES ($1, $2, $3, $4, $5) RETURNING ${CAT}`, [
        uniqueSlug(c.name, taken),
        c.name,
        c.description,
        c.status,
        c.proposedBy,
      ]);
      return res.rows[0];
    },
    async updateCategory(id, c) {
      const res = await pool.query(`UPDATE categories SET name = $2, description = $3, status = $4 WHERE id = $1 RETURNING ${CAT}`, [id, c.name, c.description, c.status]);
      return res.rows[0] ?? null;
    },
    async deleteCategory(id) {
      return (await pool.query('DELETE FROM categories WHERE id = $1', [id])).rowCount === 1;
    },
    async listWords() {
      return (await pool.query(`SELECT ${WORD} FROM words ORDER BY answer, id`)).rows;
    },
    async addWord(w) {
      const res = await pool.query(`INSERT INTO words (answer, display, clue, active, category_id, status, proposed_by, proposer_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${WORD}`, [
        w.answer,
        w.display,
        w.clue,
        w.active,
        w.categoryId,
        w.status,
        w.proposedBy,
        w.proposerId ?? null,
      ]);
      return res.rows[0];
    },
    async updateWord(id, w) {
      const res = await pool.query(`UPDATE words SET answer = $2, display = $3, clue = $4, active = $5, category_id = $6, status = $7 WHERE id = $1 RETURNING ${WORD}`, [
        id,
        w.answer,
        w.display,
        w.clue,
        w.active,
        w.categoryId,
        w.status,
      ]);
      return res.rows[0] ?? null;
    },
    async deleteWord(id) {
      return (await pool.query('DELETE FROM words WHERE id = $1', [id])).rowCount === 1;
    },
    async countContributions(userId) {
      return (await pool.query("SELECT count(*)::int AS n FROM words WHERE proposer_id = $1 AND status = 'approved'", [userId])).rows[0].n;
    },
  };
}

export async function createStore(databaseUrl) {
  return databaseUrl ? postgresStore(databaseUrl) : memoryStore();
}

/**
 * Ce folosește jocul din bibliotecă, ținut în memorie: cuvintele aprobate și active,
 * plus categoriile pe care le pot alege jucătorii. Adminul apelează `refresh()` după
 * fiecare modificare, ca următoarea grilă să o vadă imediat.
 */
export async function createWordBank(store) {
  let words = [];
  let playable = [];

  const refresh = async () => {
    const [allWords, allCats] = await Promise.all([store.listWords(), store.listCategories()]);
    words = allWords.filter((w) => w.active && w.status === 'approved').map((w) => ({ answer: w.answer, display: w.display, clue: w.clue, categoryId: w.categoryId }));
    playable = allCats
      .filter((c) => c.status === 'active')
      .map((c) => ({ id: c.id, slug: c.slug, name: c.name, description: c.description, by: c.proposedBy, words: words.filter((w) => w.categoryId === c.id).length }))
      .filter((c) => c.words >= MIN_CATEGORY_WORDS)
      .sort((a, b) => b.words - a.words);
  };
  await refresh();

  return {
    /** Categoriile pe care le pot alege jucătorii. */
    categories: () => playable,
    category: (id) => playable.find((c) => c.id === id) ?? null,
    /**
     * Cuvintele pentru generator. Cu o categorie, cele din ea sunt marcate `pref`:
     * generatorul le folosește întâi și completează din restul bibliotecii doar dacă rămâne fără.
     */
    words: (categoryId = null) => (categoryId === null ? words : words.map((w) => ({ ...w, pref: w.categoryId === categoryId }))),
    refresh,
  };
}
