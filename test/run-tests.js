'use strict';
/* Testes do Jogo da Glória 2.0:  npm test
   Cobrem o banco de perguntas, percursos, casas especiais, regras, salas, segurança e persistência. */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const T = require('../game/tracks');
const Q = require('../game/questions');
const R = require('../game/rules');
const { RoomManager } = require('../game/rooms');
const { Store } = require('../lib/store');

let passed = 0, failed = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); passed++; results.push(`  ✔ ${name}`); }
  catch (e) { failed++; results.push(`  ✘ ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n      ') : e}`); }
}
function seq(...vals) { let i = 0; return () => vals[i++ % vals.length]; }  // gerador "aleatório" previsível
const tmp = (n) => path.join(os.tmpdir(), `gloria-test-${process.pid}-${n}.json`);

function memRooms(rnd) {
  const store = new Store({ file: tmp('mem' + Math.random()) });
  const rm = new RoomManager({ store, adminPassword: 'segredo', rnd: rnd || Math.random });
  return rm;
}
function readyRoom(rm, settings) {
  const a = rm.create('Alberto', 'segredo');
  const b = rm.join(a.room.code, 'Bernardete');
  if (settings) rm.settings(a.room, 0, settings);
  return { room: a.room, ta: a.token, tb: b.token };
}

(async () => {
  // ---------------------------------------------------------------- banco de perguntas
  await test('7. existem exatamente 1500 perguntas', () => assert.strictEqual(Q.TOTAL, 1500));
  await test('8. 15 categorias com exatamente 100 perguntas cada', () => {
    assert.strictEqual(Q.CATS.length, 15);
    for (const c of Q.CATS) assert.strictEqual(c.questions.length, 100, c.id);
  });
  await test('perguntas com identificadores únicos e textos sem repetição', () => {
    const ids = new Set(), texts = new Set();
    for (const c of Q.CATS) for (const q of c.questions) {
      assert(!ids.has(q.id), 'id repetido ' + q.id); ids.add(q.id);
      const t = q.text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();
      assert(!texts.has(t), 'texto repetido: ' + q.text); texts.add(t);
      assert(/[?!.]$/.test(q.text), 'sem pontuação final: ' + q.text);
    }
  });
  await test('desafios suficientes para todas as casas', () => {
    for (const k of ['carinho', 'diversao', 'cumplicidade', 'surpresa']) assert(Q.CHALLENGES[k].length >= 8, k);
  });

  // ---------------------------------------------------------------- percursos
  await test('6. percursos de 50, 70 e 90 casas, contínuos e em espiral', () => {
    for (const [id, len] of [['c50', 50], ['a70', 70], ['a90', 90]]) {
      const L = T.layout(id);
      assert.strictEqual(L.cells.length, len, id);
      const seen = new Set();
      for (let i = 0; i < L.cells.length; i++) {
        const c = L.cells[i];
        assert(!seen.has(c.col + ',' + c.row), 'casa sobreposta'); seen.add(c.col + ',' + c.row);
        if (i) { const p = L.cells[i - 1]; assert.strictEqual(Math.abs(p.col - c.col) + Math.abs(p.row - c.row), 1, `${id}: salto entre ${i} e ${i + 1}`); }
      }
      assert(L.inner.cols >= 6 && L.inner.rows >= 5, 'espaço para a fotografia');
      assert.strictEqual(T.tileType(id, 1), 'inicio'); assert.strictEqual(T.tileType(id, len), 'meta');
    }
  });
  await test('clássico mantém as casas especiais do jogo original', () => {
    const orig = { 5: 'beijo', 7: 'memoria', 10: 'diversao', 13: 'amor', 16: 'surpresa', 20: 'diversao', 23: 'memoria', 26: 'amor', 30: 'sorte', 33: 'amor', 37: 'diversao', 40: 'surpresa', 45: 'memoria' };
    for (const [n, t] of Object.entries(orig)) assert.strictEqual(T.tileType('c50', +n), t, 'casa ' + n);
  });
  await test('todas as 13 casas especiais pedidas existem; a aventura tem atalhos', () => {
    const want = ['amor', 'beijo', 'memoria', 'diversao', 'surpresa', 'tesouro', 'sorte', 'recuo', 'troca', 'escolha', 'duelo', 'imaginacao', 'cumplicidade'];
    for (const id of ['c50', 'a70', 'a90']) {
      const have = new Set(); for (let n = 1; n <= T.TRACKS[id].len; n++) have.add(T.tileType(id, n));
      for (const w of want) assert(have.has(w), `${id} sem ${w}`);
    }
    for (const id of ['a70', 'a90']) for (const [f, t] of Object.entries(T.TRACKS[id].shortcuts)) {
      assert.strictEqual(T.tileType(id, +f), 'atalho'); assert(+t > +f); assert.strictEqual(T.tileType(id, +t), 'normal');
    }
    assert.strictEqual(Object.keys(T.TRACKS.c50.shortcuts).length, 0);
  });

  // ---------------------------------------------------------------- salas
  await test('1. só o anfitrião cria salas (palavra-passe) e recebe código', () => {
    const rm = memRooms();
    assert.throws(() => rm.create('X', 'errada'), /incorreta/);
    const r = rm.create('Alberto', 'segredo');
    assert(/^[A-Z2-9]{6}$/.test(r.room.code)); assert.strictEqual(r.seat, 0); assert(r.token.length >= 40);
    const noPass = new RoomManager({ store: new Store({ file: tmp('np') }), adminPassword: '' });
    assert.throws(() => noPass.create('X', ''), /ADMIN_PASSWORD/);
  });
  await test('2/3. o segundo jogador entra; um terceiro é bloqueado; o token recupera o lugar', () => {
    const rm = memRooms();
    const { room, ta, tb } = readyRoom(rm);
    assert.strictEqual(room.players.length, 2);
    assert.throws(() => rm.join(room.code, 'Intruso'), /dois jogadores/);
    assert.throws(() => rm.join(room.code, 'Intruso', 'token-falso'), /dois jogadores/);
    assert.strictEqual(rm.join(room.code, '', tb).seat, 1);
    assert.strictEqual(rm.join(room.code, '', ta).seat, 0);
    assert.throws(() => rm.join('ZZZZZZ', 'X'), /não existe/);
  });
  await test('4. só o anfitrião configura; bloqueado durante a partida; convidado não aprova', () => {
    const rm = memRooms();
    const { room } = readyRoom(rm);
    assert.throws(() => rm.settings(room, 1, { mode: 'aventura' }), /anfitrião/);
    rm.settings(room, 0, { mode: 'aventura', track: 'a90', cats: ['amor', 'nos', 'inventada'], surprise: false, first: 'convidado' });
    assert.deepStrictEqual(room.settings, { mode: 'aventura', track: 'a90', cats: ['amor', 'nos'], surprise: false, first: 'convidado' });
    assert.throws(() => rm.start(room, 1), /anfitrião/);
    rm.settings(room, 0, { cats: [] });
    assert.throws(() => rm.start(room, 0), /categoria/);
    rm.settings(room, 0, { cats: ['amor'] });
    rm.start(room, 0);
    assert.strictEqual(room.match.turn, 1, 'começa o convidado');
    assert.throws(() => rm.settings(room, 0, { track: 'c50' }), /bloqueada/);
  });
  await test('5. modos Clássico e Aventura', () => {
    const rm = memRooms();
    const { room } = readyRoom(rm);
    rm.settings(room, 0, { mode: 'aventura' }); assert.strictEqual(room.settings.track, 'a70');
    rm.settings(room, 0, { track: 'a90' }); assert.strictEqual(room.settings.mode, 'aventura');
    rm.settings(room, 0, { mode: 'classico' }); assert.strictEqual(room.settings.track, 'c50');
    rm.start(room, 0); assert.strictEqual(room.match.len, 50); assert.strictEqual(room.match.mode, 'classico');
  });

  // ---------------------------------------------------------------- regras
  await test('12. só joga quem tem a vez; o servidor decide o dado e a posição', () => {
    const rm = memRooms(seq(0.1, 0.99));
    const { room } = readyRoom(rm, { first: 'anfitriao' });
    rm.start(room, 0);
    assert.throws(() => rm.act(room, 1, { type: 'roll' }), /vez/);
    assert.throws(() => rm.act(room, 0, { type: 'mover', to: 49 }), /desconhecida/);
    const ev = rm.act(room, 0, { type: 'roll', value: 6, to: 50 });
    assert(ev.value >= 1 && ev.value <= 6);
    assert.strictEqual(room.match.pos[0], ev.to);
    assert.deepStrictEqual(ev.path, Array.from({ length: ev.to - 1 }, (_, i) => i + 2));
  });
  function landOn(type, track, rnd) {
    const rm = memRooms(rnd || seq(0.3));
    const { room } = readyRoom(rm, { first: 'anfitriao', track: track || 'c50', surprise: true });
    rm.start(room, 0);
    const len = room.match.len;
    let n = 2; while (T.tileType(room.match.track, n) !== type) n++;
    room.match.pos[0] = n - 1;           // prepara o tabuleiro para cair exatamente na casa
    return { rm, room, n, len };
  }
  const force = (room, rm, v) => { rm.rnd = seq((v - 1) / 6 + 0.01, 0.3, 0.3, 0.3, 0.3); };
  await test('casa da pergunta abre carta; feito passa a vez; outra pergunta troca o texto', () => {
    const { rm, room } = landOn('pergunta');
    rm.attach(room.code, 0, 'sock-a'); rm.attach(room.code, 1, 'sock-b');   // os dois ligados
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    const p = room.match.pending;
    assert.strictEqual(room.match.phase, 'card'); assert.strictEqual(p.card.type, 'question');
    assert.throws(() => rm.act(room, 1, { type: 'card', action: 'done' }), /outro jogador/);
    const t1 = p.card.qid;
    rm.act(room, 0, { type: 'card', action: 'other' });
    assert.notStrictEqual(room.match.pending.card.qid, t1);
    rm.act(room, 0, { type: 'card', action: 'done' });
    assert.strictEqual(room.match.phase, 'roll'); assert.strictEqual(room.match.turn, 1);
    assert.strictEqual(room.match.stats[0].questions, 1);
  });
  await test('sem modo Surpresa, quem cai escolhe a categoria entre as selecionadas', () => {
    const rm = memRooms(seq(0.01));
    const { room } = readyRoom(rm, { first: 'anfitriao', surprise: false, cats: ['viagens', 'comida', 'sonhos'] });
    rm.start(room, 0);
    room.match.pos[0] = 2; // casa 3 = pergunta
    rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.pending.kind, 'choice');
    assert.deepStrictEqual(room.match.pending.options, ['viagens', 'comida', 'sonhos']);
    assert.throws(() => rm.act(room, 0, { type: 'choose', value: 'amor' }), /inválida/);
    rm.act(room, 0, { type: 'choose', value: 'comida' });
    assert.strictEqual(room.match.pending.card.cat, 'comida');
  });
  await test('10. modo Surpresa escolhe sempre uma das categorias do anfitrião', () => {
    const rm = memRooms();
    const room = { qUsed: {} };
    const cats = ['mundo', 'misterios'];
    const seen = new Set();
    for (let i = 0; i < 200; i++) seen.add(Q.surpriseCat(room, cats, Math.random));
    assert.deepStrictEqual([...seen].sort(), ['misterios', 'mundo']);
    void rm;
  });
  await test('casa temática (Amor) usa a categoria Amor quando está selecionada', () => {
    const { rm, room } = landOn('amor');
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.pending.card.cat, 'amor');
  });
  await test('11. sem repetições: 100 perguntas de uma categoria todas diferentes; depois recomeça sem repetir as últimas', () => {
    const room = { qUsed: {} };
    const got = [];
    for (let i = 0; i < 100; i++) got.push(Q.drawQuestion(room, 'nos', Math.random));
    assert.strictEqual(new Set(got.map((q) => q.id)).size, 100);
    assert(!got.some((q) => q.reset));
    const last10 = got.slice(-10).map((q) => q.id);
    const nxt = Q.drawQuestion(room, 'nos', Math.random);
    assert(nxt.reset); assert(!last10.includes(nxt.id));
  });
  await test('duelo: os dois respondem; a vez só passa quando ambos confirmam', () => {
    const { rm, room } = landOn('duelo');
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    assert(room.match.pending.card.duel);
    rm.act(room, 1, { type: 'card', action: 'answered' });
    assert.strictEqual(room.match.phase, 'card');
    rm.act(room, 0, { type: 'card', action: 'answered' });
    assert.strictEqual(room.match.phase, 'roll');
    assert.strictEqual(room.match.stats[0].questions, 1); assert.strictEqual(room.match.stats[1].questions, 1);
  });
  await test('desafios opcionais: passar não penaliza; cumplicidade pode ser confirmada pelos dois', () => {
    let { rm, room, n } = landOn('beijo');
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.pending.card.type, 'challenge');
    rm.act(room, 0, { type: 'card', action: 'skip' });
    assert.strictEqual(room.match.pos[0], n); assert.strictEqual(room.match.stats[0].skipped, 1);
    ({ rm, room } = landOn('cumplicidade'));
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    rm.act(room, 1, { type: 'card', action: 'done' });
    assert.strictEqual(room.match.phase, 'roll');
  });
  await test('casa da escolha: dois desafios à escolha', () => {
    const { rm, room } = landOn('escolha');
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.pending.choice, 'escolha'); assert.strictEqual(room.match.pending.options.length, 2);
    rm.act(room, 0, { type: 'choose', value: 1 });
    assert.strictEqual(room.match.pending.card.kind, 'diversao');
  });
  await test('casa do recuo volta atrás; o escudo protege', () => {
    let { rm, room, n } = landOn('recuo');
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    assert(room.match.pos[0] < n && room.match.pos[0] >= n - 4);
    ({ rm, room, n } = landOn('recuo'));
    room.match.items[0] = ['escudo'];
    force(room, rm, 1);
    const ev = rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.pos[0], n); assert.deepStrictEqual(room.match.items[0], []);
    assert(ev.effects.some((e) => e.kind === 'shield'));
  });
  await test('casa da troca: troca só se o outro estiver à frente', () => {
    let { rm, room, n } = landOn('troca');
    room.match.pos[1] = n + 10;
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.pos[0], n + 10); assert.strictEqual(room.match.pos[1], n);
    ({ rm, room, n } = landOn('troca'));
    room.match.pos[1] = 2;
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.pos[0], n); assert.strictEqual(room.match.pos[1], 2);
  });
  await test('casa da sorte: joga outra vez ou avança 3', () => {
    let { rm, room, n } = landOn('sorte');
    rm.rnd = seq(0.01, 0.2);            // dado 1, depois «joga outra vez»
    rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.turn, 0); assert.strictEqual(room.match.pos[0], n);
    ({ rm, room, n } = landOn('sorte'));
    rm.rnd = seq(0.01, 0.9);
    rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.pos[0], n + 3); assert.strictEqual(room.match.turn, 1);
  });
  await test('casa do tesouro dá um objeto; o trevo lança dois dados', () => {
    const { rm, room } = landOn('tesouro');
    rm.rnd = seq(0.01, 0.5);            // dado 1, objeto «trevo»
    const ev = rm.act(room, 0, { type: 'roll' });
    assert(ev.effects.some((e) => e.kind === 'item' && e.item === 'trevo'));
    assert.deepStrictEqual(room.match.items[0], ['trevo']);
    room.match.turn = 0;
    assert.throws(() => rm.act(room, 1, { type: 'item', item: 'trevo' }), /vez/);
    rm.act(room, 0, { type: 'item', item: 'trevo' });
    rm.rnd = seq(0.01, 0.9, 0.3);
    const e2 = rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(e2.dice.length, 2); assert.strictEqual(e2.value, 6);
  });
  await test('casa surpresa produz um acontecimento', () => {
    const { rm, room } = landOn('surpresa');
    force(room, rm, 1);
    const ev = rm.act(room, 0, { type: 'roll' });
    assert(['avanca', 'joga', 'tesouro', 'mensagem', 'pergunta'].includes(ev.surprise));
  });
  await test('atalho (aventura): atravessar a ponte depois do desafio, ou seguir', () => {
    let { rm, room, n } = landOn('atalho', 'a90');
    const target = T.TRACKS.a90.shortcuts[n];
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(room.match.pending.choice, 'atalho');
    rm.act(room, 0, { type: 'choose', value: 'ponte' });
    const ev = rm.act(room, 0, { type: 'card', action: 'done' });
    assert.strictEqual(room.match.pos[0], target);
    assert(ev.effects.some((e) => e.kind === 'move' && e.reason === 'atalho'));
    ({ rm, room, n } = landOn('atalho', 'a70'));
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    rm.act(room, 0, { type: 'choose', value: 'seguir' });
    assert.strictEqual(room.match.pos[0], n); assert.strictEqual(room.match.phase, 'roll');
  });
  await test('chegada à meta: vitória, histórico e nova partida', () => {
    const rm = memRooms(seq(0.99));
    const { room } = readyRoom(rm, { first: 'anfitriao' });
    rm.start(room, 0);
    room.match.pos[0] = 47;
    const ev = rm.act(room, 0, { type: 'roll' });
    assert.strictEqual(ev.winner, 0); assert.strictEqual(room.phase, 'finished');
    assert.strictEqual(room.history.length, 1); assert.strictEqual(room.history[0].winnerName, 'Alberto');
    assert.throws(() => rm.act(room, 1, { type: 'roll' }), /não está a decorrer/);
    assert.throws(() => rm.rematch(room, 1), /anfitrião/);
    rm.rematch(room, 0);
    assert.strictEqual(room.match.no, 2); assert.deepStrictEqual(room.match.pos, [1, 1]);
  });
  await test('partidas completas simuladas nos 3 percursos terminam sempre', () => {
    for (const track of ['c50', 'a70', 'a90']) for (let g = 0; g < 40; g++) {
      const rm = memRooms(Math.random);
      const { room } = readyRoom(rm, { track, surprise: g % 2 === 0 });
      rm.start(room, 0);
      let guard = 0;
      while (room.phase === 'playing' && guard++ < 3000) {
        const m = room.match;
        if (m.phase === 'roll') { if (m.items[m.turn].includes('trevo') && !m.clover[m.turn]) rm.act(room, m.turn, { type: 'item', item: 'trevo' }); rm.act(room, m.turn, { type: 'roll' }); }
        else if (m.phase === 'choice') { const p = m.pending; rm.act(room, p.lander, { type: 'choose', value: p.choice === 'cat' ? p.options[0] : p.choice === 'escolha' ? 0 : (g % 3 ? 'ponte' : 'seguir') }); }
        else if (m.phase === 'card') {
          const p = m.pending;
          if (p.card.duel) { rm.act(room, 0, { type: 'card', action: 'answered' }); if (room.match && room.match.phase === 'card') rm.act(room, 1, { type: 'card', action: 'answered' }); }
          else rm.act(room, p.lander, { type: 'card', action: g % 5 === 0 ? 'skip' : 'done' });
        }
        for (const p of room.match.pos) assert(p >= 1 && p <= room.match.len);
      }
      assert.strictEqual(room.phase, 'finished', `${track} não terminou`);
    }
  });
  await test('jogador desligado não bloqueia a partida: o outro pode resolver a carta', () => {
    const { rm, room } = landOn('pergunta');
    force(room, rm, 1);
    rm.act(room, 0, { type: 'roll' });
    // ninguém está ligado nesta simulação, logo quem caiu conta como desligado
    rm.act(room, 1, { type: 'card', action: 'done' });
    assert.strictEqual(room.match.phase, 'roll');
  });
  await test('o estado enviado não revela os tokens dos jogadores', () => {
    const rm = memRooms();
    const { room, ta, tb } = readyRoom(rm);
    const s = JSON.stringify(rm.view(room, 1));
    assert(!s.includes(ta) && !s.includes(tb));
  });
  await test('mensagens de chat são limpas e limitadas', () => {
    const rm = memRooms();
    const { room } = readyRoom(rm);
    rm.chat(room, 1, '  olá\u0000  <b>amor</b> ' + 'x'.repeat(500));
    const last = room.chat[room.chat.length - 1];
    assert(last.text.length <= 300 && !last.text.includes('\u0000'));
    assert.throws(() => rm.chat(room, 0, '   '), /vazia/);
  });

  // ---------------------------------------------------------------- persistência
  await test('16/17. reinício do servidor: salas, posições, perguntas usadas e histórico ficam guardados', async () => {
    const file = tmp('persist');
    const s1 = new Store({ file }); await s1.init();
    const rm1 = new RoomManager({ store: s1, adminPassword: 'segredo', rnd: seq(0.4) });
    const { room } = (() => { const a = rm1.create('Alberto', 'segredo'); rm1.join(a.room.code, 'Bernardete'); return { room: a.room }; })();
    rm1.settings(room, 0, { track: 'a70', cats: ['amor', 'futuro'] });
    rm1.start(room, 0);
    room.match.pos = [12, 9]; Q.drawQuestion(room, 'amor', Math.random); rm1.save(room);
    room.history.push({ no: 0, winner: 1 }); rm1.save(room);
    await s1.close();
    const s2 = new Store({ file }); await s2.init();
    const rm2 = new RoomManager({ store: s2, adminPassword: 'segredo' });
    assert.strictEqual(rm2.load(), 1);
    const r2 = rm2.get(room.code);
    assert.deepStrictEqual(r2.match.pos, [12, 9]); assert.strictEqual(r2.settings.track, 'a70');
    assert.strictEqual(r2.qUsed.amor.length, 1); assert.strictEqual(r2.history.length, 1);
    assert.strictEqual(rm2.join(room.code, '', room.players[1].token).seat, 1);
    fs.unlinkSync(file);
  });

  // ---------------------------------------------------------------- servidor real com sockets
  let ioClient = null;
  try { ioClient = require('socket.io-client').io; } catch { /* sem cliente instalado */ }
  if (ioClient) {
    const PORT = 3800 + Math.floor(Math.random() * 150);
    const file = tmp('srv');
    const env = Object.assign({}, process.env, { PORT: String(PORT), DATA_FILE: file, ADMIN_PASSWORD: 'segredo', DATABASE_URL: '' });
    const start = () => new Promise((resolve, reject) => {
      const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => { out += d; if (out.includes('a correr')) resolve(p); });
      p.stderr.on('data', (d) => { out += d; });
      p.on('exit', (c) => reject(new Error('servidor saiu: ' + out)));
      setTimeout(() => reject(new Error('servidor não arrancou: ' + out)), 8000);
    });
    const url = `http://localhost:${PORT}`;
    const connect = () => new Promise((res) => { const s = ioClient(url, { transports: ['websocket'] }); s.once('connect', () => res(s)); });
    const call = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));
    const waitState = (s, pred, ms = 4000) => new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('estado esperado não chegou')), ms);
      const f = (st) => { if (pred(st)) { clearTimeout(t); s.off('state', f); res(st); } };
      s.on('state', f);
    });
    let srv = await start();
    let A, B, C, code, ta, tb;
    try {
      await test('1/2/3 (sockets). criar, entrar, terceiro bloqueado, palavra-passe com limite de tentativas', async () => {
        A = await connect(); B = await connect(); C = await connect();
        const bad = await call(A, 'room:create', { name: 'Alberto', password: 'x' });
        assert(!bad.ok && /incorreta/.test(bad.error));
        const r = await call(A, 'room:create', { name: 'Alberto', password: 'segredo' });
        assert(r.ok); code = r.code; ta = r.token;
        const j = await call(B, 'room:join', { code, name: 'Bernardete' });
        assert(j.ok && j.seat === 1); tb = j.token;
        const c = await call(C, 'room:join', { code, name: 'Terceiro' });
        assert(!c.ok && /dois jogadores/.test(c.error));
        const D = await connect();
        for (let i = 0; i < 5; i++) await call(D, 'room:create', { name: 'X', password: 'nao' });
        const locked = await call(D, 'room:create', { name: 'X', password: 'segredo' });
        assert(!locked.ok && /Demasiadas tentativas/.test(locked.error), 'bloqueio temporário');
        D.close();
      });
      await test('13. sincronização: os dois recebem o mesmo estado; fora da vez é recusado', async () => {
        const cfg = await call(A, 'room:settings', { track: 'a70', first: 'anfitriao', cats: ['amor', 'viagens', 'nos'] });
        assert(cfg.ok);
        const bCfg = await call(B, 'room:settings', { track: 'c50' });
        assert(!bCfg.ok);
        const pB = waitState(B, (s) => s.phase === 'playing');
        assert((await call(A, 'game:start')).ok);
        const sB = await pB;
        assert.strictEqual(sB.match.track, 'a70'); assert.strictEqual(sB.me, 1); assert.strictEqual(sB.host, false);
        const no = await call(B, 'game:act', { type: 'roll' });
        assert(!no.ok && /vez/.test(no.error));
        const pA = waitState(A, (s) => s.match && s.match.seq === 1);
        const pB2 = waitState(B, (s) => s.match && s.match.seq === 1);
        assert((await call(A, 'game:act', { type: 'roll' })).ok);
        const [a1, b1] = await Promise.all([pA, pB2]);
        assert.deepStrictEqual(a1.match.pos, b1.match.pos);
        assert.deepStrictEqual(a1.match.last, b1.match.last);
      });
      await test('18. chat em tempo real chega ao outro jogador', async () => {
        const p = waitState(B, (s) => s.chat.some((m) => m.text === 'Olá amor ❤️'));
        assert((await call(A, 'chat', { text: 'Olá amor ❤️' })).ok);
        await p;
      });
      await test('19. sinalização da câmara/microfone só chega ao outro jogador da sala', async () => {
        const got = new Promise((res) => B.once('rtc', res));
        let leaked = false; C.once('rtc', () => { leaked = true; });
        A.emit('rtc', { kind: 'description', description: { type: 'offer', sdp: 'v=0' } });
        const m = await got;
        assert.strictEqual(m.from, 0); assert.strictEqual(m.description.type, 'offer');
        await new Promise((r) => setTimeout(r, 200));
        assert(!leaked);
        A.emit('rtc', { kind: 'ataque', x: 1 });
      });
      await test('14/15. atualizar a página / desligar e voltar: o token recupera o lugar e o estado', async () => {
        const before = (await waitStateNow(B));
        B.close();
        const A2 = waitState(A, (s) => !s.players[1].online);
        await A2;
        const B2 = await connect();
        const back = await call(B2, 'room:join', { code, token: tb });
        assert(back.ok && back.seat === 1);
        const s = await waitStateNow(B2);
        assert.deepStrictEqual(s.match.pos, before.match.pos);
        B = B2;
      });
      await test('16. reinício do servidor: a sala continua com as posições', async () => {
        const s0 = await waitStateNow(A);
        srv.kill('SIGTERM');
        await new Promise((r) => srv.on('exit', r));
        srv = await start();
        await new Promise((r) => setTimeout(r, 900)); // reconexão automática dos clientes
        const A3 = await connect();
        const r = await call(A3, 'room:join', { code, token: ta });
        assert(r.ok && r.seat === 0);
        const s = await waitStateNow(A3);
        assert.deepStrictEqual(s.match.pos, s0.match.pos);
        assert.strictEqual(s.match.seq, s0.match.seq);
        A3.close();
      });
      await test('/health indica 1500 perguntas e /api/ice responde', async () => {
        const h = await (await fetch(url + '/health')).json();
        assert.strictEqual(h.questions, 1500);
        const ice = await (await fetch(url + '/api/ice')).json();
        assert(Array.isArray(ice.iceServers) && ice.iceServers.length >= 1);
        const tr = await (await fetch(url + '/js/tracks.js')).text();
        assert(tr.includes('GloriaTracks'));
      });
    } finally {
      for (const s of [A, B, C]) try { s && s.close(); } catch { /* */ }
      srv.kill('SIGTERM');
      try { fs.unlinkSync(file); } catch { /* */ }
    }
    async function waitStateNow(s) { return (await call(s, 'room:sync')).state; }
  } else {
    results.push('  (testes com sockets ignorados: instala as dependências com npm install)');
  }

  console.log(results.join('\n'));
  console.log(`\n${passed} testes passaram, ${failed} falharam.`);
  for (const f of fs.readdirSync(os.tmpdir())) if (f.startsWith(`gloria-test-${process.pid}`)) try { fs.unlinkSync(path.join(os.tmpdir(), f)); } catch { /* */ }
  process.exit(failed ? 1 : 0);
})();
