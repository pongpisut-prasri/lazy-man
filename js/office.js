// grid A* (10-unit cells) around furniture, then line-of-sight smoothing
// shortcut: other agents are not obstacles; upgrade if they must not overlap
const OFF = 105,
  GW = 130,
  GH = 130,
  R = 14,
  DIRS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ],
  ci = (v) => Math.floor((v + OFF) / 10),
  cw = (i) => i * 10 - OFF + 5;
function findPath(sx, sy, tx, ty) {
  const blk = new Uint8Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) if (!onFloor(cw(i), cw(j))) blk[j * GW + i] = 1; // void outside the floor tiles
  ITEMS.forEach((it) => {
    if (it.a) return; // hologram pads are flat
    const x0 = it.x - (it.id == "sofa" ? 6 : 0) - R,
      x1 = it.x + it.w + R,
      y0 = it.y - R,
      y1 = it.y + it.d + R;
    for (let j = Math.max(0, ci(y0)); j <= Math.min(GH - 1, ci(y1)); j++)
      for (let i = Math.max(0, ci(x0)); i <= Math.min(GW - 1, ci(x1)); i++) {
        const cx = cw(i),
          cy = cw(j);
        if (cx > x0 && cx < x1 && cy > y0 && cy < y1) blk[j * GW + i] = 1;
      }
  });
  for (const w of wallSegs()) {
    const b = w.k == "b",
      lo = ci(w.pl - 12),
      hi = ci(w.pl + 12),
      a0 = w.a0,
      a1 = w.a0 + TS,
      d0 = a0 + 4 * Q,
      d1 = a0 + 10 * Q;
    for (let u = Math.max(0, ci(a0 - 10)); u <= Math.min(GW - 1, ci(a1 + 10)); u++) {
      const c = cw(u);
      if (w.door && c > d0 && c < d1) continue;
      if (c < a0 - 10 || c > a1 + 10) continue;
      for (let v = Math.max(0, lo); v <= Math.min(GH - 1, hi); v++) {
        const pc = cw(v);
        if (pc > w.pl - 12 && pc < w.pl + 12) blk[(b ? v : u) * GW + (b ? u : v)] = 1;
      }
    }
  }
  const free = (i, j) => i >= 0 && j >= 0 && i < GW && j < GH && !blk[j * GW + i];
  const cell = (x, y) => [Math.min(GW - 1, Math.max(0, ci(x))), Math.min(GH - 1, Math.max(0, ci(y)))];
  const near = ([c0, c1]) => {
    for (let r = 0; r < GW; r++)
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++)
          if (Math.max(Math.abs(di), Math.abs(dj)) == r && free(c0 + di, c1 + dj)) return [c0 + di, c1 + dj];
    return [c0, c1];
  };
  const [si, sj] = near(cell(sx, sy)),
    [gi, gj] = near(cell(tx, ty));
  const g = new Float32Array(GW * GH).fill(1e9),
    from = new Int32Array(GW * GH).fill(-1),
    done = new Uint8Array(GW * GH),
    open = [[si, sj]];
  const f = ([i, j]) => g[j * GW + i] + Math.hypot(i - gi, j - gj);
  g[sj * GW + si] = 0;
  while (open.length) {
    let b = 0;
    for (let k = 1; k < open.length; k++) if (f(open[k]) < f(open[b])) b = k;
    const [i, j] = open.splice(b, 1)[0],
      id = j * GW + i;
    if (done[id]) continue;
    done[id] = 1;
    if (i == gi && j == gj) break;
    for (const [di, dj] of DIRS) {
      const ni = i + di,
        nj = j + dj,
        nid = nj * GW + ni;
      if (!free(ni, nj) || done[nid]) continue;
      if (di && dj && !(free(i + di, j) && free(i, j + dj))) continue;
      const ng = g[id] + Math.hypot(di, dj);
      if (ng < g[nid]) {
        g[nid] = ng;
        from[nid] = id;
        open.push([ni, nj]);
      }
    }
  }
  const goal = gj * GW + gi;
  if (from[goal] < 0 && goal != sj * GW + si) return [[tx, ty]]; // unreachable: walk straight
  const pts = [];
  for (let id = goal; id >= 0; id = from[id]) pts.unshift([cw(id % GW), cw((id / GW) | 0)]);
  pts.unshift([sx, sy]);
  const [c0, c1] = cell(tx, ty);
  if (free(c0, c1)) pts[pts.length - 1] = [tx, ty];
  const los = (a, b) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4) || 1;
    for (let k = 0; k <= n; k++)
      if (!free(ci(a[0] + ((b[0] - a[0]) * k) / n), ci(a[1] + ((b[1] - a[1]) * k) / n))) return false;
    return true;
  };
  const out = [];
  let c = 0;
  while (c < pts.length - 1) {
    let e = pts.length - 1;
    while (e > c + 1 && !los(pts[c], pts[e])) e--;
    out.push(pts[e]);
    c = e;
  }
  return out;
}
// agents have no furniture of their own: each owns an invisible standing spot (a station at the console)
const DW = 75,
  DD = 75;
const workSpot = (x, y) => [x + DW / 2, y + DD / 2];
const mkAgent = (a) => {
  const c = AC[a.n];
  if (c) {
    a.sp = c.sp;
    a.fur = FUR[c.sp];
    a.shirt = c.shirt;
    a.suit = c.suit;
  }
  const el = document.createElement("div");
  el.className = "agent";
  el.innerHTML = `<div class="shadow"></div><div class="flip"><span class="fr">${svg(a)}</span><span class="bk" style="display:none">${svgBack(a)}</span></div><span class="bubble"></span><span class="dot"></span>`;
  off.append(el);
  Object.assign(a, {
    lift: 0,
    fr: el.querySelector(".fr"),
    bk: el.querySelector(".bk"),
    el,
    flip: el.querySelector(".flip"),
    x: 620,
    y: 700,
    tx: 620,
    ty: 700,
    path: [],
    dir: 1,
  });
  set(a, "idle");
};
AGENTS.forEach(mkAgent);
// ---- movable furniture + layout edit mode (positions persist in localStorage) ----
// shortcut: partition, rugs and idle/meeting spots are fixed; only these items move
// the part of the 2400x1350 canvas the station covers: walls above the floor, hull below, solar wings behind
const bounds = () => {
  const xs = [],
    ys = [],
    add = (x, y, z) => {
      const [px, py] = P(x, y, z);
      xs.push(px);
      ys.push(py);
    };
  for (const [i, j] of tileList())
    for (const [x, y] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) {
      add(x * TS, y * TS, 210);
      add(x * TS, y * TS, -HULL);
    }
  if (!has(3, -1)) add(470, -228, 150);
  if (!has(-1, 3)) add(-228, 470, 150);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
// by default the whole station fits the middle of the screen; 🔍 switches to whole-pixel zoom (sharper, may scroll)
const fit = () => {
  const d = devicePixelRatio || 1,
    w = document.getElementById("wrap"),
    W = w.clientWidth,
    H = w.clientHeight,
    [x0, y0, x1, y1] = bounds(),
    exact = Math.min(W / (x1 - x0), H / (y1 - y0));
  fit.auto = Math.max(1, Math.round(exact * 3 * d));
  fit.s = fit.n ? fit.n / (3 * d) : exact;
  const cx = ((x0 + x1) / 2) * fit.s,
    cy = ((y0 + y1) / 2) * fit.s;
  w.style.overflow = fit.n ? "auto" : "hidden";
  off.style.transform = (fit.n ? "" : `translate(${W / 2 - cx}px, ${H / 2 - cy}px) `) + `scale(${fit.s})`;
  w.scrollLeft = fit.n ? cx - W / 2 : 0;
  w.scrollTop = fit.n ? cy - H / 2 : 0;
};
new ResizeObserver(fit).observe(document.getElementById("wrap"));
const snap = (v) => Math.round(v / Q) * Q;
const one = (z, f) => (x, y) => collect(() => layer(z(x, y), f(x, y)));
// the big shared console in WORK BAY; agents' work stations line up around it
const SEATS = [
  ...[105, 195, 285, 375].flatMap((y) => [[60, y], [270, y]]),
  [165, 15],
  [165, 480],
];
// pixel view: the panel in front of whoever is working lights up, coloured by the tool in use
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const consoleWork = (x, y, k) => {
  const step = calm.matches ? 0 : Math.floor(performance.now() / 150),
    quad = (u, v, w, d, z, fill) => poly([P(u, v, z), P(u + w, v, z), P(u + w, v + d, z), P(u, v + d, z)], fill);
  let o = "";
  for (const a of AGENTS) {
    if (!a.seat || Math.hypot(Math.max(x - a.x, 0, a.x - x - 105), Math.max(y - a.y, 0, a.y - y - 360)) > 80) continue;
    if (Math.min(3, Math.max(0, Math.floor((a.y - y) / 90))) != k) continue;
    const tool = (a.el.querySelector(".bubble").textContent.match(/ใช้ (\S+)/) || [])[1] || "",
      color = /^(Read|Grep|Glob)$/.test(tool) ? "#38e1ff" : /^(Bash|PowerShell|Monitor)$/.test(tool) ? "#a6f56a" : /^Web/.test(tool) ? "#ffd166" : "#c792ff",
      // side stations use the panel on their side; the two end stations use the top of the spine
      end = a.x >= x && a.x <= x + 105,
      u = end ? x + 43 : a.x < x ? x + 8 : x + 71,
      v = end ? (a.y < y ? y + 2 : y + 332) : y + 12 + k * 90,
      w = end ? 19 : 26,
      d = end ? 26 : 66,
      z = end ? 41 : 28;
    o += quad(u, v, w, d, z, "#0b1a33") + quad(u, v, w, d, z + 0.2, color + "55");
    for (let r = 0; r < 4; r++) o += quad(u + 2, v + 3 + (r * (d - 6)) / 4, 8 + ((r * 7 + step) % 5) * ((w - 12) / 4), (d - 6) / 6, z + 0.5, r == step % 4 ? "#ffffff" : color);
    // bits of data rising off the panel
    for (let n = 0; n < 3 && !calm.matches; n++) {
      const h = (step * 3 + n * 11) % 30,
        [sx, sy] = P(u + 4 + ((n * 9) % (w - 6)), v + 8 + ((n * 23 + step) % (d - 12)), z + 6 + h);
      o += `<rect x="${Math.round(sx / 3) * 3}" y="${Math.round(sy / 3) * 3}" width="9" height="${h > 20 ? 6 : 9}" fill="${color}"/>`;
    }
  }
  return o;
};
// drawn in slices, each with its own depth, so agents on both sides overlap it correctly
const consoleB = (x, y) =>
  collect(() => {
    for (let k = 0; k < 4; k++) {
      const v = y + k * 90;
      let o =
        box(x, v, 105, 90, 24, "#46558c", "#2b3566", "#232c55") +
        box(x + 8, v + 12, 26, 66, 27, "#5be0ff", "#1f6a80", "#185466", 24) +
        box(x + 71, v + 12, 26, 66, 27, "#5be0ff", "#1f6a80", "#185466", 24) +
        box(x + 42, v, 21, 90, 40, "#8798c4", "#4a5578", "#353f60", 24);
      if (k == 1) o += box(x + 37, v + 70, 30, 40, 100, "#9fe3ff66", "#5fb4d866", "#4a9cc066", 40);
      layer(x + y + 200 + k * 90, o + consoleWork(x, y, k));
    }
  });
const mkDesk = (a) => ({
  id: a.n,
  a,
  x: a.desk[0],
  y: a.desk[1],
  w: DW,
  d: DD,
  build: () => [],
});
AGENTS.forEach((a, i) => SEATS[i] && (a.desk = [...SEATS[i]]));
const ITEMS = [
  ...AGENTS.map(mkDesk),
  { id: "console", x: 150, y: 105, w: 105, d: 360, build: consoleB },
  {
    id: "cooler",
    x: 7.5,
    y: 562.5,
    w: 22.5,
    d: 22.5,
    build: one(
      (x, y) => x + y + 22,
      (x, y) =>
        box(x, y, 22.5, 22.5, 30, "#cdd7ea", "#98a5c0", "#7d8aa6") +
        box(x + Q, y + Q, 7.5, 7.5, 64, "#9fe3ff", "#5fb4d8", "#4a9cc0", 30),
    ),
  },
  {
    id: "coffee",
    x: 7.5,
    y: 660,
    w: 30,
    d: 60,
    build: one(
      (x, y) => x + y + 45,
      (x, y) =>
        box(x, y, 30, 60, 34, "#8a97b5", "#5f6b8d", "#48537a") +
        box(x + 7.5, y + 7.5, 15, 15, 62, "#2f343c", "#22262c", "#1a1d22", 34) +
        pix(P(x + 22.5, y + 45, 34), "cup"),
    ),
  },
  {
    id: "crates",
    x: 690,
    y: 7.5,
    w: 30,
    d: 22.5,
    build: one(
      (x, y) => x + y + 26,
      (x, y) =>
        box(x, y, 30, 22.5, 22, "#c9a24a", "#8a6a2f", "#6f5324") +
        box(x + 7.5, y + 7.5, 15, 7.5, 42, "#8fb0d6", "#5f7fa6", "#4b6a8f", 22),
    ),
  },
  {
    id: "table",
    x: 570,
    y: 100,
    w: 90,
    d: 50,
    build: one(
      (x, y) => x + y + 70,
      (x, y) => {
        const st = (sx, sy) => box(sx, sy, 16, 16, 13, "#5be0ff", "#24445a", "#1b3447", 0);
        return (
          st(x + 10, y - 26) +
          st(x + 62, y - 26) +
          box(x, y, 90, 50, 26, "#6fe3f5", "#24445a", "#1b3447", 22) +
          [
            [4, 4],
            [81, 4],
            [4, 41],
            [81, 41],
          ]
            .map(([dx, dy]) => box(x + dx, y + dy, 5, 5, 22, "#222", "#222", "#222"))
            .join("") +
          `<polyline points="${pts([P(x + 22, y + 10, 26), P(x + 68, y + 10, 26), P(x + 68, y + 40, 26), P(x + 22, y + 40, 26), P(x + 22, y + 10, 26)])}" fill="none" stroke="#ffffffaa" stroke-width="3"/>` +
          pix(P(x + 45, y + 25, 44), "holo") +
          st(x + 10, y + 60) +
          st(x + 62, y + 60)
        );
      },
    ),
  },
  {
    id: "holo",
    x: 690,
    y: 345,
    w: 45,
    d: 45,
    build: one(
      (x, y) => x + y + 45,
      (x, y) => {
        const t = performance.now(),
          [cx, cy] = P(x + 22.5, y + 22.5, 18),
          hy = cy - 60 + Math.round(Math.sin(t / 600) * 2) * 3, // bobbing globe centre
          line = (a, c) => `<polyline points="${pts(a)}" stroke="${c}" stroke-width="3" fill="none"/>`,
          arc = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n)),
          sat = t / 500;
        return (
          box(x, y, 45, 45, 12, "#8798c4", "#4a5578", "#353f60") +
          box(x + 7.5, y + 7.5, 30, 30, 18, "#5be0ff", "#2b6f99", "#245c80", 12) +
          poly([[cx - 15, cy], [cx - 36, hy], [cx + 36, hy], [cx + 15, cy]], "#5be0ff30") + // light beam
          ball(cx, hy, 27, "#cfe9ffcc", "#5be0ff99", "#2b6f9999") +
          [0, 1, 2]
            .map((k) => {
              const w = Math.cos((((t / 2400 + k / 3) % 1) * Math.PI)) * 27; // meridian sweeping across
              return line(arc(8, (s) => [cx - w * Math.sin(s * Math.PI), hy - 27 * Math.cos(s * Math.PI)]), "#ffffff88");
            })
            .join("") +
          line(arc(20, (s) => [cx + 42 * Math.cos(s * 2 * Math.PI), hy + 12 * Math.sin(s * 2 * Math.PI)]), "#7cfc9a99") + // orbit
          `<rect x="${cx + 42 * Math.cos(sat) - 3}" y="${hy + 12 * Math.sin(sat) - 3}" width="9" height="9" fill="#ffd166"/>`
        );
      },
    ),
  },
  {
    id: "sofa",
    x: 500,
    y: 560,
    w: 156,
    d: 120,
    build: one(
      (x, y) => x + y + 88,
      (x, y) => {
        const B = ["#4f86d6", "#2c5594", "#3a68ae"],
          D = ["#3f74c0", "#244a85", "#2f5a9c"];
        return (
          box(x - 6, y, 12, 120, 40, ...B) +
          box(x, y, 56, 8, 28, ...D) +
          box(x, y + 8, 56, 104, 16, ...B) +
          [40, 76]
            .map(
              (o) =>
                `<polyline points="${pts([P(x, y + o, 16), P(x + 56, y + o, 16)])}" stroke="#1f3d78" stroke-width="3"/><polyline points="${pts([P(x - 6, y + o, 40), P(x, y + o, 40)])}" stroke="#1f3d78" stroke-width="3"/>`,
            )
            .join("") +
          box(x + 10, y + 22, 10, 16, 26, "#ffd166", "#c9a24a", "#a8862f", 16) +
          box(x, y + 112, 56, 8, 28, ...D) +
          box(x + 128, y + 40, 28, 34, 10, "#cdd7ea", "#98a5c0", "#7d8aa6") +
          box(x + 136, y + 50, 10, 8, 12, "#7fd3ff", "#2b6f99", "#245c80", 10) +
          pix(P(x + 142, y + 66, 10), "cup")
        );
      },
    ),
  },
  ...[
    ["pot1", 760, 24],
    ["pot2", 26, 760],
    ["pot3", 472.5, 24],
  ].map(([id, x, y]) => ({
    id,
    x,
    y,
    w: 16,
    d: 16,
    build: one(
      (x, y) => x + y + 16,
      (x, y) => pot(x, y),
    ),
  })),
];
let saved = {};
try {
  saved = JSON.parse(localStorage.getItem("layout2") || "{}");
} catch (e) {}
// once: forget pad positions saved before the console existed, so everyone moves to a station
if (!localStorage.getItem("console")) {
  const names = AGENTS.slice(0, SEATS.length).map((a) => a.n);
  for (const k of Object.keys(saved)) if (k.startsWith("imp/") || names.includes(k)) delete saved[k];
  localStorage.setItem("layout2", JSON.stringify(saved));
  localStorage.setItem("console", "1");
}
// once: these two stood where the WORK BAY wall is now
if (!localStorage.getItem("workwall")) {
  delete saved.rack2;
  delete saved.coffee;
  localStorage.setItem("layout2", JSON.stringify(saved));
  localStorage.setItem("workwall", "1");
}
// once: the cooler stood in front of the status board
if (!localStorage.getItem("board")) {
  delete saved.cooler;
  localStorage.setItem("layout2", JSON.stringify(saved));
  localStorage.setItem("board", "1");
}
const place = (it) => {
  if (it.a) {
    it.a.desk = [it.x, it.y];
  }
  const parts = it.build(it.x, it.y);
  it.els = it.els || [];
  parts.forEach(([z, inner], i) => {
    let e = it.els[i];
    if (e) paint(e, inner);
    else e = it.els[i] = layer(z, inner);
    e.style.zIndex = Math.round(z);
  });
};
const mkLbl = (it) => {
  if (it.a) {
    it.lbl = document.createElement("div");
    it.lbl.className = "label";
    it.lbl.textContent = it.a.n + " · " + it.a.role;
    off.append(it.lbl);
    it.a.lbl = it.lbl; // the name tag follows the agent (see frame)
  }
};
// decorations the person deleted stay away until the layout is reset
let removed = [];
try {
  removed = JSON.parse(localStorage.getItem("removed") || "[]");
} catch (e) {}
for (let i = ITEMS.length - 1; i >= 0; i--) if (removed.includes(ITEMS[i].id)) ITEMS.splice(i, 1);
ITEMS.forEach(mkLbl);
ITEMS.forEach((it) => {
  it.x = snap(it.x);
  it.y = snap(it.y);
  it.x0 = it.x;
  it.y0 = it.y;
  if (saved[it.id]) {
    [it.x, it.y] = saved[it.id];
  }
  place(it);
});
// imported agents are remembered per workspace; session and job desks are temporary
const keyOf = (it) => (it.a?.imp ? `imp/${it.a.imp.ws}/${it.a.imp.kind}/${it.a.imp.name}` : it.id);
const save = () => {
  // merged, so the desks of other workspaces (not on screen now) are kept
  ITEMS.filter((it) => !it.a?.remote).forEach((it) => (saved[keyOf(it)] = [it.x, it.y]));
  localStorage.setItem("layout2", JSON.stringify(saved));
};
let edit = false,
  tool = "move",
  drag = null,
  sel = null,
  hover = null;
const hl = layer(99998, "", 1);
hl.style.pointerEvents = "none";
hl.id = "hl"; // stays visible over the 3D canvas (css)
// agents' spots are not furniture, and the console is where they work
const deletable = (it) => !!it && !it.a && it.id != "console";
const drawHl = () => {
  let o = "";
  if (edit && tool == "move")
    o = ITEMS.filter((it) => !it.a).map((it) =>
      poly(
        [P(it.x, it.y), P(it.x + it.w, it.y), P(it.x + it.w, it.y + it.d), P(it.x, it.y + it.d)],
        it == sel ? "#ffd16655" : "#5be0ff22",
        `stroke="${it == sel ? "#ffd166" : "#5be0ff"}" stroke-width="2" stroke-dasharray="6 4"`,
      ),
    ).join("");
  if (edit && tool == "floor")
    for (let i = -1; i <= 11; i++)
      for (let j = -1; j <= 11; j++) {
        const here = has(i, j),
          adj = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(([a, b]) => has(i + a, j + b));
        if (!here && !adj) continue;
        const hv = hover && hover[0] == i && hover[1] == j,
          quad = [P(i * TS, j * TS), P((i + 1) * TS, j * TS), P((i + 1) * TS, (j + 1) * TS), P(i * TS, (j + 1) * TS)];
        o += here
          ? poly(
              quad,
              hv ? (canRemove(i, j) ? "#ff5f6d77" : "#88888866") : "none",
              `stroke="#ffffff33" stroke-width="2"`,
            )
          : poly(quad, hv ? "#7cfc9a99" : "#7cfc9a26", `stroke="#7cfc9a" stroke-width="2" stroke-dasharray="6 4"`);
      }
  hl.innerHTML = o;
  document.getElementById("del").hidden = !(edit && tool == "move" && deletable(sel));
};
const removeSel = () => {
  if (!edit || !deletable(sel)) return;
  sel.els.forEach((e) => e.remove());
  ITEMS.splice(ITEMS.indexOf(sel), 1);
  removed.push(sel.id);
  localStorage.setItem("removed", JSON.stringify(removed));
  sel = drag = null;
  drawHl();
};
const world = (e, lift = 20) => {
  const r = off.getBoundingClientRect(),
    u = ((e.clientX - r.left) / fit.s - OX0) / 0.8,
    v = ((e.clientY - r.top) / fit.s + lift - OY0) / 0.4;
  return [(u + v) / 2, (v - u) / 2];
};
const sameRoom = (it, x, y, m) => {
  const pt = [
    [x - m, y - m],
    [x + it.w + m, y - m],
    [x - m, y + it.d + m],
    [x + it.w + m, y + it.d + m],
  ];
  const g = (a, b) => rid(Math.floor(a / TS), Math.floor(b / TS)),
    k = g(x + it.w / 2, y + it.d / 2);
  return pt.every(([a, b]) => g(a, b) == k);
};
const fitsAt = (it, x, y) =>
  sameRoom(it, x, y, 14) &&
  [
    [x + 0.5, y + 0.5],
    [x + it.w - 0.5, y + 0.5],
    [x + 0.5, y + it.d - 0.5],
    [x + it.w - 0.5, y + it.d - 0.5],
    [x + it.w / 2, y + it.d / 2],
  ].every(([a, b]) => onFloor(a, b));
const canRemove = (i, j) =>
  TILES.size > 1 &&
  !ITEMS.some((it) => {
    const x0 = it.x - (it.id == "sofa" ? 6 : 0);
    return x0 < (i + 1) * TS && it.x + it.w > i * TS && it.y < (j + 1) * TS && it.y + it.d > j * TS;
  });
const canAdd = (i, j) =>
  !has(i, j) &&
  i >= -1 &&
  i <= 11 &&
  j >= -1 &&
  j <= 11 &&
  [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].some(([a, b]) => has(i + a, j + b));
const tilesChanged = () => {
  localStorage.setItem("tiles", JSON.stringify([...TILES]));
  paint(roomEl, roomSVG());
  fit();
  buildRooms();
  AGENTS.forEach((a) => set(a, a.s));
  drawHl();
};
off.addEventListener("mousedown", (e) => {
  if (!edit) return;
  if (tool == "floor") {
    const [px, py] = world(e, 0),
      i = Math.floor(px / TS),
      j = Math.floor(py / TS);
    if (canAdd(i, j)) {
      TILES.add(i + "," + j);
      tilesChanged();
    } else if (has(i, j) && canRemove(i, j)) {
      TILES.delete(i + "," + j);
      tilesChanged();
    }
    return;
  }
  const [px, py] = world(e);
  sel =
    ITEMS.filter((it) => !it.a && px >= it.x - 8 && px <= it.x + it.w + 8 && py >= it.y - 8 && py <= it.y + it.d + 8).sort(
      (a, b) => b.x + b.y - a.x - a.y,
    )[0] || null;
  drag = sel && { ox: px - sel.x, oy: py - sel.y };
  drawHl();
});
addEventListener("mousemove", (e) => {
  if (edit && tool == "floor") {
    const [px, py] = world(e, 0),
      i = Math.floor(px / TS),
      j = Math.floor(py / TS);
    if (!hover || hover[0] != i || hover[1] != j) {
      hover = [i, j];
      drawHl();
    }
    return;
  }
  if (!drag) return;
  const [px, py] = world(e),
    it = sel,
    nx = snap(px - drag.ox),
    ny = snap(py - drag.oy);
  if ((nx != it.x || ny != it.y) && fitsAt(it, nx, ny)) {
    // the stations around the console move with it, as long as they all stay on the floor
    const crew =
        it.id == "console"
          ? ITEMS.filter((o) => o.a && o.x + o.w > it.x - 100 && o.x < it.x + it.w + 100 && o.y + o.d > it.y - 100 && o.y < it.y + it.d + 100)
          : [],
      mx = nx - it.x,
      my = ny - it.y;
    if (!crew.every((o) => fitsAt(o, o.x + mx, o.y + my))) return;
    it.x = nx;
    it.y = ny;
    place(it);
    for (const o of crew) {
      o.x += mx;
      o.y += my;
      place(o);
      if (o.a.s == "work") set(o.a, "work");
    }
    drawHl();
  }
});
addEventListener("mouseup", () => {
  if (drag) {
    drag = null;
    save();
  }
});
ready = true;
AGENTS.forEach((a) => set(a, "idle"));
const projector = ITEMS.find((it) => it.id == "holo");
if (projector) setInterval(() => ITEMS.includes(projector) && place(projector), 200); // animated
const mainConsole = ITEMS.find((it) => it.id == "console");
let consoleLit = false;
setInterval(() => {
  if (off.classList.contains("v3")) return; // the 3D view draws its own screens
  const busy = AGENTS.some((a) => a.seat);
  if (busy || consoleLit) place(mainConsole); // once more after the last one leaves, to switch it off
  consoleLit = busy;
}, 150);
// ---- siren on the COMMAND zone while any agent is waiting for an answer (one overlay for both views) ----
const siren = document.createElementNS("http://www.w3.org/2000/svg", "svg");
{
  const [, x0, y0, x1, y1] = ZONES.find((z) => z[0] == "COMMAND"),
    at = (x, y) => PA(x, y).map(Math.round),
    beacon = ([x, y]) =>
      `<g transform="translate(${x} ${y})"><path class="beam" d="M0-33L-66-57V-21ZM0-33L66-45V-9Z"/><rect x="-12" y="-12" width="24" height="12" fill="#4a5578"/><path class="dome" d="M-9-12V-33H-6V-39H6V-33H9V-12Z"/></g>`;
  siren.id = "siren";
  siren.setAttribute("aria-hidden", "true");
  siren.innerHTML =
    `<polygon points="${[at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)].join(" ")}"/>` + beacon(at(x1, y0)) + beacon(at(x0, y1));
  off.append(siren);
  setInterval(() => siren.classList.toggle("on", AGENTS.some((a) => a.s == "wait")), 200);
}
const bar = (id) => document.getElementById(id);
const toolUI = () => {
  bar("fl").textContent = tool == "floor" ? "🔧 กลับไปย้ายของ" : "▦ วางแผ่นพื้น";
  off.style.cursor = !edit ? "" : tool == "floor" ? "cell" : "grab";
  bar("hint").textContent =
    tool == "floor"
      ? "คลิกช่องเขียวขอบห้องเพื่อต่อพื้น คลิกแผ่นเดิมเพื่อถอด (ต้องไม่มีของวางอยู่)"
      : "คลิกแล้วลากเฟอร์นิเจอร์เพื่อย้าย ย้ายคอนโซลแล้วที่ยืนทำงานจะย้ายตาม";
};
bar("ed").onclick = () => {
  edit = !edit;
  sel = null;
  tool = "move";
  bar("ed").textContent = edit ? "✅ เสร็จสิ้น" : "✏️ จัด Layout";
  bar("rs").hidden = bar("fl").hidden = bar("hint").hidden = !edit;
  toolUI();
  drawHl();
};
bar("del").onclick = removeSel;
addEventListener("keydown", (e) => {
  if ((e.key == "Delete" || e.key == "Backspace") && !e.target.closest("input, textarea, select, dialog")) removeSel();
});
bar("fl").onclick = () => {
  tool = tool == "floor" ? "move" : "floor";
  sel = null;
  toolUI();
  drawHl();
};
// zoom levels are whole art pixels (sharp); 0 = fit the station to the screen
const ZOOMS = 6;
const zoom = (n) => {
  fit.n = n;
  fit();
  bar("zs").value = n;
};
bar("zs").replaceChildren(
  new Option("⛶ พอดีจอ", 0),
  ...Array.from({ length: ZOOMS }, (_, i) => new Option(Math.round((100 * (i + 1)) / (3 * (devicePixelRatio || 1))) + "%", i + 1)),
);
bar("zs").onchange = () => zoom(+bar("zs").value);
bar("zm").onclick = () => zoom(Math.max(1, (fit.n || fit.auto) - 1));
bar("zp").onclick = () => zoom(Math.min(ZOOMS, (fit.n || fit.auto) + 1));
// first free spot ( clear of furniture and the two pads) scanning the floor row by row
const seat = (a, it, s) => {
  [it.x, it.y] = s;
  it.x0 = s[0];
  it.y0 = s[1];
  a.desk = [...s];
  const was = a.imp && saved[keyOf(it)];
  if (was) {
    const [x, y] = was;
    if (fitsAt(it, x, y)) Object.assign(it, { x, y }); // otherwise its room is gone: keep the free spot
  }
  AGENTS.push(a);
  ITEMS.push(it);
  mkLbl(it);
  place(it);
  mkAgent(a);
};
const freeSpot = (it, room) => {
  // a free station at the console comes first
  const station =
    it.a &&
    SEATS.find(
      ([x, y]) =>
        fitsAt(it, x, y) &&
        (room == null || rid(Math.floor((x + it.w / 2) / TS), Math.floor((y + it.d / 2) / TS)) == room) &&
        ITEMS.every((o) => o == it || x + it.w <= o.x || x >= o.x + o.w || y + it.d <= o.y || y >= o.y + o.d),
    );
  if (station) return [...station];
  const zones = ZONES.filter((z) => z[0] != "WORK BAY").map((z) => z.slice(1, 5)),
    doors = wallSegs()
      .filter((w) => w.door)
      .map((w) =>
        w.k == "b"
          ? [w.a0 + 4 * Q, w.pl - 70, w.a0 + 10 * Q, w.pl + 70]
          : [w.pl - 70, w.a0 + 4 * Q, w.pl + 70, w.a0 + 10 * Q],
      );
  const pads = [...zones, ...doors];
  // spread out and outside the other zones first; then closer; then anywhere clear of the doors
  for (const [gap, keep] of [[90, pads], [35, pads], [35, doors]])
    for (let y = -105; y <= 1155; y += 15)
      for (let x = -105; x <= 1155; x += 15) {
        if (!fitsAt(it, x, y) || !sameRoom(it, x, y, 20)) continue;
        if (room != null && rid(Math.floor((x + it.w / 2) / TS), Math.floor((y + it.d / 2) / TS)) != room) continue;
        const a = [x - 5, y - 5, x + it.w + 5, y + it.d + 5];
        if (
          keep.every((p) => a[0] >= p[2] || a[2] <= p[0] || a[1] >= p[3] || a[3] <= p[1]) &&
          ITEMS.every((o) => {
            const m = o.a ? gap : 12;
            return a[0] >= o.x + o.w + m || a[2] <= o.x - m || a[1] >= o.y + o.d + m || a[3] <= o.y - m;
          })
        )
          return [x, y];
      }
};
bar("ad").onclick = () => {
  const b = bar("ad"),
    a = mkExtra(nExtra, bar("sp").value),
    it = mkDesk(a),
    s = nExtra < MAXX && freeSpot(it);
  if (!s) {
    const t = b.textContent;
    b.textContent = nExtra < MAXX ? "⚠️ ไม่มีที่ว่าง ต่อพื้นเพิ่มก่อน" : "⚠️ ครบจำนวนสูงสุดแล้ว";
    setTimeout(() => (b.textContent = t), 2200);
    return;
  }
  seat(a, it, s);
  XS[nExtra] = bar("sp").value;
  localStorage.setItem("extrasp", JSON.stringify(XS));
  nExtra++;
  localStorage.setItem("extra", nExtra);
  save();
  drawHl();
};
// room = 4x4 block of tiles with glass walls and a door, put in the first free slot touching the station
const SLOTS = [
  [8, 0],
  [8, 4],
  [0, 8],
  [4, 8],
  [8, 8],
];
bar("rm").onclick = () => {
  const b = bar("rm"),
    K = [...Array(16).keys()],
    s = SLOTS.find(
      ([a, c]) =>
        K.every((k) => !has(a + (k % 4), c + (k >> 2))) &&
        [0, 1, 2, 3].some((k) => has(a - 1, c + k) || has(a + k, c - 1)),
    );
  if (!s) {
    const t = b.textContent;
    b.textContent = "⚠️ ไม่มีที่ว่างสำหรับห้องใหม่";
    setTimeout(() => (b.textContent = t), 2200);
    return;
  }
  ROOMS.push(s);
  localStorage.setItem("rooms", JSON.stringify(ROOMS));
  K.forEach((k) => TILES.add(s[0] + (k % 4) + "," + (s[1] + (k >> 2))));
  tilesChanged();
};
bar("rs").onclick = () => {
  ROOMS = [];
  localStorage.removeItem("rooms");
  localStorage.removeItem("removed");
  if (nExtra || removed.length) {
    localStorage.removeItem("extra");
    localStorage.removeItem("extrasp");
    localStorage.removeItem("layout2");
    localStorage.removeItem("tiles");
    location.reload();
    return;
  }
  ITEMS.forEach((it) => {
    it.x = it.x0;
    it.y = it.y0;
    place(it);
    if (it.a && it.a.s == "work") set(it.a, "work");
  });
  localStorage.removeItem("layout2");
  saved = {};
  TILES = DEFAULT_TILES();
  localStorage.removeItem("tiles");
  paint(roomEl, roomSVG());
  fit();
  buildRooms();
  AGENTS.forEach((a) => set(a, a.s));
  drawHl();
};
function set(a, s) {
  const S = STATES[s];
  [a.tx, a.ty] = S.at(a);
  a.path = ready ? findPath(a.x, a.y, a.tx, a.ty) : [];
  a.s = s;
  a.el.querySelector(".bubble").textContent = S.t;
  a.el.querySelector(".dot").style.background = S.c;
}
function tick() {
  AGENTS.forEach((a) => {
    if (!a.remote && !a.imp && !a.hold && Math.random() < 0.5) set(a, Object.keys(STATES)[(Math.random() * Object.keys(STATES).length) | 0]);
  });
}
let last = performance.now();
(function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  AGENTS.forEach((a) => {
    while (a.path.length && Math.hypot(a.path[0][0] - a.x, a.path[0][1] - a.y) < 2) {
      [a.x, a.y] = a.path.shift();
    }
    const T = a.path[0],
      walking = !!T,
      dx = walking ? T[0] - a.x : 0,
      dy = walking ? T[1] - a.y : 0,
      d = Math.hypot(dx, dy);
    if (walking) {
      const k = Math.min(80 * dt, d) / d;
      a.x += dx * k;
      a.y += dy * k;
      if (Math.abs(dx - dy) > 1) a.dir = dx - dy > 0 ? 1 : -1;
    }
    const [sx, sy] = PA(a.x, a.y);
    a.seat = a.s == "work" && !walking;
    if (a.seat) a.dir = 1;
    a.el.classList.toggle("walk", walking);
    a.el.classList.toggle("typing", a.seat);
    a.flip.style.transform = `scaleX(${a.dir})`;
    a.el.style.left = Math.round((sx - 27) / 3) * 3 + "px";
    a.el.style.top = Math.round((sy - 75 - a.lift) / 3) * 3 + "px";
    a.el.style.zIndex = Math.round(a.x + a.y + 1);
    if (a.lbl) Object.assign(a.lbl.style, { left: sx + "px", top: sy + 4 + "px", zIndex: Math.round(a.x + a.y + 2) });
  });
  requestAnimationFrame(frame);
})(last);
