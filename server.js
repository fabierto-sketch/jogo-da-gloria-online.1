'use strict';
/* Jogo da Glória 2.0 — servidor (Express + Socket.IO).
   Variáveis de ambiente:
     ADMIN_PASSWORD   palavra-passe para criar salas (obrigatória)
     DATABASE_URL     PostgreSQL (ex.: Neon) para guardar as salas; sem ela usa um ficheiro local (DATA_FILE)
     TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL   servidor TURN opcional para a câmara em redes difíceis */
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { Store } = require('./lib/store');
const { RoomManager } = require('./game/rooms');
const { GameError } = require('./game/rules');
const Q = require('./game/questions');
const T = require('./game/tracks');

const PORT = process.env.PORT || 10000;
const store = new Store({ databaseUrl: process.env.DATABASE_URL || '', file: process.env.DATA_FILE || '' });
const rooms = new RoomManager({ store, adminPassword: process.env.ADMIN_PASSWORD || '' });

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 64 * 1024, pingInterval: 20000, pingTimeout: 25000 });

app.disable && app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self)');
  next();
});
app.get('/js/tracks.js', (req, res) => { res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); res.sendFile(path.join(__dirname, 'game', 'tracks.js')); });
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (req, res) => res.json({ ok: true, game: 'Jogo da Gloria Online 2.0', storage: store.kind, rooms: rooms.rooms.size, questions: Q.TOTAL }));
app.get('/api/config', (req, res) => res.json({
  categories: Q.CATS.map((c) => ({ id: c.id, name: c.name, icon: c.icon, desc: c.desc, count: c.questions.length })),
  questions: Q.TOTAL,
  tracks: Object.values(T.TRACKS).map((t) => ({ id: t.id, mode: t.mode, len: t.len, name: t.name })),
  adminReady: !!process.env.ADMIN_PASSWORD
}));
app.get('/api/ice', (req, res) => {
  const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URLS) {
    ice.push({ urls: process.env.TURN_URLS.split(',').map((s) => s.trim()).filter(Boolean), username: process.env.TURN_USERNAME || '', credential: process.env.TURN_CREDENTIAL || '' });
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ iceServers: ice });
});

// ------------------------------------------------------------------ limites contra abuso
const failedLogins = new Map(); // ip -> { n, until }
const LOGIN_MAX = 5, LOGIN_LOCK = 10 * 60 * 1000;
function loginLocked(ip) {
  const f = failedLogins.get(ip);
  if (f && f.until > Date.now()) return Math.ceil((f.until - Date.now()) / 60000);
  return 0;
}
function loginFailed(ip) {
  const f = failedLogins.get(ip) || { n: 0, until: 0 };
  f.n++;
  if (f.n >= LOGIN_MAX) { f.until = Date.now() + LOGIN_LOCK; f.n = 0; }
  failedLogins.set(ip, f);
}
function bucket(socket, key, max, perMs) {
  const b = socket.data.buckets = socket.data.buckets || {};
  const now = Date.now();
  const x = b[key] = b[key] || { tokens: max, at: now };
  x.tokens = Math.min(max, x.tokens + ((now - x.at) / perMs) * max);
  x.at = now;
  if (x.tokens < 1) return false;
  x.tokens -= 1;
  return true;
}
const clientIp = (socket) => String((socket.handshake.headers['x-forwarded-for'] || '').split(',')[0] || socket.handshake.address || '').trim();

// ------------------------------------------------------------------ difusão
function broadcast(room, extra) {
  for (const s of io.sockets.sockets.values()) {
    if (s.data.code === room.code && s.data.seat != null) s.emit('state', Object.assign(rooms.view(room, s.data.seat), extra || {}));
  }
}

function bind(socket, room, seat) {
  if (socket.data.code && (socket.data.code !== room.code || socket.data.seat !== seat)) {
    rooms.detach(socket.data.code, socket.data.seat, socket.id);
    socket.leave(socket.data.code);
  }
  socket.data.code = room.code;
  socket.data.seat = seat;
  socket.join(room.code);
  rooms.attach(room.code, seat, socket.id);
}

function handler(socket, fn) {
  return (payload, cb) => {
    if (typeof cb !== 'function') cb = () => {};
    if (!bucket(socket, 'any', 20, 2000)) return cb({ ok: false, error: 'Calma! Demasiados pedidos seguidos.' });
    try {
      const r = fn(payload && typeof payload === 'object' ? payload : {});
      cb(Object.assign({ ok: true }, r || {}));
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      cb({ ok: false, error: e instanceof GameError ? e.message : 'Ocorreu um erro inesperado.' });
    }
  };
}

function current(socket) {
  const room = rooms.get(socket.data.code);
  if (!room || socket.data.seat == null) throw new GameError('Não estás em nenhuma sala.');
  return room;
}

io.on('connection', (socket) => {
  socket.on('room:create', handler(socket, ({ name, password }) => {
    const ip = clientIp(socket);
    const lock = loginLocked(ip);
    if (lock) throw new GameError(`Demasiadas tentativas erradas. Tenta de novo daqui a ${lock} min.`);
    let r;
    try { r = rooms.create(name, password); } catch (e) { if (/incorreta/.test(e.message)) loginFailed(ip); throw e; }
    failedLogins.delete(ip);
    bind(socket, r.room, r.seat);
    broadcast(r.room);
    return { code: r.room.code, token: r.token, seat: r.seat };
  }));

  socket.on('room:join', handler(socket, ({ code, name, token }) => {
    if (!bucket(socket, 'join', 6, 60000)) throw new GameError('Demasiadas tentativas de entrada. Espera um minuto.');
    const r = rooms.join(code, name, token);
    const wasOnline = rooms.isOnline(r.room.code, r.seat);
    bind(socket, r.room, r.seat);
    if (r.back && !wasOnline) rooms.system(r.room, `${r.room.players[r.seat].name} voltou à sala.`);
    broadcast(r.room);
    socket.to(r.room.code).emit('peer:join', { seat: r.seat });
    return { code: r.room.code, token: r.token, seat: r.seat };
  }));

  socket.on('room:leave', handler(socket, () => {
    const room = rooms.get(socket.data.code);
    if (room) {
      rooms.detach(room.code, socket.data.seat, socket.id);
      socket.leave(room.code);
      socket.data.code = null; socket.data.seat = null;
      broadcast(room);
    }
  }));

  socket.on('room:sync', handler(socket, () => { const room = current(socket); return { state: rooms.view(room, socket.data.seat) }; }));
  socket.on('room:settings', handler(socket, (b) => { const room = current(socket); rooms.settings(room, socket.data.seat, b); broadcast(room); }));
  socket.on('game:start', handler(socket, () => { const room = current(socket); rooms.start(room, socket.data.seat); broadcast(room); }));
  socket.on('game:reset', handler(socket, () => { const room = current(socket); rooms.reset(room, socket.data.seat); broadcast(room); }));
  socket.on('game:rematch', handler(socket, () => { const room = current(socket); rooms.rematch(room, socket.data.seat); broadcast(room); }));
  socket.on('game:act', handler(socket, (a) => {
    if (!bucket(socket, 'act', 6, 2000)) throw new GameError('Devagar! Espera um instante.');
    const room = current(socket);
    rooms.act(room, socket.data.seat, a);
    broadcast(room);
  }));
  socket.on('chat', handler(socket, ({ text }) => {
    if (!bucket(socket, 'chat', 5, 5000)) throw new GameError('Estás a escrever depressa demais. Espera um bocadinho.');
    const room = current(socket);
    rooms.chat(room, socket.data.seat, text);
    broadcast(room);
  }));
  socket.on('react', handler(socket, ({ emoji }) => {
    if (!bucket(socket, 'react', 6, 4000)) return;
    const room = current(socket);
    const e = ['❤️', '😂', '😘', '👏', '😮', '🔥', '🥰', '🎉'].includes(emoji) ? emoji : '❤️';
    io.to(room.code).emit('react', { seat: socket.data.seat, emoji: e });
  }));

  // sinalização WebRTC: só entre os dois jogadores da mesma sala
  socket.on('rtc', (msg) => {
    if (!socket.data.code || socket.data.seat == null) return;
    if (!bucket(socket, 'rtc', 60, 5000)) return;
    if (!msg || typeof msg !== 'object' || !['description', 'candidate', 'hello', 'bye'].includes(msg.kind)) return;
    if (JSON.stringify(msg).length > 20000) return;
    socket.to(socket.data.code).emit('rtc', Object.assign({}, msg, { from: socket.data.seat }));
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.code);
    if (!room) return;
    rooms.detach(room.code, socket.data.seat, socket.id);
    if (!rooms.isOnline(room.code, socket.data.seat)) socket.to(room.code).emit('rtc', { kind: 'bye', from: socket.data.seat });
    broadcast(room);
  });
});

async function main() {
  await store.init();
  const n = rooms.load();
  server.listen(PORT, () => console.log(`Jogo da Glória 2.0 a correr na porta ${PORT} · ${store.kind} · ${n} sala(s) · ${Q.TOTAL} perguntas`));
}
async function shutdown() { try { await store.close(); } finally { process.exit(0); } }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
main().catch((e) => { console.error('Falha ao arrancar:', e); process.exit(1); });

module.exports = { app, server, rooms };
