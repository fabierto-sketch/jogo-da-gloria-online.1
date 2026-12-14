/* Jogo da Glória 2.0 — interface. O servidor decide tudo; aqui só se mostra e se anima. */
(function () {
  'use strict';
  const TR = window.GloriaTracks;
  const $ = (id) => document.getElementById(id);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const socket = io({ transports: ['websocket', 'polling'] });
  let CFG = null;               // categorias e percursos
  let S = null;                 // último estado recebido
  let session = null;           // { code, token }
  let shownSeq = -1;            // último acontecimento já animado
  let shownMatch = null;        // número da partida mostrada
  let animating = false;
  let lastCardId = null;
  let victoryShown = null;
  const PAWN = ['Rubi', 'Safira'];

  // ------------------------------------------------------------------ sessão guardada no aparelho
  const tokens = () => { try { return JSON.parse(localStorage.getItem('gloria:tokens') || '{}'); } catch { return {}; } };
  function remember(code, token) {
    const t = tokens(); t[code] = token;
    try { localStorage.setItem('gloria:tokens', JSON.stringify(t)); localStorage.setItem('gloria:last', code); } catch { /* */ }
  }
  function forget(code) {
    const t = tokens(); delete t[code];
    try { localStorage.setItem('gloria:tokens', JSON.stringify(t)); if (localStorage.getItem('gloria:last') === code) localStorage.removeItem('gloria:last'); } catch { /* */ }
  }

  // ------------------------------------------------------------------ utilidades de interface
  function toast(html, kind, ms) {
    const el = document.createElement('div');
    el.className = `toast ${kind || ''}`;
    el.innerHTML = html;
    $('toasts').appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms || 2600);
  }
  function emit(ev, data) {
    return new Promise((res) => {
      if (!socket.connected) { toast('Sem ligação ao servidor. A tentar religar…', 'bad'); return res({ ok: false }); }
      socket.emit(ev, data || {}, (r) => { if (r && !r.ok && r.error) toast(esc(r.error), 'bad', 3600); res(r || { ok: false }); });
    });
  }
  function showScreen(id) { ['lobby', 'room'].forEach((s) => $(s).classList.toggle('hidden', s !== id)); }
  const me = () => (S ? S.me : 0);
  const pname = (seat) => (S && S.players[seat] ? S.players[seat].name : seat === 0 ? 'Anfitrião' : 'Convidado');
  const cat = (id) => (CFG ? CFG.categories.find((c) => c.id === id) : null) || { id, name: id, icon: '❓' };

  // ------------------------------------------------------------------ entrada
  async function loadConfig() { try { CFG = await (await fetch('/api/config')).json(); } catch { CFG = { categories: [], tracks: [] }; } }

  function initLobby() {
    const url = new URLSearchParams(location.search).get('sala');
    if (url) $('roomCode').value = url.toUpperCase();
    $('createForm').onsubmit = async (e) => {
      e.preventDefault();
      $('lobbyError').textContent = '';
      const r = await emit('room:create', { name: $('name').value, password: $('adminPassword').value });
      if (!r.ok) { $('lobbyError').textContent = r.error || 'Não foi possível criar a sala.'; return; }
      $('adminPassword').value = '';
      enterRoom(r.code, r.token);
    };
    $('joinForm').onsubmit = async (e) => {
      e.preventDefault();
      $('lobbyError').textContent = '';
      const code = $('roomCode').value.trim().toUpperCase();
      const r = await emit('room:join', { code, name: $('joinName').value, token: tokens()[code] });
      if (!r.ok) { $('lobbyError').textContent = r.error || 'Não foi possível entrar.'; return; }
      enterRoom(r.code, r.token);
    };
    const last = (() => { try { return localStorage.getItem('gloria:last'); } catch { return null; } })();
    if (last && tokens()[last] && !url) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ghost resume';
      b.textContent = `↩️ Voltar à sala ${last}`;
      b.onclick = () => { $('roomCode').value = last; $('joinForm').requestSubmit(); };
      $('joinForm').appendChild(b);
    }
  }

  function enterRoom(code, token) {
    session = { code, token };
    remember(code, token);
    history.replaceState({}, '', `?sala=${code}`);
    $('roomCodeLabel').textContent = code;
    showScreen('room');
    shownSeq = -1;
  }

  async function rejoin() {
    if (!session) return false;
    const r = await emit('room:join', { code: session.code, token: session.token });
    if (!r.ok) {
      forget(session.code);
      session = null;
      showScreen('lobby');
      $('lobbyError').textContent = r.error || 'Não foi possível voltar à sala.';
      return false;
    }
    return true;
  }

  // ------------------------------------------------------------------ ligação
  socket.on('connect', async () => {
    setConn(true);
    if (session) await rejoin();
  });
  socket.on('disconnect', () => setConn(false));
  function setConn(ok) {
    const c = $('conn');
    c.classList.toggle('on', ok);
    c.querySelector('span').textContent = ok ? 'Ligado' : 'Sem ligação';
  }

  socket.on('state', (st) => onState(st));
  socket.on('peer:join', () => { if (RTC.stream) { RTC.reset(); RTC.peer(); } });
  socket.on('react', ({ seat, emoji }) => floatEmoji(emoji, seat));

  function onState(st) {
    const prev = S;
    S = st;
    RTC.setSeat(st.me);
    if (prev && prev.chat.length && st.chat.length && st.chat[st.chat.length - 1].id !== prev.chat[prev.chat.length - 1].id) {
      const m = st.chat[st.chat.length - 1];
      if (m.seat != null && m.seat !== st.me) { Sound.msg(); if (!$$('[data-panel="chat"]')[0].classList.contains('hidden')) { /* visível */ } else $$('.tabs [data-tab="chat"]')[0].classList.add('ping'); }
    }
    const m = st.match;
    const track = m ? m.track : st.settings.track;
    if (Board.track !== track) Board.build(track);
    Board.setNames(st.players.map((p) => p.name));
    if (!m) { shownSeq = -1; shownMatch = null; if (!animating) Board.place([1, 1], true); victoryShown = null; }
    if (m && m.no !== shownMatch) { shownMatch = m.no; shownSeq = -1; queue.length = 0; }
    if (m && shownSeq < 0) { shownSeq = m.seq; if (!animating) Board.place(m.pos, true); }
    if (m && m.last && m.last.seq > shownSeq) {
      const ev = m.last;
      shownSeq = m.seq;
      queue.push(ev);
      runQueue();
    } else if (m) shownSeq = Math.max(shownSeq, m.seq);
    render();
  }

  // ------------------------------------------------------------------ animações em sequência
  const queue = [];
  async function runQueue() {
    if (animating) return;
    animating = true;
    closeOverlay();
    render();
    while (queue.length) {
      const ev = queue.shift();
      try { await animate(ev); } catch (e) { console.warn(e); }
    }
    animating = false;
    if (S && S.match) Board.place(S.match.pos, false);
    render();
  }

  async function animate(ev) {
    const m = S.match;
    if (ev.type === 'roll') {
      Board.setTurn(ev.seat);
      await Dice.show(ev.dice, true);
      if (ev.dice.length > 1) Dice.pick(ev.dice.indexOf(ev.value));
      await Board.hop(ev.seat, ev.path);
      const type = ev.landed;
      if (ev.winner == null && type && type !== 'normal') {
        Board.flash(ev.tile, ['recuo'].includes(type) ? 'bad' : 'good');
        await landingCard(type, ev);
      }
    }
    for (const e of ev.effects || []) await effect(e);
    if (ev.winner != null) { Board.flash(m.len, 'good'); await wait(400); }
  }

  async function effect(e) {
    const who = esc(pname(e.seat));
    if (e.kind === 'move') {
      const back = e.to < e.from;
      const label = { sorte: '🍀 Sorte!', surpresa: '🎁 Surpresa!', estrela: '⭐ Estrela!', recuo: '↩️ Recuo', atalho: '🌉 Pela ponte!' }[e.reason] || '';
      toast(`${label} ${who} ${back ? 'volta' : 'avança'} para a casa ${e.to}.`, back ? 'bad' : 'good');
      back ? Sound.bad() : Sound.good();
      if (e.reason === 'atalho') await Board.swap(Board.pos.map((p, i) => (i === e.seat ? e.to : p)));
      else await Board.hop(e.seat, e.path);
      Board.flash(e.to, back ? 'bad' : 'good');
    } else if (e.kind === 'swap') {
      toast(`🔄 Troca de lugares! ${esc(pname(0))} na casa ${e.pos[0]}, ${esc(pname(1))} na casa ${e.pos[1]}.`, 'good', 3200);
      Sound.chime();
      await Board.swap(e.pos);
    } else if (e.kind === 'item') {
      const it = ITEMS[e.item];
      toast(`<span class="big-ico">${it.icon}</span> ${who} ganhou: <b>${it.name}</b><br><small>${it.desc}</small>`, 'gold', 3400);
      Sound.chime();
      await wait(reduce() ? 0 : 700);
    } else if (e.kind === 'shield') {
      toast(`🛡️ O escudo de ${who} bloqueou o golpe!`, 'gold', 3000);
      Sound.chime();
      await wait(reduce() ? 0 : 700);
    } else if (e.kind === 'extra') {
      toast(`🎲 ${who} joga outra vez!`, 'good');
      Sound.good();
      await wait(reduce() ? 0 : 500);
    }
  }

  const ITEMS = {
    escudo: { icon: '🛡️', name: 'Escudo', desc: 'Protege-te automaticamente do próximo recuo ou troca.' },
    trevo: { icon: '🍀', name: 'Trevo da sorte', desc: 'Ativa antes de lançar: dois dados, fica o melhor.' },
    estrela: { icon: '⭐', name: 'Estrela', desc: 'Avanças 2 casas de imediato.' }
  };
  const SURPRISE = { avanca: 'Avanças 2 casas!', joga: 'Jogas outra vez!', tesouro: 'Encontraste um tesouro!', mensagem: 'Tens uma missão especial.', pergunta: 'Sai uma pergunta-mistério!' };

  /** Placa grande que anuncia a casa especial onde se caiu. */
  async function landingCard(type, ev) {
    const info = TR.TILES[type];
    const el = document.createElement('div');
    el.className = `landing t-${type}`;
    const sub = type === 'surpresa' && ev.surprise ? SURPRISE[ev.surprise] : info.desc;
    el.innerHTML = `<div class="landing-medal">${info.icon}</div><b>${info.name}</b><span>${esc(sub)}</span>`;
    $('scene').appendChild(el);
    ['recuo'].includes(type) ? Sound.bad() : Sound.chime();
    await wait(reduce() ? 900 : 1500);
    el.classList.add('out');
    setTimeout(() => el.remove(), 400);
    await wait(reduce() ? 0 : 250);
  }

  // ------------------------------------------------------------------ desenho geral
  function render() {
    if (!S) return;
    renderSeats();
    renderTurn();
    renderSetup();
    renderLog();
    renderChat();
    renderHistory();
    renderOverlay();
    $('remoteLabel').textContent = pname(1 - me());
  }

  function renderSeats() {
    const m = S.match;
    $('seats').innerHTML = [0, 1].map((i) => {
      const p = S.players[i];
      const pos = m ? (animating ? Board.pos[i] : m.pos[i]) : 1;
      const len = m ? m.len : TR.TRACKS[S.settings.track].len;
      const items = m ? m.items[i] : [];
      return `<div class="seat s${i} ${m && m.turn === i && S.phase === 'playing' ? 'turn' : ''} ${p ? '' : 'empty'}">
        <span class="chip" title="Peão ${PAWN[i]}"></span>
        <div class="seat-txt"><b>${p ? esc(p.name) : 'À espera…'}${i === 0 ? ' <span title="Anfitrião">👑</span>' : ''}${i === me() ? ' <small>(tu)</small>' : ''}</b>
          <small><span class="dot ${p && p.online ? 'on' : ''}"></span>${p ? (p.online ? 'ligado' : 'desligado') : 'convida pelo link'} · casa ${pos}/${len}</small></div>
        <div class="seat-items">${items.map((it) => `<span title="${ITEMS[it].name}">${ITEMS[it].icon}</span>`).join('')}${m && m.clover[i] ? '<span class="clover-on" title="Trevo ativo">🍀✨</span>' : ''}</div>
        <div class="progress"><i style="width:${Math.round(((pos - 1) / (len - 1)) * 100)}%"></i></div>
      </div>`;
    }).join('');
  }

  function renderTurn() {
    const m = S.match;
    const roll = $('rollBtn');
    let t = '', sub = '';
    if (S.phase === 'lobby') { t = S.players.length < 2 ? 'À espera do segundo jogador' : 'Prontos para começar'; sub = S.host ? 'Configura a partida e carrega em Começar.' : `${esc(pname(0))} está a preparar a partida.`; }
    else if (S.phase === 'finished') { t = `👑 ${esc(pname(m.winner))} venceu!`; sub = 'Que bonita partida.'; }
    else if (m) {
      const mine = m.turn === me();
      t = mine ? 'É a tua vez!' : `Vez de ${esc(pname(m.turn))}`;
      sub = m.phase === 'card' ? 'Há uma carta aberta.' : m.phase === 'choice' ? 'À espera de uma escolha.' : mine ? 'Lança o dado.' : 'Espera pela jogada.';
      if (animating) sub = 'A mover…';
    }
    $('turnText').innerHTML = t;
    $('turnSub').innerHTML = sub;
    const can = S.phase === 'playing' && m && m.phase === 'roll' && m.turn === me() && !animating;
    roll.disabled = !can;
    roll.classList.toggle('pulse', can);
    roll.textContent = m && m.clover[me()] && can ? '🍀 Lançar dois dados' : '🎲 Lançar o dado';
    if (m && !animating) Board.setTurn(S.phase === 'playing' ? m.turn : -1);
    const items = m ? m.items[me()] : [];
    const canUse = can && items.includes('trevo') && !m.clover[me()];
    $('items').innerHTML = canUse ? '<button class="btn small ghost" id="cloverBtn" title="Lançar dois dados e ficar com o melhor">🍀 Usar trevo</button>' : '';
    if (canUse) $('cloverBtn').onclick = () => emit('game:act', { type: 'item', item: 'trevo' });
  }

  // ------------------------------------------------------------------ configuração da sala
  function renderSetup() {
    const box = $('setupPanel');
    const st = S.settings;
    if (S.phase === 'playing') {
      const m = S.match;
      box.innerHTML = `<div class="setup-mini"><span>${m.mode === 'classico' ? '🏛️' : '🗺️'} ${esc(TR.TRACKS[m.track].name)}</span>
        <span>${m.surprise ? '🎁 Surpresa' : '🎯 Escolher categoria'} · ${m.cats.length} categorias</span>
        ${S.host ? '<button class="btn small ghost" id="resetBtn">↺ Reiniciar</button>' : ''}</div>`;
      if (S.host) $('resetBtn').onclick = () => confirmBox('Reiniciar a partida?', 'A partida atual termina sem vencedor e voltam à configuração. As perguntas já usadas continuam guardadas.', 'Reiniciar', () => emit('game:reset'));
      return;
    }
    if (S.phase === 'finished') { box.innerHTML = ''; return; }
    const host = S.host;
    const dis = host ? '' : 'disabled';
    const tracks = [['c50', 'Clássico', '50 casas · mais rápido'], ['a70', 'Aventura', '70 casas · com atalhos'], ['a90', 'Aventura longa', '90 casas · mais surpresas']];
    const cats = CFG.categories;
    box.innerHTML = `<h3>${host ? 'Configurar a partida' : `Partida configurada por ${esc(pname(0))}`}</h3>
      <div class="field"><span class="field-lbl">Percurso</span><div class="seg tracks">${tracks.map(([id, n, d]) => `<button ${dis} data-track="${id}" class="${st.track === id ? 'on' : ''}"><b>${n}</b><small>${d}</small></button>`).join('')}</div></div>
      <div class="field"><span class="field-lbl">Categorias de perguntas <small>(${st.cats.length} de ${cats.length})</small></span>
        ${host ? '<div class="row"><button class="btn tiny ghost" id="allCats">Selecionar todas</button><button class="btn tiny ghost" id="noCats">Limpar</button></div>' : ''}
        <div class="cats">${cats.map((c) => `<button ${dis} data-cat="${c.id}" class="cat ${st.cats.includes(c.id) ? 'on' : ''}" title="${esc(c.desc)}"><span>${c.icon}</span><b>${esc(c.name)}</b><small>${S.catLeft[c.id]} por sair</small></button>`).join('')}</div></div>
      <div class="field"><label class="switch"><input type="checkbox" id="surpriseChk" ${st.surprise ? 'checked' : ''} ${dis}><i></i><span><b>Modo Surpresa</b><small>${st.surprise ? 'Cada pergunta sai de uma das categorias escolhidas, ao acaso.' : 'Quem cai na casa escolhe a categoria.'}</small></span></label></div>
      <div class="field"><span class="field-lbl">Quem começa</span><div class="seg small">${[['aleatorio', 'Ao acaso'], ['anfitriao', esc(pname(0))], ['convidado', S.players[1] ? esc(pname(1)) : 'Convidado']].map(([v, n]) => `<button ${dis} data-first="${v}" class="${st.first === v ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      ${host ? `<button class="btn gold big wide" id="startBtn" ${S.players.length < 2 || !st.cats.length ? 'disabled' : ''}>Começar partida</button>
        <p class="muted small center">${S.players.length < 2 ? 'Envia o convite: quando o segundo jogador entrar, podem começar.' : !st.cats.length ? 'Escolhe pelo menos uma categoria.' : 'O outro jogador vê esta configuração e não precisa de aprovar.'}</p>`
        : '<p class="muted small center">Quando o anfitrião começar, o tabuleiro ganha vida. 🎲</p>'}`;
    if (!host) return;
    const send = (b) => emit('room:settings', b);
    $$('[data-track]', box).forEach((b) => b.onclick = () => send({ track: b.dataset.track }));
    $$('[data-cat]', box).forEach((b) => b.onclick = () => {
      const set = new Set(st.cats);
      set.has(b.dataset.cat) ? set.delete(b.dataset.cat) : set.add(b.dataset.cat);
      send({ cats: [...set] });
    });
    $('allCats').onclick = () => send({ cats: cats.map((c) => c.id) });
    $('noCats').onclick = () => send({ cats: [] });
    $('surpriseChk').onchange = (e) => send({ surprise: e.target.checked });
    $$('[data-first]', box).forEach((b) => b.onclick = () => send({ first: b.dataset.first }));
    $('startBtn').onclick = () => emit('game:start');
  }

  // ------------------------------------------------------------------ cartas, escolhas e vitória
  function closeOverlay() { const o = $('overlay'); o.classList.add('hidden'); o.innerHTML = ''; o.dataset.key = ''; }

  function renderOverlay() {
    const o = $('overlay');
    if (animating || !S.match) { if (!S.match) closeOverlay(); return; }
    const m = S.match;
    if (S.phase === 'finished') return showVictory();
    const p = m.pending;
    if (!p) { closeOverlay(); return; }
    const mine = p.lander === me();
    const offline = !S.players[p.lander].online;
    const key = `${p.kind}:${p.id}:${p.kind === 'card' ? p.answered.join('') : ''}:${offline}`;
    if (o.dataset.key === key) return;
    o.dataset.key = key;
    o.classList.remove('hidden');
    const tile = TR.TILES[p.tile] || TR.TILES.pergunta;
    const can = mine || offline;
    const waitTxt = `<p class="waiting">À espera de ${esc(pname(p.lander))}…</p>`;
    if (p.kind === 'choice') {
      if (p.choice === 'cat') {
        o.innerHTML = `<div class="sheet"><div class="sheet-head"><span class="medal">${tile.icon}</span><div><b>${tile.name}</b><small>${can ? 'Escolhe a categoria da pergunta.' : `${esc(pname(p.lander))} está a escolher a categoria.`}</small></div></div>
          <div class="cats pick">${p.options.map((c) => `<button data-v="${c}" class="cat" ${can ? '' : 'disabled'}><span>${cat(c).icon}</span><b>${esc(cat(c).name)}</b></button>`).join('')}</div>${can ? '' : waitTxt}</div>`;
      } else if (p.choice === 'escolha') {
        o.innerHTML = `<div class="sheet"><div class="sheet-head"><span class="medal">🔀</span><div><b>Casa da Escolha</b><small>${can ? 'Escolhe um dos dois desafios.' : `${esc(pname(p.lander))} está a escolher um desafio.`}</small></div></div>
          <div class="two-cards">${p.options.map((c, i) => `<button class="mini-card k-${c.kind}" data-v="${i}" ${can ? '' : 'disabled'}><span>${c.kind === 'carinho' ? '💋 Carinho' : '😄 Diversão'}</span><p>${esc(c.text)}</p></button>`).join('')}</div>${can ? '' : waitTxt}</div>`;
      } else if (p.choice === 'atalho') {
        o.innerHTML = `<div class="sheet"><div class="sheet-head"><span class="medal">🌉</span><div><b>Casa do Atalho</b><small>Uma ponte leva diretamente à casa ${p.target}.</small></div></div>
          <p class="sheet-text">${can ? 'Queres atravessar? Para passar, tens de cumprir um desafio. Se preferires não o fazer, ficas deste lado.' : `${esc(pname(p.lander))} está a decidir se atravessa a ponte.`}</p>
          ${can ? '<div class="row center"><button class="btn gold" data-v="ponte">🌉 Atravessar a ponte</button><button class="btn ghost" data-v="seguir">Seguir caminho</button></div>' : waitTxt}</div>`;
      }
      $$('[data-v]', o).forEach((b) => b.onclick = () => { $$('[data-v]', o).forEach((x) => { x.disabled = true; }); emit('game:act', { type: 'choose', value: p.choice === 'escolha' ? Number(b.dataset.v) : b.dataset.v }); });
      return;
    }
    // carta
    const c = p.card;
    const isQ = c.type === 'question';
    const cc = isQ ? cat(c.cat) : null;
    const kindName = { carinho: '💋 Desafio de carinho', diversao: '😄 Desafio divertido', cumplicidade: '🤝 Desafio a dois', surpresa: '🎁 Missão surpresa' }[c.kind] || 'Desafio';
    const head = isQ ? `${cc.icon} ${esc(cc.name)}` : kindName;
    const forWho = c.duel ? 'Os dois respondem!' : c.shared ? 'Para os dois!' : `Para ${esc(pname(p.lander))}`;
    let actions = '';
    if (c.duel) {
      const done = p.answered[me()];
      actions = `<div class="duel-state">${[0, 1].map((i) => `<span class="${p.answered[i] ? 'ok' : ''}">${p.answered[i] ? '✔' : '…'} ${esc(pname(i))}</span>`).join('')}</div>
        <div class="row center">${done ? '<span class="muted">Já respondeste. À espera do outro…</span>' : '<button class="btn gold" data-a="answered">✔ Já respondi</button>'}
        ${can ? `<button class="btn ghost" data-a="other" ${p.rerolls >= 3 ? 'disabled' : ''}>↻ Outra pergunta</button><button class="btn ghost" data-a="skip">Passar</button>` : ''}</div>`;
    } else if (can || c.shared) {
      actions = `<div class="row center"><button class="btn gold" data-a="done">${isQ ? '✔ Respondi' : '✔ Feito!'}</button>
        ${can ? `<button class="btn ghost" data-a="other" ${p.rerolls >= 3 ? 'disabled' : ''}>↻ ${isQ ? 'Outra pergunta' : 'Outro desafio'}</button><button class="btn ghost" data-a="skip">Passar</button>` : ''}</div>`;
    } else actions = waitTxt;
    const fresh = lastCardId !== p.id;
    lastCardId = p.id;
    o.innerHTML = `<div class="card3d ${fresh && !reduce() ? 'flip-in' : 'shown'} ${isQ ? 'cc-' + c.cat : 'k-' + c.kind}">
        <div class="card-inner">
          <div class="card-back"><span>${isQ ? cc.icon : tile.icon}</span><b>${isQ ? esc(cc.name) : tile.name}</b></div>
          <div class="card-front">
            <div class="card-top"><span>${head}</span><span class="for">${forWho}</span></div>
            <p class="card-text">${esc(c.text)}</p>
            ${c.reset ? '<p class="muted small">Já tinham saído todas as perguntas desta categoria: recomeçou, sem repetir as mais recentes.</p>' : ''}
            ${p.after ? `<p class="muted small">Cumpre o desafio para atravessares até à casa ${p.after.moveTo}.</p>` : ''}
            ${offline && !mine ? `<p class="muted small">${esc(pname(p.lander))} está desligado(a): podes continuar por ele(a).</p>` : ''}
            ${actions}
          </div>
        </div>
      </div>`;
    if (fresh) Sound.flip();
    $$('[data-a]', o).forEach((b) => b.onclick = () => { $$('[data-a]', o).forEach((x) => { x.disabled = true; }); emit('game:act', { type: 'card', action: b.dataset.a }); });
  }

  function showVictory() {
    const m = S.match;
    const o = $('overlay');
    const key = `win:${m.no}`;
    if (o.dataset.key === key) return;
    o.dataset.key = key;
    o.classList.remove('hidden');
    if (victoryShown !== m.no) { victoryShown = m.no; Sound.win(); confetti(); }
    const dur = Math.max(1, Math.round((m.finishedAt - m.startedAt) / 60000));
    const row = (label, f) => `<tr><td>${label}</td>${[0, 1].map((i) => `<td>${f(m.stats[i], i)}</td>`).join('')}</tr>`;
    o.innerHTML = `<div class="victory">
      <div class="victory-photo"><img src="/foto-casal.jpg" alt=""><span class="crown">👑</span></div>
      <h2>${esc(pname(m.winner))} chegou à meta!</h2>
      <p class="muted">Mas o prémio é jogarem juntos. ❤️ ${m.turns + 1} jogadas · ${dur} min · ${esc(TR.TRACKS[m.track].name)}</p>
      <table class="stats"><thead><tr><th></th><th>${esc(pname(0))}</th><th>${esc(pname(1))}</th></tr></thead><tbody>
        ${row('Lançamentos', (s) => s.rolls)}${row('Seis tirados', (s) => s.sixes)}${row('Perguntas respondidas', (s) => s.questions)}
        ${row('Desafios cumpridos', (s) => s.challenges)}${row('Bónus', (s) => s.bonus)}${row('Azares', (s) => s.penalties)}</tbody></table>
      <p class="muted small">Total da sala: ${S.totals.matches} partidas · ${esc(pname(0))} ${S.totals.wins[0]} – ${S.totals.wins[1]} ${esc(pname(1))}</p>
      ${S.host ? '<div class="row center"><button class="btn gold" id="rematchBtn">🎲 Nova partida</button><button class="btn ghost" id="configBtn">Mudar configuração</button></div>' : `<p class="waiting">${esc(pname(0))} pode começar uma nova partida.</p>`}
    </div>`;
    if (S.host) {
      $('rematchBtn').onclick = () => emit('game:rematch');
      $('configBtn').onclick = () => emit('room:settings', {});
    }
  }

  function confirmBox(title, text, yes, fn) {
    const d = document.createElement('div');
    d.className = 'modal-ov';
    d.innerHTML = `<div class="modal"><h3>${esc(title)}</h3><p>${esc(text)}</p><div class="row end"><button class="btn ghost" data-x>Cancelar</button><button class="btn rose" data-y>${esc(yes)}</button></div></div>`;
    document.body.appendChild(d);
    d.querySelector('[data-x]').onclick = () => d.remove();
    d.querySelector('[data-y]').onclick = () => { d.remove(); fn(); };
    d.onclick = (e) => { if (e.target === d) d.remove(); };
  }

  // ------------------------------------------------------------------ jogadas, conversa, histórico
  function renderLog() {
    const m = S.match;
    $('log').innerHTML = m && m.log.length ? m.log.slice().reverse().map((l) => `<li class="${l.seat == null ? '' : 's' + l.seat}"><span>${l.icon}</span><p>${esc(l.text)}</p><time>${new Date(l.ts).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}</time></li>`).join('') : '<li class="empty">As jogadas aparecem aqui assim que a partida começar.</li>';
  }

  let chatCount = 0;
  function renderChat() {
    const box = $('chatMessages');
    const list = S.chat;
    if (list.length === chatCount && box.childElementCount) return;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    chatCount = list.length;
    box.innerHTML = list.map((msg) => msg.system
      ? `<div class="msg sys">${esc(msg.text)}</div>`
      : `<div class="msg ${msg.seat === me() ? 'mine' : ''} s${msg.seat}"><b>${esc(msg.name)}</b><p>${esc(msg.text)}</p><time>${new Date(msg.ts).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}</time></div>`).join('');
    if (atBottom || list.length < 8) box.scrollTop = box.scrollHeight;
  }

  function renderHistory() {
    const t = S.totals;
    $('history').innerHTML = `<div class="score"><div><b>${esc(pname(0))}</b><span>${t.wins[0]}</span></div><small>${t.matches} partida${t.matches === 1 ? '' : 's'}<br>${t.questions} perguntas</small><div><b>${esc(pname(1))}</b><span>${t.wins[1]}</span></div></div>
      ${S.history.length ? `<ol class="hist">${S.history.map((h) => `<li><span>👑 ${esc(h.winnerName)}</span><small>${esc(TR.TRACKS[h.track] ? TR.TRACKS[h.track].name : h.track)} · ${h.turns} jogadas · ${new Date(h.finishedAt).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' })}</small></li>`).join('')}</ol>` : '<p class="muted small">Ainda não terminaram nenhuma partida nesta sala.</p>'}`;
  }

  function floatEmoji(e, seat) {
    const el = document.createElement('span');
    el.className = 'float-emoji';
    el.textContent = e;
    el.style.left = `${seat === 0 ? 20 + Math.random() * 25 : 55 + Math.random() * 25}%`;
    $('scene').appendChild(el);
    setTimeout(() => el.remove(), 2400);
  }

  // ------------------------------------------------------------------ confetes
  function confetti() {
    if (reduce()) return;
    const c = $('confetti'), ctx = c.getContext('2d');
    c.width = innerWidth; c.height = innerHeight; c.classList.add('on');
    const colors = ['#e2577a', '#f4d58d', '#ffffff', '#c9a45c', '#5b8fe0', '#ff9db5'];
    const parts = Array.from({ length: 170 }, () => ({ x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.5, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.2, s: 6 + Math.random() * 6, col: colors[(Math.random() * colors.length) | 0], heart: Math.random() < 0.25 }));
    const end = Date.now() + 4200;
    (function frame() {
      ctx.clearRect(0, 0, c.width, c.height);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy; p.r += p.vr; p.vy += 0.03;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.col;
        if (p.heart) { ctx.font = `${p.s * 2}px serif`; ctx.fillText('❤', -p.s, p.s); } else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (Date.now() < end) requestAnimationFrame(frame); else { ctx.clearRect(0, 0, c.width, c.height); c.classList.remove('on'); }
    })();
  }

  // ------------------------------------------------------------------ ligações dos botões
  function initRoomUi() {
    $('rollBtn').onclick = async () => { $('rollBtn').disabled = true; const r = await emit('game:act', { type: 'roll' }); if (!r.ok) render(); };
    $('chatForm').onsubmit = (e) => { e.preventDefault(); const v = $('chatInput').value.trim(); if (!v) return; $('chatInput').value = ''; emit('chat', { text: v }); };
    $('reacts').innerHTML = ['❤️', '😘', '😂', '🥰', '👏', '😮', '🔥', '🎉'].map((e) => `<button type="button" data-e="${e}" aria-label="Reagir ${e}">${e}</button>`).join('');
    $$('#reacts button').forEach((b) => b.onclick = () => emit('react', { emoji: b.dataset.e }));
    const link = () => `${location.origin}/?sala=${session.code}`;
    $('copyLinkBtn').onclick = async () => { try { await navigator.clipboard.writeText(link()); toast('Convite copiado! Envia-o pelo WhatsApp. ❤️', 'good'); } catch { prompt('Copia o convite:', link()); } };
    $('shareBtn').onclick = () => window.open(`https://wa.me/?text=${encodeURIComponent('Vamos jogar o nosso Jogo da Glória? ❤️🎲 ' + link())}`, '_blank', 'noopener');
    $('viewBtn').onclick = () => { Board.setFlat(!Board.flat); updateViewBtn(); };
    updateViewBtn();
    $('legendBtn').onclick = legend;
    $('soundBtn').onclick = () => { const m = Sound.toggle(); $('soundBtn').textContent = m ? '🔇' : '🔊'; };
    $('soundBtn').textContent = Sound.muted ? '🔇' : '🔊';
    $$('.tabs button').forEach((b) => b.onclick = () => {
      $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
      b.classList.remove('ping');
      $$('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== b.dataset.tab));
      if (b.dataset.tab === 'chat') { const c = $('chatMessages'); c.scrollTop = c.scrollHeight; }
    });
    const media = async (kind) => {
      try {
        const on = await RTC.toggle(kind);
        if (kind === 'camera') $('cameraBtn').textContent = on ? '📷 Desligar câmara' : '📷 Ligar câmara';
        else $('micBtn').textContent = on ? '🎙️ Desligar microfone' : '🎙️ Ligar microfone';
        $('rtcStatus').textContent = S && S.players[1 - me()] && S.players[1 - me()].online ? 'A ligar ao outro jogador…' : 'Quando o outro jogador entrar, a ligação começa sozinha.';
      } catch (e) { $('rtcStatus').textContent = e.message && /HTTPS/.test(e.message) ? e.message : 'Não foi possível ligar a câmara ou o microfone. Confirma as permissões do navegador.'; }
    };
    $('cameraBtn').onclick = () => media('camera');
    $('micBtn').onclick = () => media('mic');
    // a carta e as escolhas aparecem por cima do tabuleiro, sem tapar a conversa
    document.querySelector('.stage').appendChild($('overlay'));
  }
  function updateViewBtn() { $('viewBtn').textContent = Board.flat ? '🧊 Vista 3D' : '🧭 Vista de cima'; }

  function legend() {
    const d = document.createElement('div');
    d.className = 'modal-ov';
    const types = ['pergunta', 'amor', 'beijo', 'memoria', 'diversao', 'surpresa', 'tesouro', 'sorte', 'recuo', 'troca', 'escolha', 'duelo', 'imaginacao', 'cumplicidade', 'atalho'];
    d.innerHTML = `<div class="modal wide"><h3>Casas especiais</h3><div class="legend">${types.map((t) => `<div class="lg t-${t}"><span class="lg-tile" data-t="${t}">${TR.TILES[t].icon}</span><div><b>${TR.TILES[t].name}</b><small>${TR.TILES[t].desc}${t === 'atalho' ? ' (só no modo Aventura)' : ''}</small></div></div>`).join('')}</div>
      <p class="muted small">Os desafios são sempre opcionais: podem pedir outro ou passar. Toca numa casa do tabuleiro para ver o que faz.</p><div class="row end"><button class="btn gold" data-x>Fechar</button></div></div>`;
    document.body.appendChild(d);
    d.querySelector('[data-x]').onclick = () => d.remove();
    d.onclick = (e) => { if (e.target === d) d.remove(); };
  }

  // ------------------------------------------------------------------ arranque
  (async () => {
    Board.init();
    Dice.init($('diceCup'));
    await loadConfig();
    initLobby();
    initRoomUi();
    await RTC.init(socket, { remoteVideo: $('remoteVideo'), localVideo: $('localVideo'), onStatus: (t) => { $('rtcStatus').textContent = t; } });
    const code = (new URLSearchParams(location.search).get('sala') || '').toUpperCase();
    const tok = code && tokens()[code];
    if (code && tok) {
      session = { code, token: tok };
      $('roomCodeLabel').textContent = code;
      showScreen('room');
      if (socket.connected) await rejoin();
    } else {
      showScreen('lobby');
      if (code) $('joinName').focus();
    }
    if (CFG && CFG.adminReady === false) $('lobbyError').textContent = 'Atenção: o administrador ainda não configurou ADMIN_PASSWORD no Render.';
  })();
})();
