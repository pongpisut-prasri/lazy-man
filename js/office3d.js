// ---- optional 3D view of the office: a canvas under the DOM that mirrors TILES / ROOMS / ITEMS / AGENTS ----
// The camera matches the pixel projection (PA/P), so labels, bubbles, clicks, layout editing and zoom work unchanged.
(() => {
  const btn = bar("view3d"),
    K = 0.8 * Math.SQRT2; // office pixels per projected world unit
  let on = false,
    gl = null,
    loading = null;

  const load = () =>
    (loading ||= new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "js/vendor-three.js";
      s.onload = ok;
      s.onerror = () => {
        loading = null;
        s.remove();
        no(new Error("โหลด three.js ไม่ได้"));
      };
      document.body.append(s);
    }));

  function create() {
    const cv = document.createElement("canvas");
    cv.id = "c3";
    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.75;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new THREE.RoomEnvironment(), 0.04).texture;

    const camera = new THREE.OrthographicCamera(-1200 / K, 1200 / K, 675 / K, -675 / K, 1, 6000),
      mid = (675 - OY0) / 0.8, // floor point shown at the centre of #office
      target = new THREE.Vector3(mid, 0, mid);
    camera.position.set(1, Math.SQRT2 * Math.tan(Math.PI / 6), 1).normalize().multiplyScalar(2500).add(target);
    camera.lookAt(target);

    const sun = new THREE.DirectionalLight("#dce6ff", 0.8);
    sun.position.set(target.x + 250, 800, target.z + 450);
    sun.target.position.copy(target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0005;
    Object.assign(sun.shadow.camera, { left: -1100, right: 1100, top: 1100, bottom: -1100, near: 1, far: 2500 });
    scene.add(new THREE.HemisphereLight("#7f9cff", "#12061f", 0.3), sun, sun.target);

    const bg = document.createElement("canvas");
    bg.width = 2400;
    bg.height = 1350;
    const g = bg.getContext("2d");
    g.fillStyle = "#0b0e22";
    g.fillRect(0, 0, 2400, 1350);
    for (let n = 0; n < 600; n++) {
      g.fillStyle = `rgba(215,230,255,${0.25 + ((n * 37) % 70) / 100})`;
      g.beginPath();
      g.arc((n * 977 + n * n * 13) % 2400, (n * 613 + n * n * 7) % 1350, 0.6 + (n % 5) * 0.35, 0, 7);
      g.fill();
    }
    for (const [x, y, r, color] of [
      [350, 300, 600, "124,77,255"],
      [1950, 250, 520, "34,180,255"],
      [1300, 1200, 700, "200,60,170"],
    ]) {
      const n = g.createRadialGradient(x, y, 0, x, y, r); // nebula clouds
      n.addColorStop(0, `rgba(${color},.3)`);
      n.addColorStop(1, `rgba(${color},0)`);
      g.fillStyle = n;
      g.fillRect(0, 0, 2400, 1350);
    }
    g.save();
    g.translate(1650, 150);
    g.rotate(0.35);
    for (let n = 0; n < 2200; n++) {
      // galaxy band
      const u = ((n * 733) % 1800) - 900,
        v = ((((n * 397) % 211) - 105) * ((n * 61) % 97)) / 97;
      g.fillStyle = `rgba(${n % 3 ? "190,200,255" : "255,200,235"},${0.15 + (n % 7) / 14})`;
      g.fillRect(u, v, 1 + (n % 4 == 0), 1 + (n % 4 == 0));
    }
    g.restore();
    for (let n = 0; n < 28; n++) {
      const x = (n * 887 + 130) % 2400,
        y = (n * 431 + 70) % 1350,
        r = 6 + (n % 4) * 3;
      g.fillStyle = "#dff0ff";
      g.fillRect(x - r, y - 0.8, r * 2, 1.6);
      g.fillRect(x - 0.8, y - r, 1.6, r * 2);
    }
    scene.background = new THREE.CanvasTexture(bg);
    scene.background.encoding = THREE.sRGBEncoding;

    const rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType }),
      composer = new THREE.EffectComposer(renderer, rt),
      bloom = new THREE.UnrealBloomPass(new THREE.Vector2(1200, 675), 0.6, 0.5, 0.8);
    bloom.basic.toneMapped = false;
    composer.addPass(new THREE.RenderPass(scene, camera));
    composer.addPass(bloom);

    // ---- shapes ----
    const cache = new Map();
    const mat = (color, roughness = 0.45, metalness = 0.4, extra) => {
      const key = [color, roughness, metalness, JSON.stringify(extra)].join();
      if (!cache.has(key))
        cache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.35, ...extra }));
      return cache.get(key);
    };
    const glow = (color) => mat("#000000", 1, 0, { emissive: color, emissiveIntensity: 1.3 }),
      glass = () => mat("#9fd8ff", 0.05, 0.1, { transparent: true, opacity: 0.2 });
    const add = (to, geo, m, x = 0, y = 0, z = 0) => {
      const o = geo.type == "WireframeGeometry" ? new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: m.emissive })) : new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.castShadow = o.isMesh && !m.transparent && !(m.emissiveIntensity > 1);
      o.receiveShadow = !m.transparent;
      to.add(o);
      return o;
    };
    const geos = new Map(); // shapes are shared, so nothing has to be disposed on rebuild
    const geo = (key, make) => geos.get(key) || geos.set(key, make()).get(key);
    // rounded box from its footprint corner (same convention as the 2D box()), bottom at z0
    const box = (to, x, y, w, d, h, m, z0 = 0, r = 2) =>
      add(
        to,
        geo(`b${w},${d},${h},${r}`, () => new THREE.RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2))),
        m,
        x + w / 2,
        z0 + h / 2,
        y + d / 2,
      );
    const ball = (to, r, m, x, y, z) => add(to, geo("s" + r, () => new THREE.SphereGeometry(r, 20, 14)), m, x, y, z);
    const cap = (to, r, l, m, x, y, z) =>
      add(to, geo(`c${r},${l}`, () => new THREE.CapsuleGeometry(r, l, 5, 14)), m, x, y, z);
    const cyl = (to, a, b, h, m, x, y, z) =>
      add(to, geo(`y${a},${b},${h}`, () => new THREE.CylinderGeometry(a, b, h, 24)), m, x, y, z);

    // ---- high-tech effects: wall holograms, floor energy pulses, pad rings, drones ----
    const hud = (w, h) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      return { g: c.getContext("2d"), tex, m };
    };
    const screens = [hud(320, 208), hud(320, 208), hud(320, 208)],
      ringArt = hud(256, 256);
    const drawScreens = (t) => {
      screens.forEach(({ g, tex }, n) => {
        const color = ["#38e1ff", "#a6f56a", "#c792ff"][n];
        g.clearRect(0, 0, 320, 208);
        g.fillStyle = color + "2e";
        g.fillRect(0, 0, 320, 208);
        g.strokeStyle = g.fillStyle = color;
        g.lineWidth = 4;
        g.strokeRect(2, 2, 316, 204);
        g.fillRect(14, 14, 110, 10);
        if (n == 0) {
          // live graph
          g.beginPath();
          for (let x = 14; x <= 306; x += 12)
            g.lineTo(x, 120 + Math.sin(x / 31 + t * 2) * 34 + Math.sin(x / 11 - t * 3) * 14);
          g.stroke();
          for (let x = 14, k = 0; x < 300; x += 22, k++) g.fillRect(x, 194, 12, -10 - Math.abs(Math.sin(t + k)) * 26);
        } else if (n == 1) {
          // radar with a sweep
          for (const r of [30, 55, 80]) {
            g.beginPath();
            g.arc(160, 114, r, 0, 7);
            g.stroke();
          }
          g.beginPath();
          g.moveTo(160, 114);
          g.arc(160, 114, 80, t * 2, t * 2 + 0.6);
          g.fill();
          for (let k = 0; k < 4; k++) g.fillRect(120 + ((k * 47) % 90), 80 + ((k * 31) % 70), 7, 7);
        } else {
          // scrolling data
          const step = Math.floor(t * 4);
          for (let row = 0; row < 8; row++)
            g.fillRect(14, 40 + row * 20, 40 + (((row + step) * 73) % 250), 8);
        }
        tex.needsUpdate = true;
      });
    };
    {
      const { g, tex } = ringArt;
      g.strokeStyle = "#8ff2ff";
      for (const [r, w, parts] of [[120, 4, 3], [102, 10, 12], [78, 3, 2]]) {
        g.lineWidth = w;
        for (let k = 0; k < parts; k++) {
          g.beginPath();
          g.arc(128, 128, r, (k / parts) * 6.283, ((k + 0.65) / parts) * 6.283);
          g.stroke();
        }
      }
      tex.needsUpdate = true;
    }
    const plane = (to, w, h, m, x, y, z) => add(to, geo(`p${w},${h}`, () => new THREE.PlaneGeometry(w, h)), m, x, y, z);
    // ---- status board on the left wall of the WORK BAY: live counts and who is doing what ----
    const board = { ...hud(1000, 420), sig: "" };
    // two panels long (tiles j = 3 and 4), only while that wall exists
    const hasBoard = () => [3, 4].every((j) => has(0, j) && !has(-1, j));
    const drawBoard = () => {
      const count = [
          ["ทำงาน", "#c792ff", AGENTS.filter((a) => a.s == "work").length],
          ["รอคุณ", "#ffd166", AGENTS.filter((a) => a.s == "wait").length],
          ["เสร็จ รอดู", "#7cfc9a", AGENTS.filter((a) => a.s == "dock").length],
        ],
        busy = AGENTS.filter((a) => a.s != "idle")
          // whoever needs you comes first
          .sort((a, b) => (b.s == "wait") - (a.s == "wait") || (b.s == "work") - (a.s == "work"))
          .map((a) => [a.n, a.el.querySelector(".bubble").textContent, STATES[a.s].c]),
        sig = JSON.stringify([count, busy]);
      if (sig == board.sig) return;
      board.sig = sig;
      const g = board.g;
      g.clearRect(0, 0, 1000, 420);
      g.fillStyle = "#06101f";
      g.fillRect(0, 0, 1000, 420);
      g.strokeStyle = "#38e1ff";
      g.lineWidth = 10;
      g.strokeRect(5, 5, 990, 410);
      g.textAlign = "center";
      count.forEach(([label, color, n], k) => {
        const x = 20 + k * 325;
        g.fillStyle = color + "2e";
        g.fillRect(x, 20, 310, 170);
        g.fillStyle = color;
        g.font = "700 110px 'Chakra Petch', sans-serif";
        g.fillText(n, x + 155, 120);
        g.font = "700 48px 'Chakra Petch', sans-serif";
        g.fillText(label, x + 155, 175);
      });
      g.textAlign = "left";
      g.font = "700 52px 'Chakra Petch', sans-serif";
      const rows = busy.length > 3 ? busy.slice(0, 2) : busy;
      rows.forEach(([name, text, color], k) => {
        const y = 255 + k * 68;
        g.fillStyle = color;
        g.fillRect(30, y - 34, 30, 30);
        g.fillStyle = "#e8f4ff";
        g.fillText(name, 80, y, 370);
        g.fillStyle = color;
        g.fillText(text, 480, y, 500);
      });
      g.fillStyle = "#8fa0c8";
      if (!busy.length) g.fillText("ทุกคนว่าง", 30, 280);
      else if (busy.length > rows.length) g.fillText("+ อีก " + (busy.length - rows.length) + " ตัว", 80, 391);
      board.tex.needsUpdate = true;
    };
    const effects = (g) => {
      const pulses = [],
        rings = [];
      tileList().forEach(([i, j], n) => {
        const x = i * TS,
          y = j * TS;
        // holograms float in front of the solid wall panels
        if (!has(i, j - 1) && i % 4 == 2 && !(j == 0 && i < 4)) plane(g, 82, 54, screens[i % 3].m, x + TS / 2, 84, y + 7);
        if (!has(i - 1, j) && j % 4 == 2) plane(g, 82, 54, screens[(j + 1) % 3].m, x + 7, 84, y + TS / 2).rotation.y = Math.PI / 2;
        if (n % 5 == 0) {
          const along = n % 2 == 0;
          const o = box(g, x, y, along ? 22 : 2.5, along ? 2.5 : 22, 1, glow(n % 3 ? "#38e1ff" : "#c792ff"), 0.2, 0.4);
          pulses.push({ o, x, y, along, phase: (n * 0.37) % 1 });
        }
      });
      for (const [x, y, size] of [[615, 645, 190], [615, 145, 170], [427.5, 397.5, 110]])
        if (onFloor(x, y)) {
          const o = plane(g, size, size, ringArt.m, x, 2.4, y);
          o.rotation.x = -Math.PI / 2;
          rings.push(o);
        }
      // lights running along the walkways
      for (let k = 0; k < 11; k++) {
        const along = k >= 8,
          x = along ? (k - 8) * TS + 30 : 419,
          y = along ? 584 : k * TS + 15;
        if (!onFloor(x, y)) continue;
        const o = box(g, x, y, along ? 22 : 3, along ? 3 : 22, 1, glow("#9fb8ff"), 1.4, 0.4);
        pulses.push({ o, x, y, along, phase: (k * 0.21) % 1 });
      }
      g.userData = { pulses, rings };
    };
    const drones = [0, 1, 2].map((k) => {
      const d = new THREE.Group(),
        color = ["#38e1ff", "#a6f56a", "#c792ff"][k];
      ball(d, 9, mat("#cdd7ee", 0.2, 0.85), 0, 0, 0);
      ball(d, 3.5, glow(color), 5, -1, 5);
      add(d, geo("droneRing", () => new THREE.TorusGeometry(15, 1.2, 8, 36)), glow(color)).rotation.x = Math.PI / 2;
      add(
        d,
        geo("beam", () => new THREE.ConeGeometry(20, 80, 24, 1, true)),
        mat("#000000", 1, 0, { emissive: color, emissiveIntensity: 0.5, transparent: true, opacity: 0.12, depthWrite: false }),
        0,
        -44,
        0,
      );
      scene.add(d);
      return d;
    });
    let drawn = -1;
    const tech = (s) => {
      if (s - drawn > 0.15 || s < drawn) drawScreens((drawn = s));
      const { pulses, rings } = shell.userData;
      for (const p of pulses) {
        const k = ((s * 0.45 + p.phase) % 1) * (TS - 22);
        p.o.position.x = p.x + (p.along ? k + 11 : 1.2);
        p.o.position.z = p.y + (p.along ? 1.2 : k + 11);
      }
      rings.forEach((o, i) => (o.rotation.z = s * (i % 2 ? -0.5 : 0.35)));
      // drones patrol an ellipse over the middle of whatever floor exists
      const tl = tileList(),
        mid = (k) => (tl.reduce((sum, t) => sum + t[k], 0) / tl.length + 0.5) * TS;
      drones.forEach((d, k) => {
        const a = s * 0.25 + (k * Math.PI * 2) / 3;
        d.position.set(mid(0) + Math.cos(a) * 270, 118 + Math.sin(s * 2 + k) * 6, mid(1) + Math.sin(a) * 210);
        d.rotation.y = -a;
      });
    };

    // ---- outer space around the station, placed in the empty corners of the view ----
    const viewDir = camera.getWorldDirection(new THREE.Vector3()),
      toWorld = (o, px, py) => o.position.set(px / 1200 - 1, 1 - py / 675, 0.5).unproject(camera).addScaledVector(viewDir, 900);
    const skin = (paint) => {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 256;
      paint(c.getContext("2d"));
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, metalness: 0, envMapIntensity: 0.25 });
    };
    const spots = (g, n, color, r) => {
      g.fillStyle = color;
      for (let i = 0; i < n; i++) {
        g.beginPath();
        g.ellipse((i * 197) % 512, 30 + ((i * 89) % 196), r + ((i * 13) % r), r * 0.6 + ((i * 7) % r) / 2, i, 0, 7);
        g.fill();
      }
    };
    const sky = (m, r, x = 0, y = 0, z = 0, to = scene) => {
      const o = add(to, geo("sky" + r, () => new THREE.SphereGeometry(r, 48, 32)), m, x, y, z);
      o.castShadow = o.receiveShadow = false;
      return o;
    };
    const planet = sky(
        skin((g) => {
          g.fillStyle = "#1f5fc4";
          g.fillRect(0, 0, 512, 256);
          spots(g, 26, "#2f9a6a", 24);
          spots(g, 40, "#ffffff66", 14);
        }),
        110,
      ),
      halo = sky(
        new THREE.MeshBasicMaterial({ color: "#3aa8ff", transparent: true, opacity: 0.16, side: THREE.BackSide, depthWrite: false }),
        124,
      ),
      moon = sky(
        skin((g) => {
          g.fillStyle = "#c4c9d8";
          g.fillRect(0, 0, 512, 256);
          spots(g, 45, "#8d93a8", 10);
        }),
        42,
      ),
      giant = sky(
        skin((g) => {
          ["#c9764a", "#e8b47a", "#a8583c", "#f0cf9a"].forEach((c, k) => {
            g.fillStyle = c;
            for (let y = k * 16; y < 256; y += 64) g.fillRect(0, y, 512, 17);
          });
        }),
        52,
      );
    const rings = add(giant, geo("saturn", () => new THREE.TorusGeometry(84, 9, 2, 64)), mat("#d8c4a0", 0.8, 0.1));
    rings.rotation.x = Math.PI / 2.4;
    rings.scale.z = 0.1;
    rings.castShadow = false;

    const astronaut = new THREE.Group(),
      suit = mat("#e8eef7", 0.5, 0.2);
    cap(astronaut, 13, 14, suit, 0, 0, 0);
    ball(astronaut, 15, suit, 0, 28, 0);
    ball(astronaut, 10, mat("#f0a030", 0.05, 0.9), 0, 28, 9);
    box(astronaut, -10, -20, 20, 10, 26, mat("#9aa8cc", 0.4, 0.6), -8, 4);
    for (const side of [-1, 1]) {
      cap(astronaut, 5, 16, suit, side * 18, 6, 0).rotation.z = side * 1.1;
      cap(astronaut, 6, 18, suit, side * 8, -24, 0).rotation.z = side * 0.3;
    }
    const satellite = new THREE.Group();
    box(satellite, -12, -10, 24, 20, 20, mat("#e8b84a", 0.3, 0.8), -10);
    for (const x of [-62, 20]) box(satellite, x, -12, 42, 24, 2, mat("#2f68c0", 0.2, 0.7), -1, 0.5);
    ball(satellite, 3, glow("#ff5f6d"), 0, 16, 0);
    const comet = new THREE.Group(),
      tail = box(comet, -90, -1, 90, 2, 2, glow("#8fb8ff"), -1, 0.5);
    ball(comet, 3.5, glow("#ffffff"), 0, 0, 0);
    comet.lookAt(camera.position);
    comet.rotateZ(-0.35);
    for (const o of [astronaut, satellite, comet]) {
      o.traverse((c) => (c.castShadow = false));
      scene.add(o);
    }
    const space = (s) => {
      const [x0, y0, x1, y1] = bounds(),
        w = x1 - x0,
        h = y1 - y0;
      toWorld(planet, x1 - w * 0.1, y1 - h * 0.1);
      halo.position.copy(planet.position);
      planet.rotation.y = s * 0.05;
      toWorld(moon, x0 + w * 0.2, y0 + h * 0.13);
      moon.rotation.y = -s * 0.03;
      toWorld(giant, x0 + w * 0.06, y1 - h * 0.09);
      giant.rotation.y = s * 0.08;
      toWorld(astronaut, x0 + w * 0.25 + Math.sin(s * 0.2) * 45, y1 - h * 0.12 + Math.sin(s * 0.5) * 22);
      astronaut.rotation.set(0.2, Math.PI / 4 + Math.sin(s * 0.3) * 0.5, Math.sin(s * 0.25) * 0.5);
      toWorld(satellite, x1 - w * 0.17 + Math.sin(s * 0.12) * 110, y0 + h * 0.14 + Math.cos(s * 0.12) * 35);
      satellite.rotation.set(0.5, s * 0.15, 0.25);
      const k = (s % 7) / 1.3; // one shooting star every 7 s
      comet.visible = k < 1;
      if (comet.visible) toWorld(comet, x0 + w * (0.55 - k * 0.45), y0 + h * (0.02 + k * 0.22));
      tail.scale.x = 1 - k * 0.3;
    };
    // solar wings and antenna, like the pixel view; a wing shows only while nothing is built behind that wall
    const exterior = (g) => {
      const cell = mat("#2f68c0", 0.2, 0.7, { emissive: "#0d2a66" }),
        frame = mat("#cdd7ea", 0.3, 0.8);
      for (const left of [false, true]) {
        if (![2, 3, 4].every((i) => (left ? has(0, i) && !has(-1, i) && !has(-2, i) : has(i, 0) && !has(i, -1) && !has(i, -2))))
          continue;
        const w = (u, v, wd, dp, h, m, z0) => (left ? box(g, -v - dp, u, dp, wd, h, m, z0, 0.8) : box(g, u, -v - dp, wd, dp, h, m, z0, 0.8));
        w(376, 0, 8, 228, 8, frame, 140);
        for (const u0 of [290, 390])
          for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) w(u0 + i * 20 + 1, 78 + j * 25 + 1, 18, 23, 3, cell, 145);
      }
      const c = tileList().find(([i, j]) => !has(i - 1, j) && !has(i, j - 1));
      if (c) {
        const x = c[0] * TS + 6,
          y = c[1] * TS + 6;
        box(g, x - 3, y - 3, 6, 6, 60, frame, 150);
        cyl(g, 22, 4, 9, frame, x, 214, y);
        ball(g, 4, glow("#ff5f6d"), x, 222, y);
      }
    };

    // two spacesuits on a rail: helmet with a gold visor above the hanging suit
    const suitRack = (g, left, x, y) => {
      const p = new THREE.Group(),
        white = mat("#e8eef7", 0.55, 0.15),
        metal = mat("#8fa0c8", 0.3, 0.85),
        gold = mat("#ffb52e", 0.08, 0.95),
        dark = mat("#4a5578", 0.5, 0.6);
      box(p, -40, 2, 80, 3, 3, metal, 101, 1); // rail
      box(p, -40, 0, 80, 14, 3, dark, 8, 1); // boot shelf
      [-20, 20].forEach((u, n) => {
        const stripe = mat(n ? "#3a8fe0" : "#f0762e", 0.5, 0.3);
        box(p, u - 1, 2, 2, 3, 8, metal, 93, 0.5); // hanger
        ball(p, 10, white, u, 86, 9);
        ball(p, 7, gold, u, 85.5, 13.5);
        add(p, geo("collar", () => new THREE.TorusGeometry(7, 1.8, 8, 28)), metal, u, 75.5, 9).rotation.x = Math.PI / 2;
        box(p, u - 11, 2, 22, 13, 28, white, 46, 5); // torso
        box(p, u - 6, 14, 12, 2, 9, dark, 58, 1); // chest panel
        box(p, u - 4, 15.8, 3, 0.6, 3, glow("#7cfc9a"), 62, 0.2);
        box(p, u + 1, 15.8, 3, 0.6, 3, glow("#ff5f6d"), 62, 0.2);
        box(p, u - 11.5, 1.5, 23, 14, 4, stripe, 46, 1.5); // belt
        for (const side of [-1, 1]) {
          cap(p, 4.2, 18, white, u + side * 14, 58, 8).rotation.z = side * 0.14;
          ball(p, 4, dark, u + side * 16, 44, 8);
          cap(p, 4.8, 22, white, u + side * 5.5, 31, 8);
          box(p, u + side * 5.5 - 5, 2, 10, 13, 7, dark, 11, 2.5); // boot
        }
      });
      p.position.set(left ? x : x + TS / 2 + 4, 0, left ? y + TS / 2 + 4 : y);
      if (left) {
        p.rotation.y = Math.PI / 2;
      }
      g.add(p);
    };

    // ---- floor, walls, pads ----
    // ---- the WORK BAY dressed as a station module ----
    // its glass wall: armoured panels, ribbed posts, and airlock frames around the doors
    const bulkhead = (w, s) => {
      const hull = mat("#7d8bb5", 0.35, 0.85),
        deep = mat("#2b3356", 0.4, 0.7);
      for (const [from, len] of s.door ? [[0, 4 * Q], [10 * Q, 4 * Q]] : [[0, TS]]) {
        const u = s.a0 + from;
        w(u, len, 20, deep, 0, 7);
        w(u + 4, len - 8, 12, hull, 4, 9);
        w(u + 6, len - 12, 2, glow("#38d8ff"), 15, 9.6);
        w(u, len, 34, glass(), 20, 2);
        w(u, len, 5, hull, 54, 7);
      }
      for (const u of [s.a0, s.a0 + TS - 4]) {
        w(u, 4, 62, hull, 0, 10);
        w(u, 4, 3, glow("#ffc94d"), 62, 10);
      }
      if (!s.door) return;
      for (const u of [s.a0 + 4 * Q - 9, s.a0 + 10 * Q]) {
        w(u, 9, 82, hull, 0, 12);
        for (let n = 0; n < 5; n++) w(u + 1, 7, 4, mat(n % 2 ? "#1d2030" : "#e8b84a", 0.6, 0.2), 6 + n * 4, 13);
        w(u + 3.5, 2, 34, glow("#8fe8ff"), 34, 13);
      }
      w(s.a0 + 4 * Q - 9, 6 * Q + 18, 10, hull, 82, 12);
      w(s.a0 + 6 * Q, 2 * Q, 4, glow("#7cfc9a"), 85, 13);
    };
    // plated floor, door thresholds and pipe runs on the two station walls behind it
    const bayDeck = (g) => {
      const seam = mat("#101735", 0.5, 0.6),
        rivet = mat("#8fa0c8", 0.3, 0.85);
      for (const [i, j] of tileList()) {
        if (i > 3 || j > 5) continue;
        const x = i * TS,
          y = j * TS;
        box(g, x + 3, y + 3, TS - 6, 2, 0.6, seam, 1, 0.2);
        box(g, x + 3, y + 3, 2, TS - 6, 0.6, seam, 1, 0.2);
        for (const [u, v] of [[10, 10], [TS - 10, 10], [10, TS - 10], [TS - 10, TS - 10]]) cyl(g, 2, 2, 1, rivet, x + u, 1.6, y + v);
        for (const left of [false, true]) {
          if (left ? has(i - 1, j) : has(i, j - 1)) continue;
          const w = (u, v, wd, dp, h, m, z0) =>
            left ? box(g, x + v, y + u, dp, wd, h, m, z0, 2) : box(g, x + u, y + v, wd, dp, h, m, z0, 2);
          w(0, 1, TS, 6, 6, rivet, 122);
          w(0, 1, TS, 4, 4, mat("#e8804a", 0.45, 0.5), 132);
          w(20, 0, 8, 9, 20, seam, 118);
          w(22, 8, 4, 2, 4, glow((i + j) % 2 ? "#7cfc9a" : "#ff5f6d"), 126);
        }
      }
      for (const [x, y, wide] of [[4 * TS - 22, TS + 30, false], [4 * TS - 22, 3 * TS + 30, false], [TS + 30, 6 * TS - 22, true]])
        for (let n = 0; n < 6; n++)
          if (onFloor(x, y))
            box(g, wide ? x + n * 7.5 : x, wide ? y : y + n * 7.5, wide ? 7.5 : 18, wide ? 18 : 7.5, 0.8, mat(n % 2 ? "#1d2030" : "#e8b84a", 0.6, 0.2), 1.2, 0.2);
    };

    // server cabinets filling one panel of a back wall, in place of its window
    const serverBank = (g, x, y) => {
      box(g, x + 5, y - 8, TS - 5, 8, 100, mat("#2b3356", 0.4, 0.7), 40);
      for (let n = 0; n < 4; n++) {
        const u = x + 6 + n * 25;
        box(g, u, y - 6, 23, 18, 112, mat("#333d68", 0.35, 0.75), 0, 2);
        for (let k = 0; k < 6; k++) {
          box(g, u + 3, y + 11.6, 17, 1, 12, mat("#0b0e1a", 0.2, 0.6), 12 + k * 16, 0.3);
          box(g, u + 5, y + 12.4, 7, 0.6, 2.5, glow(["#7cfc9a", "#5be0ff", "#ffd166", "#ff5f6d"][(k + n) % 4]), 17 + k * 16, 0.2);
          box(g, u + 15, y + 12.4, 2.5, 0.6, 2.5, glow("#8fe8ff"), 17 + k * 16, 0.2);
        }
      }
    };

    // ---- rocket launch console under the status board (which serves as its mission screen) ----
    const launchConsole = (g) => {
      const hull = mat("#7d8bb5", 0.35, 0.85),
        deck = mat("#1c2444", 0.4, 0.7),
        steelM = mat("#c4cfe8", 0.25, 0.9),
        red = mat("#ff4d5e", 0.35, 0.2, { emissive: "#c81e32", emissiveIntensity: 0.9 }),
        amber = mat("#e8b84a", 0.5, 0.4);
      box(g, 3, 322, 34, 196, 20, hull, 0, 4);
      box(g, 2, 316, 44, 208, 4, deck, 20, 2);
      box(g, 45, 320, 1.5, 200, 2, glow("#38d8ff"), 21, 0.4);
      // instrument riser with lit gauges, facing the pilots
      box(g, 2, 322, 9, 196, 9, hull, 24, 2);
      for (let n = 0; n < 16; n++)
        box(g, 11, 327 + n * 12, 0.8, 8, 5, glow(["#38d8ff", "#a6f56a", "#ffd166", "#c792ff"][(n * 7) % 4]), 26, 0.3);
      // rows of toggle switches
      for (const y0 of [380, 448])
        for (let r = 0; r < 3; r++)
          for (let c = 0; c < 5; c++) {
            box(g, 17 + r * 8, y0 + c * 6, 3, 3, 3, steelM, 24, 0.8);
            box(g, 21 + r * 8, y0 + c * 6 + 0.5, 1.6, 1.6, 0.8, glow((r + c) % 3 ? "#7cfc9a" : "#ff5f6d"), 24, 0.3);
          }
      // throttle levers
      for (const y of [346, 358, 370]) {
        box(g, 16, y - 2, 24, 4, 1, mat("#05070f", 0.6, 0.2), 24, 0.3);
        cyl(g, 1.3, 1.6, 14, steelM, 27, 31, y);
        ball(g, 3.6, y == 358 ? amber : red, 27, 39, y);
      }
      // the big launch button in its hazard ring, under a glass guard
      cyl(g, 14, 15, 3, amber, 27, 25.5, 427);
      cyl(g, 11, 11, 1, mat("#1d2030", 0.6, 0.2), 27, 27.5, 427);
      cyl(g, 7, 8, 5, red, 27, 29.5, 427);
      ball(g, 11, glass(), 27, 29, 427);
      // joystick and tracking scope
      cyl(g, 5, 6, 3, deck, 30, 25.5, 488);
      cyl(g, 1.6, 2, 14, steelM, 30, 33, 488);
      ball(g, 4, mat("#1d2030", 0.4, 0.5), 30, 41, 488);
      for (const r of [5, 10])
        add(g, geo("scope" + r, () => new THREE.TorusGeometry(r, 0.7, 8, 40)), glow("#7cfc9a"), 27, 24.8, 508).rotation.x = Math.PI / 2;
      // a model rocket on the end of the desk
      cyl(g, 5, 5, 24, mat("#eef3ff", 0.35, 0.2), 16, 45, 328);
      cyl(g, 0.3, 5, 11, red, 16, 62.5, 328);
      for (const [dx, dy] of [[5, 0], [-5, 0], [0, 5], [0, -5]]) box(g, 16 + dx - 1.5, 328 + dy - 1.5, 3, 3, 9, red, 33, 0.6);
      ball(g, 2.4, glow("#8fe8ff"), 20.5, 49, 328);
      // two pilot seats
      for (const y of [362, 462]) {
        cyl(g, 3, 6, 13, deck, 58, 6.5, y + 12);
        box(g, 50, y, 19, 24, 5, mat("#39508c", 0.7, 0.2), 13, 3);
        box(g, 66, y + 1, 5, 22, 21, mat("#39508c", 0.7, 0.2), 17, 2.5);
        box(g, 71, y + 5, 0.8, 14, 3, glow("#ffc94d"), 32, 0.3);
      }
    };

    const station = () => {
      const g = new THREE.Group(),
        strip = glow("#38d8ff"),
        wall = mat("#53618e", 0.35, 0.7),
        trim = mat("#8fa0c8", 0.3, 0.8);
      for (const [i, j] of tileList()) {
        const x = i * TS,
          y = j * TS,
          r = rid(i, j),
          color = (r ? RP[(r - 1) % 4] : ["#161d38", "#111730"])[(i + j) & 1 ? 1 : 0];
        box(g, x + 0.6, y + 0.6, TS - 1.2, TS - 1.2, HULL, mat(color, 0.4, 0.55), -HULL, 2.5);
        if ((i + j) % 3 == 0) box(g, x + TS / 2 - 12, y + TS - 20, 24, 5, 1, strip, -0.3, 0.4);
        if (!has(i, j + 1)) box(g, x, y + TS - 0.5, TS, 2, 3, strip, -20, 0.5);
        if (!has(i + 1, j)) box(g, x + TS - 0.5, y, 2, TS, 3, strip, -20, 0.5);
        for (const left of [false, true]) {
          if (left ? has(i - 1, j) : has(i, j - 1)) continue;
          // u runs along the wall, v is its depth behind the floor edge
          const w = (u, v, wd, dp, h, m, z0) =>
            left ? box(g, x + v, y + u, dp, wd, h, m, z0) : box(g, x + u, y + v, wd, dp, h, m, z0);
          const k = left ? j : i;
          w(0, -8, TS, 8, 40, wall, 0);
          w(0, -8, TS, 8, 6, wall, 140); // top beam
          w(0, -8, 5, 8, 100, wall, 40); // mullion
          if (left && i == 0 && (j == 3 || j == 4) && hasBoard()) {
            w(5, -8, TS - 5, 8, 100, wall, 40);
            if (j == 3) plane(g, 200, 84, board.m, 9, 76, 4 * TS).rotation.y = Math.PI / 2;
          } else if (k % 4 == 0) {
            w(5, -8, TS - 5, 8, 100, wall, 40);
            suitRack(g, left, x, y);
          } else if (!left && j == 0 && i < 4) serverBank(g, x, y); // the WORK BAY's back wall
          else w(5, -5, TS - 5, 1, 100, mat("#7fc8ff", 0.05, 0.1, { transparent: true, opacity: 0.07 }), 40);
          w(0, -9, TS, 11, 4, trim, 146);
          w(0, 0, TS, 1, 2, strip, 138);
          w(0, 0, TS, 1, 2, glow("#ffc94d"), 8);
        }
      }
      // low glass walls between rooms, with the same door gap as the 2D view
      for (const s of wallSegs()) {
        const b = s.k == "b";
        const w = (u, len, h, m, z0, t = 4) =>
          b ? box(g, u, s.pl - t / 2, len, t, h, m, z0, 0.8) : box(g, s.pl - t / 2, u, t, len, h, m, z0, 0.8);
        if (s.pl == (b ? 6 : 4) * TS) {
          bulkhead(w, s);
          continue;
        }
        for (const [from, len] of s.door ? [[0, 4 * Q], [10 * Q, 4 * Q]] : [[0, TS]]) {
          w(s.a0 + from, len, 16, wall, 0);
          w(s.a0 + from, len, 40, glass(), 16, 2);
          w(s.a0 + from, len, 4, trim, 56, 5);
        }
        if (s.door) for (const u of [3 * Q, 10 * Q]) w(s.a0 + u, Q, 66, mat("#e8b84a", 0.35, 0.7), 0, 6);
      }
      for (const [, x0, y0, x1, y1, fill, edge] of ZONES)
        for (const [i, j] of tileList()) {
          const a = Math.max(x0, i * TS),
            b = Math.max(y0, j * TS),
            c = Math.min(x1, (i + 1) * TS),
            d = Math.min(y1, (j + 1) * TS);
          if (c <= a || d <= b) continue;
          box(g, a, b, c - a, d - b, 1, mat("#" + new THREE.Color(fill).multiplyScalar(0.55).getHexString(), 0.5, 0.5), 0, 0.4);
          if (b == y0) box(g, a, y0, c - a, 3, 1.6, glow(edge), 0, 0.4);
          if (d == y1) box(g, a, y1 - 3, c - a, 3, 1.6, glow(edge), 0, 0.4);
          if (a == x0) box(g, x0, b, 3, d - b, 1.6, glow(edge), 0, 0.4);
          if (c == x1) box(g, x1 - 3, b, 3, d - b, 1.6, glow(edge), 0, 0.4);
        }
      bayDeck(g);
      if (hasBoard()) launchConsole(g);
      effects(g);
      exterior(g);
      return g;
    };

    // ---- furniture: built at the origin, then moved ----
    const dark = () => mat("#262b40", 0.4, 0.6),
      steel = () => mat("#9aa8cc", 0.3, 0.8);
    const BUILD = {
      console(g) {
        const hull = mat("#46558c", 0.3, 0.8),
          deck = mat("#232c55", 0.35, 0.7);
        box(g, 6, 6, 93, 348, 8, dark());
        box(g, 0, 0, 105, 360, 14, hull, 8, 6);
        box(g, 3, 3, 99, 354, 3, deck, 22);
        for (const x of [0, 103]) box(g, x, 12, 2, 336, 2, glow("#38d8ff"), 15, 0.4);
        for (let k = 0; k < 4; k++)
          for (const x of [8, 73]) {
            box(g, x, 14 + k * 90, 24, 62, 2, mat("#0b1a33", 0.2, 0.6), 25);
            for (let n = 0; n < 5; n++)
              box(g, x + 3, 19 + k * 90 + n * 11, 8 + ((n * 7 + k * 5) % 11), 6, 1, glow(["#38d8ff", "#a6f56a", "#c792ff"][(n + k) % 3]), 26.6, 0.3);
          }
        box(g, 42, 8, 21, 344, 18, hull, 25, 5);
        box(g, 50, 16, 5, 328, 1.5, glow("#8fe8ff"), 43, 0.3);
        // reactor core in the middle, with a turning star map above it
        cyl(g, 30, 34, 10, hull, 52.5, 48, 180);
        cyl(g, 15, 15, 40, mat("#8fe8ff", 0.05, 0.1, { transparent: true, opacity: 0.35, emissive: "#1a7fa8" }), 52.5, 73, 180);
        const globe = new THREE.Group();
        globe.name = "globe";
        add(globe, geo("starmap", () => new THREE.WireframeGeometry(new THREE.SphereGeometry(30, 14, 10))), glow("#2f86b8"), 0, 0, 0);
        add(globe, geo("track", () => new THREE.TorusGeometry(44, 0.8, 8, 64)), glow("#ffc94d")).rotation.x = Math.PI / 2;
        ball(globe, 7, glow("#8fe8ff"), 0, 0, 0);
        ball(globe, 4, glow("#ffc94d"), 44, 0, 0);
        globe.position.set(52.5, 124, 180);
        g.add(globe);
      },
      cooler(g) {
        box(g, 0, 0, 22.5, 22.5, 30, mat("#cdd7ea", 0.3, 0.4));
        cyl(g, 8, 9, 30, mat("#8fe0ff", 0.05, 0.1, { transparent: true, opacity: 0.6 }), 11, 45, 11);
      },
      coffee(g) {
        box(g, 0, 0, 30, 60, 34, mat("#6b79a5", 0.35, 0.7));
        box(g, 7, 7, 17, 17, 28, dark(), 34);
        box(g, 24, 11, 1, 8, 4, glow("#ff8a5c"), 50, 0.3);
        cyl(g, 4, 3.5, 9, mat("#f4f6fb", 0.3, 0.1), 20, 38.5, 45);
      },
      crates(g) {
        box(g, 0, 0, 30, 22.5, 22, mat("#b8903c", 0.6, 0.3));
        box(g, 7.5, 7.5, 15, 7.5, 20, mat("#6f95c4", 0.5, 0.4), 22);
      },
      table(g) {
        for (const [x, y] of [[4, 4], [81, 4], [4, 41], [81, 41]]) box(g, x, y, 5, 5, 22, dark());
        box(g, 0, 0, 90, 50, 4, mat("#6fe3f5", 0.1, 0.5, { transparent: true, opacity: 0.55 }), 22);
        box(g, 30, 15, 30, 20, 1, glow("#38d8ff"), 26, 0.3);
        add(g, geo("holo", () => new THREE.ConeGeometry(12, 18, 4)), glow("#2f86b8"), 45, 40, 25);
        for (const [x, y] of [[10, -26], [62, -26], [10, 60], [62, 60]]) box(g, x, y, 16, 16, 13, mat("#2f5a78", 0.5, 0.4), 0, 5);
      },
      sofa(g) {
        const b = mat("#3f74c8", 0.75, 0.1),
          d = mat("#2f5a9c", 0.75, 0.1);
        box(g, -6, 0, 12, 120, 40, d, 0, 5);
        box(g, 0, 0, 56, 8, 28, d, 0, 4);
        box(g, 0, 112, 56, 8, 28, d, 0, 4);
        for (let k = 0; k < 3; k++) box(g, 4, 8 + k * 34.7, 52, 34, 16, b, 0, 6);
        box(g, 10, 22, 10, 16, 14, mat("#ffc94d", 0.8, 0), 14, 5);
        box(g, 128, 40, 28, 34, 10, steel());
        box(g, 136, 50, 10, 8, 12, glow("#2f86b8"), 10);
      },
      holo(g) {
        box(g, 0, 0, 45, 45, 12, mat("#6b79a5", 0.3, 0.8), 0, 4);
        box(g, 7.5, 7.5, 30, 30, 6, glow("#2f86b8"), 12, 3);
        const globe = new THREE.Group();
        globe.name = "globe";
        ball(globe, 22, mat("#5be0ff", 0.1, 0.1, { transparent: true, opacity: 0.35, emissive: "#1a7fa8" }), 0, 0, 0);
        add(globe, geo("wire", () => new THREE.WireframeGeometry(new THREE.SphereGeometry(22.5, 10, 8))), glow("#8fe8ff"), 0, 0, 0);
        add(globe, geo("orbit", () => new THREE.TorusGeometry(34, 0.7, 8, 48)), glow("#7cfc9a")).rotation.x = Math.PI / 2;
        ball(globe, 3, glow("#ffd166"), 34, 0, 0);
        globe.position.set(22.5, 52, 22.5);
        g.add(globe);
      },
      pot(g) {
        cyl(g, 9, 6.5, 14, mat("#a8b4cf", 0.4, 0.5), 8, 7, 8);
        const leaf = mat("#4fb377", 0.7, 0);
        for (let k = 0; k < 7; k++) ball(g, 5, leaf, 8 + Math.cos(k) * 7, 19 + (k % 3) * 4, 8 + Math.sin(k) * 7);
      },
    };

    // ---- characters ----
    const character = (a) => {
      const o = new THREE.Group(),
        body = new THREE.Group(),
        fur = mat(a.fur, 0.85, 0),
        black = mat("#2b2233", 0.6, 0.1),
        red = mat("#c0504d", 0.6, 0.1),
        shirt = mat(a.suit ? "#e8eef7" : a.shirt, a.suit ? 0.35 : 0.8, a.suit ? 0.4 : 0),
        pants = mat(a.suit ? "#cdd7ea" : "#4a4e69", 0.7, 0.1),
        panda = a.sp == "panda",
        earM = a.sp == "dog" ? mat("#" + new THREE.Color(a.fur).multiplyScalar(0.55).getHexString(), 0.85, 0) : panda ? black : fur;
      const legs = [-1, 1].map((s) => {
        const l = new THREE.Group();
        l.position.set(s * 5, 16, 0);
        cap(l, 3.6, 8, pants, 0, -7, 0);
        box(l, -4, -2, 8, 11, 4, a.suit ? mat("#6b7893", 0.4, 0.6) : black, -16, 1.8);
        body.add(l);
        return l;
      });
      cap(body, 9, 8, shirt, 0, 25, 0);
      if (a.suit) box(body, -8, -12, 16, 6, 14, mat(a.shirt, 0.4, 0.5), 19, 2);
      const arms = [-1, 1].map((s) => {
        const h = new THREE.Group();
        h.position.set(s * 11, 30, 0);
        cap(h, 2.8, 9, shirt, 0, -6, 0);
        ball(h, 3, a.suit ? mat("#9aa5b8", 0.4, 0.6) : fur, 0, -13, 0);
        h.rotation.z = s * 0.15;
        body.add(h);
        return h;
      });
      ball(body, 13, fur, 0, 48, 0);
      for (const s of [-1, 1]) {
        if (a.sp == "rabbit") cap(body, 3, 14, earM, s * 6, 66, 0).rotation.z = -s * 0.15;
        else if (a.sp == "dog") cap(body, 3.5, 9, earM, s * 13, 48, 0).rotation.z = s * 0.3;
        else if (panda) ball(body, 5, earM, s * 9, 59, 0);
        else add(body, geo("ear", () => new THREE.ConeGeometry(5, 10, 16)), earM, s * 8, 61, 0).rotation.z = -s * 0.35;
        if (panda) ball(body, 4, black, s * 5, 49, 9.5);
        ball(body, 2, panda ? mat("#ffffff", 0.2, 0) : black, s * 5, 49.5, panda ? 13 : 11.8);
      }
      ball(body, 5.5, mat(panda || a.sp == "fox" ? "#ffffff" : "#fde6cf", 0.85, 0), 0, 44, 9);
      ball(body, 1.6, black, 0, 45.5, 14);
      if (a.sp == "rabbit") ball(body, 4, mat("#ffffff", 0.9, 0), 0, 19, -10);
      else cap(body, 2.8, 9, fur, 0, 20, -12).rotation.x = -0.9;
      if (a.acc == "glasses")
        for (const s of [-1, 1])
          add(body, geo("lens", () => new THREE.TorusGeometry(3.6, 0.6, 8, 20)), black, s * 5, 49.5, 13.6);
      if (a.acc == "headset") {
        add(body, geo("band", () => new THREE.TorusGeometry(14, 1.2, 8, 30, Math.PI)), black, 0, 49, 0);
        for (const s of [-1, 1]) ball(body, 3.8, black, s * 13.5, 49, 0);
      }
      if (a.acc == "beret") cyl(body, 8, 10, 4, red, 3, 60.5, 0).rotation.z = -0.2;
      if (a.acc == "tie" && !a.suit) box(body, -1.6, 8, 3.2, 2, 11, red, 19, 0.6);
      if (a.acc == "bow" && !a.suit) for (const s of [-1, 1]) ball(body, 2.6, red, s * 2.8, 33, 9);
      if (a.suit) ball(body, 17, glass(), 0, 49, 0);
      o.add(body);
      const ring = add(o, geo("ring", () => new THREE.TorusGeometry(17, 1.3, 8, 40)), glow("#ffc94d"), 0, 1, 0);
      ring.rotation.x = Math.PI / 2;
      return { o, body, arms, legs, ring, x: a.x, y: a.y, yaw: Math.PI / 4 };
    };
    const look = (a) => [a.sp, a.fur, a.shirt, a.suit, a.acc].join();

    // ---- working agents stand up and use floating screens; the main one follows the real tool name ----
    const tools = new Map(); // screen per title, shared by agents using the same tool
    const kindOf = (t) =>
      /^(Read|Grep|Glob)$/.test(t) ? "read" : /^(Bash|PowerShell|Monitor)$/.test(t) ? "run" : /^Web/.test(t) ? "web" : "code";
    const drawTool = ({ g, tex }, kind, title, t) => {
      const color = { read: "#38e1ff", code: "#c792ff", run: "#a6f56a", web: "#5be0ff", wait: "#ffd166", done: "#7cfc9a", fail: "#ff6b6b" }[kind],
        step = Math.floor(t * 4);
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.clearRect(0, 0, 320, 208);
      g.fillStyle = "#06101fee";
      g.fillRect(0, 0, 320, 208);
      g.fillStyle = color + "33";
      g.fillRect(0, 0, 320, 52);
      g.strokeStyle = g.fillStyle = color;
      g.lineWidth = 5;
      g.strokeRect(3, 3, 314, 202);
      g.font = "700 40px 'Chakra Petch', sans-serif";
      g.textAlign = "left";
      g.fillText(title.slice(0, 13), 14, 40);
      if (kind == "wait" || kind == "done" || kind == "fail") {
        g.font = "700 120px 'Chakra Petch', sans-serif";
        g.textAlign = "center";
        g.fillText(kind == "wait" ? "?" : kind == "done" ? "✓" : "!", 160, 165);
      } else if (kind == "web") {
        for (const rx of [68, 44, 18]) {
          g.beginPath();
          g.ellipse(160, 122, Math.abs(Math.cos(t + rx)) * 68, 68, 0, 0, 7);
          g.stroke();
        }
        g.beginPath();
        g.arc(160, 122, 68, 0, 7);
        g.stroke();
        for (let k = 0; k < 4; k++) if ((step + k) % 4) g.fillRect(110 + ((k * 61) % 100), 80 + ((k * 37) % 80), 9, 9);
      } else
        for (let row = 0; row < 4; row++) {
          const y = 68 + row * 34,
            len = 50 + (((row + (kind == "read" ? step : 0)) * 73) % 190);
          if (kind == "read") g.fillRect(24, y, len + 40, 16);
          else if (kind == "run") {
            if (row > step % 6) continue;
            g.fillText(">", 14, y + 21);
            g.fillRect(52, y, len, 16);
          } else {
            // code being typed, line by line
            const typed = step % 40;
            if (row * 5 > typed) continue;
            g.fillRect(22 + (row % 3) * 22, y, Math.min(len, (typed - row * 5) * 45), 16);
          }
        }
      tex.needsUpdate = true;
    };
    const holoWork = (c) => {
      const stage = new THREE.Group(),
        floor = plane(stage, 58, 58, ringArt.m, 0, 1.4, 0);
      floor.rotation.x = -Math.PI / 2;
      const panes = [-1, 0, 1].map((k) => {
        const pane = plane(stage, k ? 62 : 136, k ? 46 : 92, screens[k < 0 ? 0 : 2].m, 0, 0, 0);
        pane.userData.k = k;
        return pane;
      });
      c.o.add(stage);
      return { stage, floor, panes, main: panes[1], open: 0 };
    };
    // what an agent's screen shows: waiting for you / failed / the tool it is using / nothing
    const screenFor = (a) => {
      const noti = a.el.dataset.noti,
        text = a.el.querySelector(".bubble").textContent;
      if (a.s == "wait") return ["wait", "รอคุณตอบ"];
      if (noti?.startsWith("⚠")) return ["fail", "ไม่สำเร็จ"]; // success is not announced over the head
      if (!a.seat) return null;
      const tool = (text.match(/ใช้ (\S+)/) || [])[1] || "";
      return [kindOf(tool), tool || "กำลังทำงาน"];
    };

    // ---- keep the scene equal to the office state ----
    let shell = null,
      shellKey = "";
    const items = new Map(),
      chars = new Map();
    const sync = () => {
      const key = [...TILES].sort().join(";") + JSON.stringify(ROOMS);
      if (key != shellKey) {
        shellKey = key;
        if (shell) scene.remove(shell);
        scene.add((shell = station()));
      }
      for (const [it, g] of items)
        if (!ITEMS.includes(it)) {
          scene.remove(g);
          items.delete(it);
        }
      for (const it of ITEMS) {
        if (it.a) continue; // agents' standing spots have nothing to draw
        let g = items.get(it);
        if (!g) {
          g = new THREE.Group();
          const build = BUILD[it.id.replace(/\d+$/, "")];
          if (build) build(g);
          else box(g, 0, 0, it.w, it.d, 30, steel()); // furniture added later without a 3D model still shows
          items.set(it, g);
          scene.add(g);
        }
        g.position.set(it.x, 0, it.y);
      }
      for (const [a, c] of chars)
        if (!AGENTS.includes(a) || c.look != look(a)) {
          scene.remove(c.o);
          chars.delete(a);
        }
      for (const a of AGENTS)
        if (!chars.has(a)) {
          const c = character(a);
          c.look = look(a);
          chars.set(a, c);
          scene.add(c.o);
        }
    };
    const animate = (s) => {
      drawBoard();
      for (const g of items.values()) {
        const globe = g.getObjectByName("globe");
        if (globe) globe.rotation.y = s * 0.8;
      }
      let n = 0;
      // the live texture for one screen content, redrawn a few times a second
      const screenTex = (show) => {
        const key = show.join();
        if (!tools.has(key)) tools.set(key, { ...hud(640, 416), drawn: -1 });
        const t = tools.get(key);
        if (s - t.drawn > 0.15) drawTool(t, ...show, (t.drawn = s));
        return t.m;
      };
      for (const [a, c] of chars) {
        const dx = a.x - c.x,
          dy = a.y - c.y,
          walking = a.el.classList.contains("walk");
        c.x = a.x;
        c.y = a.y;
        // walking: face the way it moves; working: face away, so its screens stand behind it; else face the viewer
        if (walking && Math.hypot(dx, dy) > 0.2) c.yaw = Math.atan2(dx, dy);
        let reach = 0; // distance to the console when working at it
        if (!walking) {
          c.yaw = a.seat ? Math.PI : Math.PI / 4;
          // at a console station: turn to the console
          const k = a.seat && ITEMS.find((o) => o.id == "console");
          if (k) {
            const u = Math.min(k.x + k.w, Math.max(k.x, a.x)) - a.x,
              v = Math.min(k.y + k.d, Math.max(k.y, a.y)) - a.y,
              d = Math.hypot(u, v);
            if (d && d < 80) {
              c.yaw = Math.atan2(u, v);
              reach = d;
            }
          }
        }
        // at the console the work shows on the deck; it floats only for alerts, the picked agent, or work away from it
        const show = walking ? null : screenFor(a),
          alert = !!show && (show[0] == "wait" || show[0] == "fail"),
          float = !!show && (alert || !reach || a.el.classList.contains("sel"));
        c.o.position.set(a.x, 0, a.y);
        c.o.rotation.y = c.yaw;
        const step = walking ? Math.sin(s * 11 + n) : 0;
        c.body.position.y = a.lift + (walking ? Math.abs(step) * 2 : Math.sin(s * 2 + n) * 0.5);
        c.legs.forEach((l, k) => (l.rotation.x = step * (k ? -0.7 : 0.7)));
        c.arms.forEach((h, k) => (h.rotation.x = show
          ? -1.7 + Math.sin(s * (k ? 3.1 : 2.3) + k * 2 + n) * 0.6 // swiping and tapping in the air
          : step * (k ? 0.7 : -0.7)));
        if (show && reach && !c.deck) {
          c.deck = plane(c.o, 46, 30, screenTex(show), 0, 33, 0);
          c.deck.rotation.order = "YXZ";
          c.deck.rotation.set(-1.25, Math.PI, 0); // nearly flat, so the camera sees it from every side of the console
        }
        if (c.deck) {
          c.deck.visible = !!show && !!reach;
          if (c.deck.visible) {
            c.deck.position.z = reach + 21;
            c.deck.material = screenTex(show);
          }
        }
        if (float && !c.holo) c.holo = holoWork(c);
        a.el.classList.toggle("holo", !!show); // its bubble would cover the screens (css)
        const h = c.holo;
        if (h) {
          h.open = still ? +float : Math.min(1, Math.max(0, h.open + (float ? 0.12 : -0.18)));
          h.stage.visible = h.open > 0;
          if (float) h.main.material = screenTex(show);
          h.floor.rotation.z = s * 0.8;
          for (const pane of h.panes) {
            const k = pane.userData.k,
              angle = k * 0.95;
            pane.visible = !alert || !k;
            pane.position.set(Math.sin(angle) * 72 * h.open, (alert ? 146 : k ? 78 : 138) + Math.sin(s * 2 + k + n) * 1.5, Math.cos(angle) * 72 * h.open);
            // the main screen turns to you so it can be read; side screens face the agent, flipped if that would mirror them
            let turn = k ? angle + Math.PI : Math.PI / 4 - c.yaw;
            if (Math.cos(c.yaw + turn - Math.PI / 4) < 0) turn += Math.PI;
            pane.rotation.y = turn;
            pane.scale.set(h.open, h.open * h.open, 1);
          }
        }
        c.ring.visible = a.el.classList.contains("sel");
        n++;
      }
    };

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let size = 0;
    const render = (s) => {
      // as sharp as it is shown, without drawing far more pixels than the screen has
      const want = Math.round(2400 * Math.min(1.5, Math.max(0.4, (fit.s || 0.5) * (devicePixelRatio || 1))));
      if (want != size) {
        size = want;
        renderer.setSize(size, Math.round((size * 9) / 16), false);
        composer.setSize(size, Math.round((size * 9) / 16));
      }
      sync();
      animate(s);
      tech(still ? 0 : s);
      space(still ? 0 : s);
      composer.render();
    };
    return { cv, render };
  }

  let last = 0,
    raf = 0;
  const frame = (ms) => {
    if (!on) return;
    if (ms - last > 32) gl.render((last = ms) / 1000); // ~30 fps
    raf = requestAnimationFrame(frame);
  };
  const label = () => {
    btn.textContent = on ? "👾 แบบ Pixel" : "🧊 แบบ 3D";
    btn.setAttribute("aria-pressed", on);
  };
  const setView = async (want) => {
    btn.disabled = true;
    try {
      if (want) {
        btn.textContent = "⏳ กำลังโหลด 3D…";
        await load();
        if (!gl) {
          gl = create();
          off.append(gl.cv);
        }
        gl.render(performance.now() / 1000); // throws here rather than leaving a blank room
      }
      on = want;
      off.classList.toggle("v3", on);
      cancelAnimationFrame(raf);
      if (on) raf = requestAnimationFrame(frame);
      localStorage.setItem("view", on ? "3d" : "pixel");
      label();
    } catch (e) {
      console.error(e);
      btn.textContent = "⚠️ เปิด 3D ไม่ได้";
      btn.title = e.message;
    }
    btn.disabled = false;
  };
  btn.onclick = () => setView(!on);
  label();
  if (localStorage.getItem("view") == "3d") setView(true);
})();
