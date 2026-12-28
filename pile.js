// Hero: a pile of photoelastic discs. Contact forces come from a small spring simulation;
// each disc is then shaded with its own stress field (Flamant solution), so colour = load.
(() => {
  const canvas = document.getElementById('pile');
  const face = document.getElementById('pile-face');
  const button = document.getElementById('pile-remove');
  const gl = canvas && canvas.getContext('webgl', { alpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return;

  const MAX_CONTACTS = 10, GRAVITY = 1200, STIFFNESS = 9000, STEP = 1 / 600;
  const LOAD_TO_NM = 0.25; // calibrates load to colour: top of the pile pale, bottom through a full order
  // Dark theme uses the real interference formula, with wavelengths spread wider than RGB for clearer colour.
  // Light theme steps through the site palette instead: the physical light-field colours are mostly brown.
  const WAVELENGTHS = [820, 540, 370];
  const LIGHT = [[1, 1, 1], [1, 0.84, 0.28], [0.93, 0.2, 0.55], [0.27, 0.25, 0.88], [0.25, 0.82, 0.88], [1, 0.9, 0.45]];
  const BAND = 130; // nm per light palette step
  const vec = v => `vec3(${v.map(n => n.toFixed(3))})`;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const isDark = () => document.documentElement.dataset.theme === 'dark';

  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `
    attribute vec2 corner; uniform vec2 view, centre; uniform float radius; varying vec2 p;
    void main() {
      p = corner * (1.0 + 2.0 / radius);
      vec2 at = (centre + p * radius) / view * 2.0 - 1.0;
      gl_Position = vec4(at.x, -at.y, 0.0, 1.0);
    }`));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `
    precision highp float;
    varying vec2 p; uniform float radius, dark, hot; uniform vec3 rim, contacts[${MAX_CONTACTS}];
    vec3 fringe(float nm) { vec3 s = sin(3.14159 * nm / ${vec(WAVELENGTHS)}); return s * s * 1.1 + vec3(0.075, 0.06, 0.12); }
    vec3 bands(float nm) {
      float t = nm / ${BAND}.0;
      vec3 c = ${vec(LIGHT[0])};
      ${LIGHT.slice(1).map((v, i) => `c = mix(c, ${vec(v)}, clamp(t - ${i}.0, 0.0, 1.0));`).join('\n      ')}
      return c;
    }
    void main() {
      float a = 0.0, b = 0.0;
      for (int i = 0; i < ${MAX_CONTACTS}; i++) {
        vec2 r = p - contacts[i].xy;
        float d = max(length(r), 0.05);
        r /= d;
        float s = contacts[i].z * max(dot(r, -contacts[i].xy), 0.0) / d;
        a += s * (r.x * r.x - r.y * r.y);
        b += s * 2.0 * r.x * r.y;
      }
      float nm = length(vec2(a, b));
      vec3 c = mix(bands(nm), fringe(nm), dark);
      float edge = (1.0 - length(p)) * radius;
      c = mix(rim, c, smoothstep(0.6, 1.8 + hot * 2.5, edge));
      float alpha = smoothstep(-0.7, 0.7, edge);
      gl_FragColor = vec4(c * alpha, alpha);
    }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const u = name => gl.getUniformLocation(program, name);
  const loc = { view: u('view'), centre: u('centre'), radius: u('radius'), dark: u('dark'), hot: u('hot'), rim: u('rim'), contacts: u('contacts') };

  let W, H, base, discs = [], floorLoad = 0, frame = 0, quiet = 0, hover = null, grab = null, onScreen = true, last = 0;
  const pointer = { x: 0, y: 0 };

  function build() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = W * dpr; canvas.height = H * dpr;
    gl.viewport(0, 0, canvas.width, canvas.height);
    base = Math.max(17, Math.min(40, W / 34));
    discs = [];
    let area = 0;
    for (let i = 0; area < W * H * 0.56; i++) {
      const r = i === 0 ? base * 1.9 : base * (0.72 + 0.75 * Math.random());
      discs.push({ r, m: (r / base) ** 2, x: 0, y: 0, vx: 0, vy: 0, contacts: [], face: i === 0 });
      area += Math.PI * r * r;
    }
    // Pour from above, portrait disc about two thirds of the way across.
    let x = 0, y = H * 0.35;
    for (const d of discs) {
      if (d.face) { d.x = W * 0.66; d.y = H * 0.4; continue; }
      if (x + 2 * d.r > W) { x = 0; y -= base * 2.7; }
      d.x = x + d.r; d.y = y - base * 2; x += 2 * d.r + 2;
    }
    face.hidden = false;
    if (calm.matches) settle(); else wake();
  }

  function push(d, nx, ny, depth, relative, mass) {
    // (nx, ny) points from the contact into the disc.
    const f = Math.max(0, STIFFNESS * depth - 0.9 * Math.sqrt(STIFFNESS * mass) * relative);
    d.fx += nx * f; d.fy += ny * f;
    d.contacts.push([-nx, -ny, f]);
    return f;
  }

  function step() {
    floorLoad = 0;
    for (const d of discs) { d.fx = 0; d.fy = d.m * GRAVITY; d.contacts.length = 0; }
    for (let i = 0; i < discs.length; i++) {
      const a = discs[i];
      if (a.gone) continue;
      if (a.x < a.r) push(a, 1, 0, a.r - a.x, a.vx, a.m);
      if (a.x > W - a.r) push(a, -1, 0, a.x - W + a.r, -a.vx, a.m);
      if (a.y > H - a.r) floorLoad += push(a, 0, -1, a.y - H + a.r, -a.vy, a.m);
      for (let j = i + 1; j < discs.length; j++) {
        const b = discs[j], dx = a.x - b.x, dy = a.y - b.y, reach = a.r + b.r;
        if (b.gone || dx * dx + dy * dy >= reach * reach) continue;
        const dist = Math.hypot(dx, dy) || 1, nx = dx / dist, ny = dy / dist;
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny, mass = Math.min(a.m, b.m);
        push(a, nx, ny, reach - dist, closing, mass);
        push(b, -nx, -ny, reach - dist, closing, mass);
      }
    }
    if (grab) {
      grab.fx += (pointer.x - grab.x) * 260 * grab.m - grab.vx * 28 * grab.m;
      grab.fy += (pointer.y - grab.y) * 260 * grab.m - grab.vy * 28 * grab.m;
    }
    let fastest = 0;
    for (const d of discs) {
      if (d.gone) continue;
      d.vx = (d.vx + d.fx / d.m * STEP) * 0.9985;
      d.vy = (d.vy + d.fy / d.m * STEP) * 0.9985;
      d.x += d.vx * STEP; d.y += d.vy * STEP;
      fastest = Math.max(fastest, Math.hypot(d.vx, d.vy));
    }
    return fastest;
  }

  function draw() {
    const dark = isDark() ? 1 : 0;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(loc.view, W, H);
    for (const d of discs) {
      if (d.gone) continue;
      const packed = new Float32Array(MAX_CONTACTS * 3);
      d.contacts.slice(0, MAX_CONTACTS).forEach(([x, y, f], i) => packed.set([x, y, f * LOAD_TO_NM * base * base / (d.r * H)], i * 3));
      gl.uniform3fv(loc.contacts, packed);
      gl.uniform2f(loc.centre, d.x, d.y);
      gl.uniform1f(loc.radius, d.r);
      gl.uniform1f(loc.dark, d.face ? 0 : dark); // the portrait is black line art, so its disc stays light
      gl.uniform1f(loc.hot, d === hover || d === grab ? 1 : 0);
      gl.uniform3fv(loc.rim, dark ? [0.42, 0.37, 0.58] : [0.1, 0.07, 0.19]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (d.face) {
        face.style.width = face.style.height = d.r * 1.72 + 'px';
        face.style.transform = `translate(${d.x - d.r * 0.86}px, ${d.y - d.r * 0.86}px)`;
      }
    }
  }

  function atRest() {
    const weight = discs.reduce((sum, d) => sum + (d.gone ? 0 : d.m * GRAVITY), 0);
    console.assert(Math.abs(floorLoad / weight - 1) < 0.1, 'pile at rest but floor load does not match its weight');
  }

  function tick(now) {
    frame = 0;
    let fastest = 0;
    // Real time at any refresh rate; slow devices run in slow motion instead of falling behind.
    const steps = Math.max(1, Math.min(20, Math.round((now - last) / 1000 / STEP)));
    last = now;
    for (let i = 0; i < steps; i++) fastest = step();
    draw();
    quiet = fastest < 3 && !grab && !discs.some(d => d.gone) ? quiet + 1 : 0;
    if (quiet > 30) atRest();
    else if (onScreen) frame = requestAnimationFrame(tick);
  }
  function wake() { quiet = 0; if (!frame && onScreen) frame = requestAnimationFrame(tick); }
  function settle() { for (let i = 0; i < 6000 && (step() > 3 || i < 600); i++); draw(); }

  function remove(d) {
    if (!d || d.gone) return;
    const drop = () => { d.gone = false; d.y = -d.r * 2; d.x = Math.max(d.r, Math.min(W - d.r, d.x)); d.vx = d.vy = 0; };
    if (calm.matches) { drop(); settle(); return; }
    d.gone = true;
    if (d.face) face.hidden = true;
    setTimeout(() => { drop(); if (d.face) face.hidden = false; wake(); }, 1400);
    wake();
  }

  const at = e => {
    const box = canvas.getBoundingClientRect();
    pointer.x = e.clientX - box.left; pointer.y = e.clientY - box.top;
    return discs.find(d => !d.gone && Math.hypot(d.x - pointer.x, d.y - pointer.y) < d.r) || null;
  };
  let pressed = null, from = null;
  canvas.addEventListener('pointerdown', e => { pressed = at(e); from = { ...pointer }; });
  canvas.addEventListener('pointermove', e => {
    const over = at(e);
    // Touch keeps scrolling the page; only a mouse or pen drags discs.
    if (pressed && !grab && e.pointerType !== 'touch' && !calm.matches && Math.hypot(pointer.x - from.x, pointer.y - from.y) > 5) {
      grab = pressed;
      canvas.setPointerCapture(e.pointerId);
    }
    if (grab) return wake();
    if (over !== hover) { hover = over; canvas.style.cursor = over ? 'pointer' : ''; if (!frame) draw(); }
  });
  canvas.addEventListener('pointerup', () => { if (pressed && !grab) remove(pressed); pressed = grab = null; });
  canvas.addEventListener('pointercancel', () => { pressed = grab = null; });
  canvas.addEventListener('pointerleave', () => { if (!grab) { hover = pressed = null; if (!frame) draw(); } });
  button.addEventListener('click', () => {
    const load = d => d.contacts.reduce((sum, c) => sum + c[2], 0) / d.r;
    remove(discs.filter(d => !d.gone && !d.face).sort((a, b) => load(b) - load(a))[0]);
  });

  // The legend uses the shader's own colours.
  function legend() {
    const top = BAND * (LIGHT.length - 1);
    const colours = !isDark() ? LIGHT : Array.from({ length: 24 }, (_, i) =>
      WAVELENGTHS.map(l => Math.min(1, Math.sin(Math.PI * i / 23 * top / l) ** 2 * 1.1 + 0.08)));
    const stops = colours.map(c => `rgb(${c.map(v => Math.round(v * 255))})`);
    document.getElementById('pile-legend').style.background = `linear-gradient(90deg, ${stops})`;
  }

  new MutationObserver(() => { legend(); if (!frame) draw(); }).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; if (onScreen && quiet <= 30 && !calm.matches) wake(); }).observe(canvas);
  let width = 0;
  new ResizeObserver(() => { if (canvas.clientWidth !== width) { width = canvas.clientWidth; build(); } }).observe(canvas);
  document.querySelector('.pile-bar').hidden = false;
  legend();
})();
