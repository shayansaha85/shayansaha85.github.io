// Hero: a truss bridge solved live with the direct stiffness method.
// Colour and thickness of each beam show how much force it carries.
(() => {
  const svg = document.getElementById('bridge');
  if (!svg) return;
  const slider = document.getElementById('bridge-load');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const RAMP = {
    light: [[188, 185, 210], [255, 200, 40], [214, 24, 118], [90, 20, 150]],
    dark: [[74, 65, 108], [92, 130, 255], [255, 120, 190], [255, 222, 90]],
  };
  const ramp = () => RAMP[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'];
  const make = (name, attrs, parent = svg) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return parent.appendChild(el);
  };

  let W, H, panels, nodes, beams, weight, sag, peak, frame = 0, cut = null, timer;
  let at = 0, target = 0.5; // load position along the deck, 0 to 1

  function build() {
    W = svg.clientWidth; H = svg.clientHeight;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    panels = Math.max(6, Math.min(12, Math.round(W / 125)));
    const inset = Math.max(20, W * 0.05), bay = (W - 2 * inset) / panels, deck = H * 0.8;
    nodes = [];
    for (let i = 0; i <= panels; i++) {
      const arch = 4 * (i / panels) * (1 - i / panels);
      nodes.push({ x: inset + i * bay, y: deck }, { x: inset + i * bay, y: deck - Math.min(H * 0.2, W * 0.15) - Math.min(H * 0.47, W * 0.32) * arch });
    }
    beams = [];
    const join = (a, b) => beams.push({ a, b, whole: 1 });
    for (let i = 0; i <= panels; i++) {
      const p = 2 * i;
      join(p, p + 1);
      if (i < panels) { join(p, p + 2); join(p + 1, p + 3); join(p, p + 3); join(p + 1, p + 2); }
    }
    for (const x of [inset, W - inset]) make('rect', { class: 'pier', x: x - 9, y: deck + 8, width: 18, height: H - deck });
    weight = make('rect', { class: 'weight', width: Math.min(84, bay * 0.75), height: Math.min(44, bay * 0.4), rx: 3 });
    for (const b of beams) {
      b.line = make('line', { 'stroke-linecap': 'round' });
      b.hit = make('line', { class: 'hit' });
      b.hit.addEventListener('click', () => sever(b));
    }
    sag = peak = 1;
    const middle = solve(0.5);
    sag = H * 0.025 / Math.max(...middle.map(Math.abs));
    peak = Math.max(...beams.map(b => Math.abs(b.force)));
    draw();
  }

  // Returns node displacements and stores the force in every beam.
  function solve(position) {
    const n = nodes.length * 2, K = Array.from({ length: n }, () => new Float64Array(n + 1));
    for (const b of beams) {
      const p = nodes[b.a], q = nodes[b.b], L = Math.hypot(q.x - p.x, q.y - p.y);
      b.c = (q.x - p.x) / L; b.s = (q.y - p.y) / L; b.k = b.whole / L;
      const dofs = [2 * b.a, 2 * b.a + 1, 2 * b.b, 2 * b.b + 1], dir = [-b.c, -b.s, b.c, b.s];
      dofs.forEach((r, i) => dofs.forEach((c, j) => { K[r][c] += b.k * dir[i] * dir[j]; }));
    }
    const deckLoad = i => 0.08 + Math.max(0, 1 - Math.abs(position * panels - i)); // own weight, plus the moving load
    for (let i = 0; i <= panels; i++) K[4 * i + 1][n] = deckLoad(i);
    for (const fixed of [0, 1, 4 * panels + 1]) { K[fixed].fill(0); K[fixed][fixed] = 1; }
    for (let i = 0; i < n; i++) {
      let pivot = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(K[r][i]) > Math.abs(K[pivot][i])) pivot = r;
      [K[i], K[pivot]] = [K[pivot], K[i]];
      for (let r = i + 1; r < n; r++) {
        const f = K[r][i] / K[i][i];
        if (f) for (let c = i; c <= n; c++) K[r][c] -= f * K[i][c];
      }
    }
    const u = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      let sum = K[i][n];
      for (let c = i + 1; c < n; c++) sum -= K[i][c] * u[c];
      u[i] = sum / K[i][i];
    }
    let carried = deckLoad(0) + deckLoad(panels), total = 0;
    for (let i = 0; i <= panels; i++) total += deckLoad(i);
    for (const b of beams) {
      b.force = b.k * ((u[2 * b.b] - u[2 * b.a]) * b.c + (u[2 * b.b + 1] - u[2 * b.a + 1]) * b.s);
      for (const end of [0, 2 * panels]) carried += b.a === end ? b.force * b.s : b.b === end ? -b.force * b.s : 0;
    }
    console.assert(Math.abs(carried / total - 1) < 1e-6, 'bridge supports do not carry the full load', carried, total);
    return u;
  }

  function draw() {
    const u = solve(at), stops = ramp();
    const place = i => [nodes[i].x + u[2 * i] * sag, nodes[i].y + u[2 * i + 1] * sag];
    for (const b of beams) {
      const t = Math.min(1, Math.abs(b.force) / peak), s = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(s));
      const colour = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * (s - i)));
      const [x1, y1] = place(b.a), [x2, y2] = place(b.b);
      for (const el of [b.line, b.hit]) for (const [k, v] of Object.entries({ x1, y1, x2, y2 })) el.setAttribute(k, v);
      b.line.style.cssText = `stroke: rgb(${colour}); stroke-width: ${(4 + 9 * t) * (W < 600 ? 0.6 : 1)}; opacity: ${b.whole}`;
    }
    const spot = at * panels, left = Math.min(panels - 1, Math.floor(spot)), mix = spot - left;
    const [xa, ya] = place(2 * left), [xb, yb] = place(2 * left + 2), h = weight.height.baseVal.value;
    weight.setAttribute('x', xa + (xb - xa) * mix - weight.width.baseVal.value / 2);
    weight.setAttribute('y', ya + (yb - ya) * mix - h - 5);
  }

  function tick() {
    frame = 0;
    let moving = false;
    const ease = (value, goal, rate) => {
      if (calm.matches || Math.abs(goal - value) < 0.001) return goal;
      moving = true;
      return value + (goal - value) * rate;
    };
    at = ease(at, target, 0.07);
    for (const b of beams) b.whole = ease(b.whole, b === cut ? 0 : 1, 0.16);
    draw();
    if (moving) wake();
  }
  function wake() { if (!frame && nodes) frame = requestAnimationFrame(tick); }

  // One cut at a time: every panel has exactly one spare beam, so the bridge always stands.
  function sever(b) {
    cut = b;
    clearTimeout(timer);
    timer = setTimeout(() => { cut = null; wake(); }, 2600);
    wake();
  }
  const moveTo = v => { target = Math.max(0.04, Math.min(0.96, v)); wake(); };
  svg.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    const box = svg.getBoundingClientRect(), first = nodes[0].x;
    moveTo((e.clientX - box.left - first) / (W - 2 * first));
    slider.value = target * 100;
  });
  slider.addEventListener('input', () => moveTo(slider.value / 100));
  document.getElementById('bridge-cut').addEventListener('click', () =>
    sever(beams.reduce((a, b) => Math.abs(b.force) > Math.abs(a.force) ? b : a)));

  const legend = () => {
    document.getElementById('bridge-legend').style.background = `linear-gradient(90deg, ${ramp().map(c => `rgb(${c})`)})`;
  };
  new MutationObserver(() => { legend(); if (nodes) draw(); }).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  new ResizeObserver(() => { if (svg.clientWidth > 100 && (svg.clientWidth !== W || svg.clientHeight !== H)) { cut = null; build(); wake(); } }).observe(svg);
  document.querySelector('.bridge-bar').hidden = false;
  legend();
})();
