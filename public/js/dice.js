/* Dado em cubo 3D (CSS), com rolar realista e queda na face certa. */
(function () {
  'use strict';
  const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  // rotação do cubo que mostra cada face de frente
  const FACE = { 1: [0, 0], 6: [0, 180], 3: [0, -90], 4: [0, 90], 5: [-90, 0], 2: [90, 0] };
  const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function face(n, cls) {
    return `<div class="face ${cls}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `<i class="${PIPS[n].includes(i) ? 'pip' : ''}"></i>`).join('')}</div>`;
  }

  function make() {
    const d = document.createElement('div');
    d.className = 'die';
    d.innerHTML = `<div class="cube">${face(1, 'f1')}${face(6, 'f6')}${face(3, 'f3')}${face(4, 'f4')}${face(5, 'f5')}${face(2, 'f2')}</div><div class="die-shadow"></div>`;
    d.dataset.value = '1';
    return d;
  }

  const Dice = {
    cup: null, dice: [], spins: 0,
    init(cup) { this.cup = cup; this.setCount(1); this.show([5], false); },
    setCount(n) {
      while (this.dice.length < n) { const d = make(); this.cup.appendChild(d); this.dice.push(d); }
      while (this.dice.length > n) this.dice.pop().remove();
      this.cup.classList.toggle('two', n === 2);
    },
    /** Mostra os valores; com animate=true rola primeiro. Devolve uma promessa que termina quando os dados param. */
    show(values, animate) {
      this.setCount(values.length);
      const ms = animate && !reduce() ? 1100 : 0;
      this.spins++;
      values.forEach((v, i) => {
        const d = this.dice[i];
        const cube = d.querySelector('.cube');
        const [x, y] = FACE[v];
        const k = this.spins * 2 + i;
        const tx = x + (animate ? 360 * (2 + (k % 2)) : 0) * (i ? -1 : 1);
        const ty = y + (animate ? 360 * (2 + ((k + 1) % 2)) : 0);
        cube.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.75,.25,1.02)` : 'none';
        cube.style.transform = `rotateX(${tx}deg) rotateY(${ty}deg)`;
        d.dataset.value = v;
        if (ms) {
          d.classList.remove('tossing'); void d.offsetWidth; d.classList.add('tossing');
        }
      });
      if (ms && window.Sound) Sound.dice();
      return new Promise((r) => setTimeout(r, ms + 60));
    },
    pick(index) { this.dice.forEach((d, i) => d.classList.toggle('dim', this.dice.length > 1 && i !== index)); }
  };
  window.Dice = Dice;
})();
