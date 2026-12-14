/* Tabuleiro em 3D (CSS 3D, sem bibliotecas): casas em relevo, pontes, peões em pé e movimento casa a casa. */
(function () {
  'use strict';
  const TR = window.GloriaTracks;
  const $ = (id) => document.getElementById(id);
  const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const Board = {
    track: null, geo: null, portrait: false, flat: false, pos: [1, 1], names: ['', ''],
    tiles: [], pawns: [],

    init() {
      this.wrap = $('boardWrap'); this.board = $('board'); this.inlay = $('inlay');
      this.tilesBox = $('tiles'); this.pawnsBox = $('pawns'); this.bridges = $('bridges');
      this.photo = $('photo'); this.tip = $('tileTip'); this.scene = $('scene');
      try { this.flat = localStorage.getItem('gloria:flat') === '1'; } catch { /* */ }
      this.applyView();
      window.addEventListener('resize', () => { if (this.track) this.build(this.track, true); });
      if (window.ResizeObserver) new ResizeObserver(() => this.measure()).observe(this.inlay);
      else setInterval(() => this.measure(), 1000);
      document.addEventListener('click', (e) => { if (!e.target.closest('.tile')) this.hideTip(); });
      this.pawns = [0, 1].map((seat) => {
        const el = document.createElement('div');
        el.className = `pawn p${seat}`;
        el.innerHTML = '<div class="pawn-shadow"></div><div class="pawn-stand"><div class="pawn-body"><i class="base"></i><i class="skirt"></i><i class="neck"></i><i class="head"></i><i class="shine"></i></div><span class="pawn-name"></span></div>';
        this.pawnsBox.appendChild(el);
        return el;
      });
    },

    setFlat(flat) {
      this.flat = flat;
      try { localStorage.setItem('gloria:flat', flat ? '1' : '0'); } catch { /* */ }
      this.applyView();
    },
    applyView() { document.body.classList.toggle('flat-view', this.flat); },

    /** Desenha o percurso. keep=true mantém as posições atuais. */
    build(track, keep) {
      const narrow = this.scene.clientWidth < 620 && window.innerHeight > window.innerWidth;
      if (keep && track === this.track && narrow === this.portrait && this.tiles.length) { this.place(this.pos, true); return; }
      this.track = track;
      this.portrait = narrow;
      const L = TR.layout(track);
      const W = narrow ? L.rows : L.cols, H = narrow ? L.cols : L.rows;
      const map = (c) => (narrow ? { col: L.rows - 1 - c.row, row: c.col } : c);
      this.geo = { W, H, cells: L.cells.map(map), inner: narrow ? { col: L.inner.row, row: L.inner.col, cols: L.inner.rows, rows: L.inner.cols } : L.inner };
      this.board.style.setProperty('--W', W);
      this.board.style.setProperty('--H', H);
      this.board.style.aspectRatio = `${W + 0.9} / ${H + 0.9}`;
      this.wrap.style.setProperty('--ar', ((W + 0.9) / (H + 0.9)).toFixed(3));
      this.tilesBox.innerHTML = '';
      this.tiles = [];
      const len = TR.TRACKS[track].len;
      for (let n = 1; n <= len; n++) {
        const c = this.geo.cells[n - 1];
        const type = TR.tileType(track, n);
        const info = TR.TILES[type];
        const t = document.createElement('button');
        t.type = 'button';
        t.className = 'tile';
        t.dataset.t = type;
        t.dataset.n = n;
        t.style.left = `${(c.col / W) * 100}%`;
        t.style.top = `${(c.row / H) * 100}%`;
        t.style.width = `${100 / W}%`;
        t.style.height = `${100 / H}%`;
        t.setAttribute('aria-label', `Casa ${n}: ${info.name}`);
        t.innerHTML = `<span class="face"><span class="num">${n === 1 ? '' : n === len ? '' : n}</span><span class="ico">${n === 1 ? '❤️' : info.icon}</span>${n === 1 ? '<span class="lbl">Partida</span>' : n === len ? '<span class="lbl">Meta</span>' : ''}</span>`;
        t.addEventListener('click', (e) => { e.stopPropagation(); this.showTip(n); });
        this.tilesBox.appendChild(t);
        this.tiles.push(t);
      }
      const inn = this.geo.inner;
      const m = 0.22;
      Object.assign(this.photo.style, {
        left: `${((inn.col + m) / W) * 100}%`, top: `${((inn.row + m) / H) * 100}%`,
        width: `${((inn.cols - 2 * m) / W) * 100}%`, height: `${((inn.rows - 2 * m) / H) * 100}%`
      });
      this.drawBridges();
      this.measure();
      this.place(keep ? this.pos : [1, 1], true);
    },

    /** Tamanho de uma casa em píxeis (recalculado sempre que o tabuleiro muda de tamanho ou fica visível). */
    measure() {
      if (!this.geo) return;
      const w = this.inlay.clientWidth;
      if (!w) return;
      const cell = w / this.geo.W;
      this.board.style.setProperty('--cell', `${cell}px`);
      this.board.classList.toggle('tiny', cell < 34);
    },

    center(n) {
      const c = this.geo.cells[Math.max(1, Math.min(this.geo.cells.length, n)) - 1];
      return { x: ((c.col + 0.5) / this.geo.W) * 100, y: ((c.row + 0.5) / this.geo.H) * 100 };
    },

    drawBridges() {
      const { W, H } = this.geo;
      const sc = TR.TRACKS[this.track].shortcuts;
      this.bridges.setAttribute('viewBox', `0 0 ${W} ${H}`);
      this.bridges.setAttribute('preserveAspectRatio', 'none');
      let html = '<defs><linearGradient id="brg" x1="0" x2="1"><stop offset="0" stop-color="#f4d58d"/><stop offset="1" stop-color="#b98a3e"/></linearGradient></defs>';
      for (const [a, b] of Object.entries(sc)) {
        const A = this.geo.cells[a - 1], B = this.geo.cells[b - 1];
        const ax = A.col + 0.5, ay = A.row + 0.5, bx = B.col + 0.5, by = B.row + 0.5;
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        // curva para o lado de dentro do tabuleiro
        const cx = W / 2, cy = H / 2;
        const qx = mx + (cx - mx) * 0.18, qy = my + (cy - my) * 0.18;
        const d = `M${ax},${ay} Q${qx},${qy} ${bx},${by}`;
        html += `<path d="${d}" class="bridge-shadow"/><path d="${d}" class="bridge-rope"/><path d="${d}" class="bridge-planks"/>`;
      }
      this.bridges.innerHTML = html;
    },

    /** Coloca os peões sem animação. */
    place(pos, instant) {
      this.pos = pos.slice();
      [0, 1].forEach((s) => this.setPawn(s, this.pos[s], instant));
    },

    setPawn(seat, n, instant) {
      const el = this.pawns[seat];
      const p = this.center(n);
      const same = this.pos[0] === this.pos[1];
      const off = same ? (seat === 0 ? -0.22 : 0.22) : 0;
      el.style.transition = instant ? 'none' : '';
      el.style.left = `calc(${p.x}% + ${off} * var(--cell, 30px))`;
      el.style.top = `calc(${p.y}% + ${same ? (seat === 0 ? -0.08 : 0.08) : 0} * var(--cell, 30px))`;
      el.style.zIndex = String(10 + Math.round(p.y * 10) + seat);
      if (instant) { void el.offsetWidth; el.style.transition = ''; }
    },

    setNames(names) {
      this.names = names;
      this.pawns.forEach((el, i) => { el.querySelector('.pawn-name').textContent = names[i] || ''; });
    },

    setTurn(seat) { this.pawns.forEach((el, i) => el.classList.toggle('active', i === seat)); },

    /** Anda casa a casa ao longo do caminho. */
    async hop(seat, path, opts) {
      const fast = (opts && opts.fast) || reduce();
      const step = fast ? 0 : Math.max(150, Math.min(260, 2200 / Math.max(1, path.length)));
      const body = this.pawns[seat].querySelector('.pawn-body');
      for (const n of path) {
        this.pos[seat] = n;
        if (fast) { this.setPawn(seat, n, true); continue; }
        this.pawns[seat].style.transitionDuration = `${step}ms`;
        this.setPawn(seat, n, false);
        if (body.animate) body.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-32%)', offset: 0.45 }, { transform: 'translateY(0)' }], { duration: step, easing: 'ease-out' });
        window.Sound && Sound.step(n);
        this.press(n);
        await wait(step);
      }
      this.pawns[seat].style.transitionDuration = '';
      // reposiciona o outro peão caso partilhem a casa
      this.setPawn(1 - seat, this.pos[1 - seat], false);
      this.setPawn(seat, this.pos[seat], false);
    },

    async swap(pos) {
      this.pos = pos.slice();
      this.pawns.forEach((el) => { el.style.transitionDuration = reduce() ? '0ms' : '900ms'; });
      [0, 1].forEach((s) => this.setPawn(s, pos[s], reduce()));
      await wait(reduce() ? 0 : 950);
      this.pawns.forEach((el) => { el.style.transitionDuration = ''; });
    },

    press(n) {
      const t = this.tiles[n - 1];
      if (!t) return;
      t.classList.remove('pressed'); void t.offsetWidth; t.classList.add('pressed');
    },

    flash(n, kind) {
      const t = this.tiles[n - 1];
      if (!t) return;
      t.classList.remove('flash', 'good', 'bad'); void t.offsetWidth;
      t.classList.add('flash'); if (kind) t.classList.add(kind);
      setTimeout(() => t.classList.remove('flash', 'good', 'bad'), 1600);
    },

    showTip(n) {
      const type = TR.tileType(this.track, n);
      const info = TR.TILES[type];
      const shortcut = TR.TRACKS[this.track].shortcuts[n];
      this.tip.innerHTML = `<b>${info.icon || '🟫'} ${info.name}</b><span>Casa ${n}</span><p>${info.desc}${shortcut ? ` A ponte leva à casa ${shortcut}.` : ''}</p>`;
      const r = this.tiles[n - 1].getBoundingClientRect();
      const s = this.scene.getBoundingClientRect();
      this.tip.classList.remove('hidden');
      const w = this.tip.offsetWidth;
      this.tip.style.left = `${Math.max(6, Math.min(s.width - w - 6, r.left - s.left + r.width / 2 - w / 2))}px`;
      this.tip.style.top = `${Math.max(6, r.top - s.top - this.tip.offsetHeight - 8)}px`;
    },
    hideTip() { this.tip.classList.add('hidden'); }
  };

  window.Board = Board;
})();
