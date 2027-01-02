// Dueluri live: doi sau trei jucători, fiecare cu grila lui, în același timp.
//
// Reguli:
//   - fiecare jucător primește o grilă generată, diferită de a adversarului;
//   - un cuvânt rezolvat pe grila ta aduce POINTS.own puncte;
//   - un cuvânt rezolvat pe grila altcuiva („atac”) aduce POINTS.raid puncte
//     și îl blochează: stăpânul grilei nu-l mai poate lua și nu-i vede literele;
//   - Îngheț, Ceață și Fur au o țintă: jucătorul pe a cărui grilă ești sau, dacă
//     ești pe grila ta, cel care conduce;
//   - puterile se plătesc cu energie, câștigată din cuvinte și din timp.
//
// Camerele trăiesc în memoria procesului. E suficient pentru un singur server;
// pe mai multe instanțe, starea trebuie mutată într-un loc comun (de exemplu Redis).
//
// Clientul trimite:   create | peek | join | rejoin | claim | attack | leave | rematch
//                     presence | invite | decline   (prieteni și invitații directe)
//                     chat                          (mesaje între jucătorii din cameră)
// Serverul răspunde:  joined | peek | state | hit | did | note | error
//                     invite | invite_gone | invited | chat
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { SIZES } from './generate.js';

const RULES = {
  points: { own: 10, raid: 15 },
  maxEnergy: 5,
  startEnergy: 1,
  energyEveryMs: 12_000,
  cost: { freeze: 2, fog: 2, shield: 3, steal: 5 },
  /** Îngheț: adversarul nu poate tasta deloc. */
  freezeMs: 4_000,
  /** Ceață: adversarul nu-și vede definițiile. */
  fogMs: 6_000,
  /** Scut: nimeni nu poate ataca grila ta. */
  shieldMs: 10_000,
  countdownMs: 4_000,
  lobbyTtlMs: 15 * 60_000,
  /** Cât are un jucător deconectat ca să revină înainte să piardă meciul. */
  graceMs: 20_000,
  overTtlMs: 5 * 60_000,
  /** Chat: lungimea unui mesaj, pauza minimă între două mesaje și câte se păstrează pentru cine revine. */
  chat: { maxLength: 80, minGapMs: 700, perMinute: 20, kept: 40 },
  bot: { names: ['mara_bot', 'radu_bot'], moveMinMs: 9_000, moveJitterMs: 7_000, raidChance: 0.25, powerMinMs: 18_000, powerJitterMs: 12_000 },
};
const DURATIONS = [120_000, 180_000, 300_000];

const rooms = new Map();
/** Codul scurt al fiecărei camere → id-ul ei. Codul e ce dictezi unui prieten; id-ul e în link. */
const codes = new Map();
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // fără 0/O și 1/I, ușor de confundat
/** Ce se întâmplă când se termină un meci (salvarea în istoric). Setat de attachLive. */
let onMatchOver = null;

function newCode() {
  for (;;) {
    const bytes = randomBytes(5);
    const code = Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
    if (!codes.has(code)) return code;
  }
}

/** Găsește o cameră după id (din link) sau după cod (tastat de mână, fără să conteze majusculele). */
function findRoom(key) {
  if (typeof key !== 'string') return undefined;
  return rooms.get(key) ?? rooms.get(codes.get(key.trim().toUpperCase()));
}

/** Jucătorii cu cont care au jocul deschis acum: id-ul contului → conexiunile lui de prezență. */
const online = new Map();
/** Invitațiile directe care încă așteaptă răspuns: id-ul invitatului → (id-ul camerei → invitația). */
const invites = new Map();

export const isOnline = (userId) => (online.get(userId)?.size ?? 0) > 0;

function notify(userId, msg) {
  for (const ws of online.get(userId) ?? []) send(ws, msg);
}

/** O cameră care a pornit sau s-a închis nu mai poate primi invitați: invitațiile ei dispar. */
function clearInvites(room) {
  for (const [userId, list] of invites) {
    if (!list.delete(room.id)) continue;
    notify(userId, { t: 'invite_gone', room: room.id });
    if (list.size === 0) invites.delete(userId);
  }
}

function dropRoom(room) {
  clearInvites(room);
  rooms.delete(room.id);
  codes.delete(room.code);
}

const newId = (bytes) => randomBytes(bytes).toString('base64url');
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function cleanName(v) {
  const name = typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) : '';
  return name || 'anonim';
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function scores(room) {
  const out = room.players.map(() => 0);
  for (const c of room.claims) out[c.who] += c.who === c.board ? RULES.points.own : RULES.points.raid;
  return out;
}

/** `full` adaugă și grilele: se trimit doar când cineva intră sau pornește meciul. */
function snapshot(room, now, full) {
  return {
    t: 'state',
    room: room.id,
    code: room.code,
    phase: room.phase,
    settings: room.settings,
    seats: room.settings.players,
    /** Crește la fiecare revanșă: clientul știe că a început un meci nou în aceeași cameră. */
    round: room.round,
    players: room.players.map((p) => ({ name: p.name, online: p.bot || p.ws !== null, out: p.out, again: p.again })),
    claims: room.claims,
    scores: scores(room),
    energy: room.players.map((p) => p.energy),
    shieldMs: room.shieldUntil.map((t) => Math.max(0, t - now)),
    startsInMs: room.phase === 'countdown' ? Math.max(0, room.startAt - now) : 0,
    leftMs: room.phase === 'playing' ? Math.max(0, room.endAt - now) : room.phase === 'over' ? 0 : room.settings.durationMs,
    winner: room.winner,
    reason: room.reason,
    ...(full ? { puzzles: room.puzzles, chat: room.chat } : {}),
  };
}

function broadcast(room, full = false) {
  const snap = snapshot(room, Date.now(), full);
  for (const p of room.players) send(p.ws, snap);
}

/** Cine conduce dintre jucătorii dați (indici). La egalitate, unul la întâmplare. */
function leaderOf(room, indexes) {
  const s = scores(room);
  const best = Math.max(...indexes.map((i) => s[i]));
  const top = indexes.filter((i) => s[i] === best);
  return top[Math.floor(Math.random() * top.length)];
}

function finish(room, reason) {
  const s = scores(room);
  const inGame = room.players.map((_, i) => i).filter((i) => !room.players[i].out);
  const best = Math.max(...inGame.map((i) => s[i]));
  const top = inGame.filter((i) => s[i] === best);
  room.phase = 'over';
  room.reason = reason;
  room.winner = top.length === 1 ? top[0] : null; // egalitate în frunte: niciun câștigător
  room.overAt = Date.now();

  // Meciul intră în istoricul jucătorilor cu cont. Locul: după scor, cu cei ieșiți la coadă.
  const order = room.players.map((_, i) => i).sort((a, b) => Number(room.players[a].out) - Number(room.players[b].out) || s[b] - s[a]);
  // Un meci fără niciun jucător cu cont nu are al cui istoric să fie: nu se salvează.
  if (!room.players.some((p) => p.userId !== null)) return;
  onMatchOver?.({
    category: room.settings.categoryName,
    size: room.settings.size,
    seats: room.players.length,
    durationMs: room.settings.durationMs,
    hasBot: room.players.some((p) => p.bot),
    players: room.players.map((p, i) => ({
      userId: p.userId,
      name: p.name,
      score: s[i],
      raids: room.claims.filter((c) => c.who === i && c.board !== i).length,
      place: order.indexOf(i) + 1,
      won: room.winner === i,
      bot: p.bot,
    })),
  });
}

const openWords = (room, board) => room.puzzles[board].words.map((_, i) => i).filter((w) => !room.claims.some((c) => c.board === board && c.word === w));

/** Un jucător ia un cuvânt de pe o grilă. Întoarce un cod dacă a fost refuzat. */
function doClaim(room, index, board, word) {
  if (room.phase !== 'playing' || !int(board, 0, room.players.length - 1) || !int(word, 0, room.puzzles[board].words.length - 1)) return 'invalid';
  if (room.claims.some((c) => c.board === board && c.word === word)) return 'taken';
  if (board !== index && Date.now() < room.shieldUntil[board]) return 'shielded';
  room.claims.push({ board, word, who: index });
  const me = room.players[index];
  me.energy = Math.min(RULES.maxEnergy, me.energy + 1);
  if (room.claims.length >= room.puzzles.reduce((n, p) => n + p.words.length, 0)) finish(room, 'all');
  return null;
}

function doAttack(room, index, kind, wanted) {
  const cost = RULES.cost[kind];
  const me = room.players[index];
  if (room.phase !== 'playing' || !room.settings.attacks || cost === undefined || me.energy < cost) return false;
  const now = Date.now();
  const rivals = room.players.map((_, i) => i).filter((i) => i !== index && !room.players[i].out);
  if (rivals.length === 0) return false;
  // Ținta: cea cerută de client, dacă e un adversar încă în joc; altfel liderul.
  const target = rivals.includes(wanted) ? wanted : leaderOf(room, rivals);
  const other = room.players[target];

  if (kind === 'steal') {
    // Furi un cuvânt pe care ținta l-a rezolvat pe grila ei: devine atacul tău.
    const theirs = room.claims.filter((c) => c.who === target && c.board === target);
    if (theirs.length === 0) return false;
    theirs[Math.floor(Math.random() * theirs.length)].who = index;
  } else if (kind === 'shield') {
    room.shieldUntil[index] = now + RULES.shieldMs;
  } else {
    const ms = kind === 'freeze' ? RULES.freezeMs : RULES.fogMs;
    if (other.bot) {
      if (kind === 'freeze') other.frozenUntil = now + ms;
      else other.nextMoveAt += ms;
    } else {
      send(other.ws, { t: 'hit', kind, ms, by: me.name });
    }
  }
  me.energy -= cost;
  send(me.ws, { t: 'did', kind, to: kind === 'shield' ? me.name : other.name });
  return true;
}

/** Botul: rezolvă pe grila lui, din când în când atacă grila jucătorului și folosește puteri. */
function botTurn(room, index, now) {
  const bot = room.players[index];
  if (now < bot.frozenUntil) return;

  if (now >= bot.nextMoveAt) {
    bot.nextMoveAt = now + RULES.bot.moveMinMs + Math.random() * RULES.bot.moveJitterMs;
    // Atacă o grilă străină fără scut, aleasă la întâmplare; altfel lucrează pe a lui.
    const targets = room.players.map((_, i) => i).filter((i) => i !== index && now >= room.shieldUntil[i] && openWords(room, i).length > 0);
    const own = openWords(room, index);
    const raid = targets.length > 0 && (own.length === 0 || Math.random() < RULES.bot.raidChance);
    const board = raid ? targets[Math.floor(Math.random() * targets.length)] : index;
    const list = openWords(room, board);
    if (list.length) doClaim(room, index, board, list[Math.floor(Math.random() * list.length)]);
  }

  if (room.phase === 'playing' && now >= bot.nextPowerAt) {
    bot.nextPowerAt = now + RULES.bot.powerMinMs + Math.random() * RULES.bot.powerJitterMs;
    const affordable = ['freeze', 'fog', 'shield'].filter((k) => RULES.cost[k] <= bot.energy);
    if (affordable.length) doAttack(room, index, affordable[Math.floor(Math.random() * affordable.length)]);
  }
}

/** Rulează o dată pe secundă: pornește meciuri, dă energie, mută botul, închide ce a expirat. */
function tick() {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.phase === 'lobby') {
      if (now - room.createdAt > RULES.lobbyTtlMs) dropRoom(room);
      continue;
    }
    if (room.phase === 'over') {
      if (now - room.overAt > RULES.overTtlMs) dropRoom(room);
      continue;
    }
    if (room.phase === 'countdown' && now >= room.startAt) {
      room.phase = 'playing';
      room.endAt = now + room.settings.durationMs;
      for (const p of room.players) {
        p.energyAt = now;
        p.nextMoveAt = now + RULES.bot.moveMinMs;
        p.nextPowerAt = now + RULES.bot.powerMinMs;
      }
    }
    if (room.phase === 'playing') {
      room.players.forEach((p, i) => {
        if (now - p.energyAt >= RULES.energyEveryMs) {
          p.energyAt = now;
          p.energy = Math.min(RULES.maxEnergy, p.energy + 1);
        }
        if (p.bot && room.phase === 'playing') botTurn(room, i, now);
      });
    }
    if (room.phase === 'playing') {
      // Cine lipsește prea mult iese din meci. Meciul continuă cât timp rămân cel puțin doi.
      for (const p of room.players) {
        if (!p.bot && !p.out && p.ws === null && now - p.leftAt > RULES.graceMs) p.out = true;
      }
      const inGame = room.players.filter((p) => !p.out).length;
      if (inGame < 2) finish(room, 'left');
      else if (now >= room.endAt) finish(room, 'time');
    }
    broadcast(room);
  }
}

/** Un jucător cu cont joacă sub numele contului; ceilalți, sub numele scris de ei. */
function newPlayer(name, ws, bot = false) {
  const user = ws?.user ?? null;
  return { name: user ? user.displayName : name, userId: user?.id ?? null, token: newId(12), ws, bot, out: false, again: false, energy: RULES.startEnergy, energyAt: 0, leftAt: 0, frozenUntil: 0, nextMoveAt: 0, nextPowerAt: 0 };
}

/**
 * Leagă duelurile live de un server HTTP existent, pe calea /ws.
 * @param makePuzzles  (size, count, categoryId) => câte o grilă pentru fiecare jucător, fără cuvinte comune
 * @param findCategory (id) => categoria care se poate juca, sau null
 * @param hooks        userOf(req) => contul din spatele conexiunii; onMatch(meci) => salvează un meci terminat;
 *                     friendId(idulMeu, numeDeCont) => id-ul contului, dacă sunteți prieteni
 */
export function attachLive(httpServer, makePuzzles, findCategory, hooks = {}) {
  onMatchOver = (match) => {
    Promise.resolve(hooks.onMatch?.(match)).catch((err) => console.error('meciul nu a putut fi salvat', err));
  };

  /** După ce lista de jucători se schimbă, fiecare află din nou ce loc are. */
  const reseat = (room) => {
    room.players.forEach((p, index) => {
      if (!p.ws) return;
      p.ws.seat = { room: room.id, index };
      send(p.ws, { t: 'joined', room: room.id, token: p.token, you: index });
    });
  };

  /** Revanșă: aceiași jucători rămași, grile noi, scor de la zero. */
  const restart = (room, stay) => {
    room.players = stay;
    room.settings.players = stay.length;
    room.puzzles = makePuzzles(room.settings.size, stay.length, room.settings.category);
    room.claims = [];
    room.shieldUntil = Array(stay.length).fill(0);
    for (const p of stay) Object.assign(p, { again: false, energy: RULES.startEnergy, frozenUntil: 0, leftAt: 0 });
    room.phase = 'countdown';
    room.startAt = Date.now() + RULES.countdownMs;
    room.winner = null;
    room.reason = null;
    room.round++;
    reseat(room);
    broadcast(room, true);
  };

  const handlers = {
    create(ws, m) {
      const s = m.settings && typeof m.settings === 'object' ? m.settings : {};
      const category = findCategory(s.category);
      const settings = {
        // Categoria aleasă de gazdă; null înseamnă toată biblioteca.
        category: category?.id ?? null,
        categoryName: category?.name ?? null,
        players: s.players === 3 ? 3 : 2,
        size: SIZES.includes(s.size) ? s.size : 8,
        durationMs: DURATIONS.includes(s.durationMs) ? s.durationMs : 180_000,
        attacks: s.attacks !== false,
      };
      const room = {
        id: newId(5),
        code: newCode(),
        settings,
        puzzles: makePuzzles(settings.size, settings.players, settings.category),
        phase: 'lobby',
        players: [newPlayer(cleanName(m.name), ws)],
        claims: [],
        shieldUntil: Array(settings.players).fill(0),
        chat: [],
        round: 0,
        createdAt: Date.now(),
        startAt: 0,
        endAt: 0,
        overAt: 0,
        winner: null,
        reason: null,
      };
      if (m.bot === true) {
        // Locurile libere se umplu cu boți și meciul pornește imediat.
        while (room.players.length < settings.players) room.players.push(newPlayer(RULES.bot.names[room.players.length - 1], null, true));
        room.phase = 'countdown';
        room.startAt = Date.now() + RULES.countdownMs;
      }
      rooms.set(room.id, room);
      codes.set(room.code, room.id);
      ws.seat = { room: room.id, index: 0 };
      send(ws, { t: 'joined', room: room.id, token: room.players[0].token, you: 0 });
      broadcast(room, true);
    },

    peek(ws, m) {
      const room = findRoom(m.room);
      if (!room) return send(ws, { t: 'error', code: 'not_found' });
      send(ws, { t: 'peek', host: room.players[0].name, names: room.players.map((p) => p.name), settings: room.settings, open: room.phase === 'lobby' && room.players.length < room.settings.players });
    },

    join(ws, m) {
      const room = findRoom(m.room);
      if (!room) return send(ws, { t: 'error', code: 'not_found' });
      if (room.phase !== 'lobby' || room.players.length >= room.settings.players) return send(ws, { t: 'error', code: 'full' });
      // Același cont nu poate ocupa două locuri: altfel și-ar putea fabrica victorii singur.
      if (ws.user && room.players.some((p) => p.userId === ws.user.id)) return send(ws, { t: 'error', code: 'same_account' });
      const player = newPlayer(cleanName(m.name), ws);
      const index = room.players.push(player) - 1;
      // Meciul pornește când s-au ocupat toate locurile.
      if (room.players.length === room.settings.players) {
        room.phase = 'countdown';
        room.startAt = Date.now() + RULES.countdownMs;
        clearInvites(room);
      }
      // Cine a intrat nu mai are invitația în așteptare.
      if (ws.user) invites.get(ws.user.id)?.delete(room.id);
      ws.seat = { room: room.id, index };
      send(ws, { t: 'joined', room: room.id, token: player.token, you: index });
      broadcast(room, true);
    },

    rejoin(ws, m) {
      const room = rooms.get(m.room);
      // Cine a ieșit din meci (de bunăvoie sau după prea multă absență) nu mai poate reveni.
      const index = room ? room.players.findIndex((p) => !p.bot && !p.out && p.token === m.token) : -1;
      if (index === -1) return send(ws, { t: 'error', code: 'not_found' });
      const player = room.players[index];
      if (player.ws && player.ws !== ws) player.ws.close();
      player.ws = ws;
      ws.seat = { room: room.id, index };
      send(ws, { t: 'joined', room: room.id, token: player.token, you: index });
      broadcast(room, true);
    },

    /** Clientul anunță că a completat corect un cuvânt. Primul sosit îl ia. */
    claim(ws, m, room, index) {
      const refused = doClaim(room, index, m.board, m.word);
      if (refused === 'shielded') send(ws, { t: 'note', code: 'shielded' });
      if (!refused) broadcast(room);
    },

    attack(ws, m, room, index) {
      if (doAttack(room, index, m.kind, m.target)) broadcast(room);
    },

    /** Jucătorul iese de bunăvoie: fără perioadă de grație, nu mai poate reveni. */
    leave(ws, m, room, index) {
      const player = room.players[index];
      ws.seat = null;
      player.ws = null;

      if (room.phase === 'lobby') {
        if (index === 0) {
          // Gazda a renunțat: camera se închide pentru toți cei care așteptau.
          for (const p of room.players) {
            if (p.ws) p.ws.seat = null;
            send(p.ws, { t: 'error', code: 'closed' });
          }
          dropRoom(room);
        } else {
          room.players.splice(index, 1);
          reseat(room);
          broadcast(room, true);
        }
        return;
      }

      player.out = true;
      if (room.phase !== 'over' && room.players.filter((p) => !p.out).length < 2) finish(room, 'left');
      broadcast(room);
    },

    /** Mesaj în chatul camerei: merge în sală, în meci și după final. */
    chat(ws, m, room, index) {
      const player = room.players[index];
      const text = typeof m.text === 'string' ? m.text.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, RULES.chat.maxLength) : '';
      if (!text || player.out) return;
      // Limită de ritm, ca nimeni să nu poată inunda ecranul celorlalți.
      const now = Date.now();
      player.chatTimes = (player.chatTimes ?? []).filter((t) => now - t < 60_000);
      if (player.chatTimes.length >= RULES.chat.perMinute || now - (player.chatTimes.at(-1) ?? 0) < RULES.chat.minGapMs) return send(ws, { t: 'note', code: 'slow_down' });
      player.chatTimes.push(now);
      const msg = { t: 'chat', from: index, name: player.name, text, at: now };
      room.chat.push(msg);
      if (room.chat.length > RULES.chat.kept) room.chat.shift();
      for (const p of room.players) send(p.ws, msg);
    },

    /** Jucătorul are jocul deschis: de acum primește invitații pe loc și apare „online” la prieteni. */
    presence(ws) {
      if (!ws.user || ws.presence) return;
      ws.presence = true;
      if (!online.has(ws.user.id)) online.set(ws.user.id, new Set());
      online.get(ws.user.id).add(ws);
      for (const invite of invites.get(ws.user.id)?.values() ?? []) send(ws, invite);
    },

    /** Invitație directă: gazda cheamă un prieten în camera ei, cât timp încă se așteaptă jucători. */
    async invite(ws, m, room, index) {
      if (!ws.user || room.phase !== 'lobby' || typeof m.username !== 'string') return;
      const friendId = await hooks.friendId?.(ws.user.id, m.username.trim().toLowerCase());
      if (!friendId) return send(ws, { t: 'note', code: 'not_friend' });
      if (room.players.some((p) => p.userId === friendId)) return;
      const invite = { t: 'invite', room: room.id, code: room.code, from: room.players[index].name, fromUsername: ws.user.username, settings: room.settings };
      if (!invites.has(friendId)) invites.set(friendId, new Map());
      invites.get(friendId).set(room.id, invite);
      notify(friendId, invite);
      send(ws, { t: 'invited', username: m.username, online: isOnline(friendId) });
    },

    /** Invitatul refuză: invitația dispare, iar gazda află. */
    decline(ws, m) {
      if (!ws.user || !invites.get(ws.user.id)?.delete(m.room)) return;
      const room = rooms.get(m.room);
      if (room) for (const p of room.players) send(p.ws, { t: 'note', code: 'declined', name: ws.user.displayName });
    },

    /** Vrea revanșă. Meciul nou pornește când toți cei rămași conectați au cerut-o. */
    rematch(ws, m, room, index) {
      if (room.phase !== 'over') return;
      room.players[index].again = true;
      const stay = room.players.filter((p) => !p.out && (p.bot || p.ws));
      if (stay.length >= 2 && stay.every((p) => p.bot || p.again)) restart(room, stay);
      else broadcast(room);
    },
  };

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  httpServer.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (pathname !== '/ws') return; // alte upgrade-uri (de exemplu HMR-ul Vite) nu sunt ale noastre
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws, req) => {
    ws.seat = null;
    ws.user = null;
    // Aflăm contul o singură dată, la conectare; mesajele așteaptă până se știe.
    const ready = Promise.resolve(hooks.userOf?.(req))
      .then((user) => {
        ws.user = user ?? null;
      })
      .catch(() => undefined);
    ws.on('message', async (raw) => {
      await ready;
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!m || typeof m !== 'object' || typeof m.t !== 'string' || !Object.hasOwn(handlers, m.t)) return;
      try {
        if (['claim', 'attack', 'leave', 'rematch', 'invite', 'chat'].includes(m.t)) {
          const room = ws.seat && rooms.get(ws.seat.room);
          if (room) await handlers[m.t](ws, m, room, ws.seat.index);
        } else {
          await handlers[m.t](ws, m);
        }
      } catch (err) {
        console.error(err);
      }
    });

    ws.on('close', () => {
      if (ws.presence && ws.user) {
        const mine = online.get(ws.user.id);
        mine?.delete(ws);
        if (mine?.size === 0) online.delete(ws.user.id);
      }
      const room = ws.seat && rooms.get(ws.seat.room);
      if (!room) return;
      const player = room.players[ws.seat.index];
      if (player.ws !== ws) return; // a revenit deja pe altă conexiune
      player.ws = null;
      player.leftAt = Date.now();
      broadcast(room);
    });
  });

  const timer = setInterval(tick, 1000);
  timer.unref();
  return wss;
}
