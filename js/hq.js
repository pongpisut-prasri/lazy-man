// ---- HQ page: isometric 3D control room (three.js); the place is selectable, robots show the bridge's live agents ----
// Positions are written as screen points of a 480x270 layout (the reference art) and mapped onto the floor by at().
const cv = document.getElementById("c"),
  tags = document.getElementById("tags"),
  stat = document.getElementById("stat"),
  still = matchMedia("(prefers-reduced-motion: reduce)").matches;

const K = Math.SQRT2, // screen units per world unit across
  UP = Math.sqrt(1.5); // screen units per world unit of height
const at = (x, y, h = 0) => new THREE.Vector3((x - 240) / 2 + (y - 150), h, y - 150 - (x - 240) / 2);
const rnd = (n) => (((n * 2654435761) >>> 7) % 1000) / 1000; // same value every time

// ---- renderer, camera, light ----
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
} catch (e) {
  stat.textContent = "⚠️ เบราว์เซอร์นี้เปิด 3D (WebGL) ไม่ได้";
  throw e;
}
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.75;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new THREE.RoomEnvironment(), 0.04).texture;
const camera = new THREE.OrthographicCamera(-240 / K, 240 / K, 135 / K, -135 / K, 1, 2000);
const target = at(240, 135);
camera.position.set(1, Math.SQRT2 * Math.tan(Math.PI / 6), 1).normalize().multiplyScalar(700).add(target); // 30° iso
camera.lookAt(target);
const hemi = new THREE.HemisphereLight("#7f9cff", "#1a0830", 0.25),
  sun = new THREE.DirectionalLight("#dce6ff", 0.75);
sun.position.set(90, 260, 150);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 4;
sun.shadow.bias = -0.0005;
Object.assign(sun.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 1, far: 800 });
scene.add(hemi, sun);
for (const [color, x, z] of [["#8a4dff", -130, 90], ["#22d3ff", 90, -130]]) {
  const l = new THREE.PointLight(color, 0.9, 320, 1.5); // coloured rim light from each side
  l.position.set(x, 60, z);
  scene.add(l);
}

// multisampled: bloom would otherwise lose anti-aliasing. Stays linear (half float), so sRGB is applied once, at the end
const rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
const composer = new THREE.EffectComposer(renderer, rt);
composer.addPass(new THREE.RenderPass(scene, camera));
const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(960, 540), 0.7, 0.5, 0.75);
bloom.basic.toneMapped = false; // the scene is already tone mapped
composer.addPass(bloom);

// ---- textures drawn on canvases ----
const texture = (w, h, paint) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
};
const blob = texture(128, 128, (g) => {
  const r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  r.addColorStop(0, "#000b");
  r.addColorStop(1, "#0000");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
});

// ---- materials and shapes ----
const mat = (color, roughness = 0.45, metalness = 0.5, extra) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.28, ...extra });
const glow = (color, i = 1.4) => mat("#000000", 1, 0, { emissive: color, emissiveIntensity: i });
const mesh = (parent, geo, m, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = !m.transparent && !(m.emissiveIntensity > 1);
  o.receiveShadow = !m.transparent;
  parent.add(o);
  return o;
};
// rounded box standing on y
const box = (parent, w, h, d, m, x = 0, y = 0, z = 0, r = 1.5) =>
  mesh(parent, new THREE.RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)), m, x, y + h / 2, z);
const cyl = (parent, r1, r2, h, m, x = 0, y = 0, z = 0, n = 32) =>
  mesh(parent, new THREE.CylinderGeometry(r1, r2, h, n), m, x, y + h / 2, z);
const ball = (parent, r, m, x = 0, y = 0, z = 0) => mesh(parent, new THREE.SphereGeometry(r, 24, 16), m, x, y, z);
const capsule = (parent, r, l, m, x = 0, y = 0, z = 0) => mesh(parent, new THREE.CapsuleGeometry(r, l, 6, 16), m, x, y, z);
// soft contact shadow (stands in for ambient occlusion)
const contact = (parent, w, d, x = 0, z = 0, y = 0.15) => {
  const o = mesh(
    parent,
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }),
    x,
    y,
    z,
  );
  o.rotation.x = -Math.PI / 2;
  return o;
};

// ---- places: colours, what is behind the walls, what stands around the room ----
const stars = (g, w, h, n) => {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(220,235,255,${0.3 + rnd(i + 3) * 0.7})`;
    g.beginPath();
    g.arc(rnd(i) * w, rnd(i + 700) * h, rnd(i + 9) * 1.8 + 0.4, 0, 7);
    g.fill();
  }
};
const orb = (g, x, y, r, inner, outer) => {
  const f = g.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
  f.addColorStop(0, inner);
  f.addColorStop(1, outer);
  g.fillStyle = f;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
};
const PLACES = {
  space: {
    name: "🚀 สถานีอวกาศ",
    sky: ["#05071a", "#1a1650"],
    floor: "#39436b",
    wall: "#56628f",
    accent: "#38e1ff",
    accent2: "#9d6bff",
    behind(g, w, h) {
      stars(g, w, h * 0.6, 500);
      orb(g, w * 0.14, h * 0.17, h * 0.13, "#8fd0ff", "#1b3f9e");
      orb(g, w * 0.88, h * 0.1, h * 0.04, "#e6e9f5", "#5b6080");
    },
    prop(o, i) {
      box(o, 22, 16, 22, mat("#aeb9d8", 0.3, 0.8));
      cyl(o, 7, 7, 26, mat("#8fe6ff", 0.05, 0.1, { transparent: true, opacity: 0.35 }), 0, 16);
      cyl(o, 2.5, 2.5, 20, glow(i % 2 ? "#38e1ff" : "#9d6bff"), 0, 18);
      cyl(o, 8, 8, 3, mat("#aeb9d8", 0.3, 0.8), 0, 42);
    },
  },
  server: {
    name: "🖥️ ห้องเซิร์ฟเวอร์",
    sky: ["#090a22", "#171a45"],
    floor: "#2d3270",
    wall: "#2f356b",
    accent: "#5be0ff",
    accent2: "#a6f56a",
    behind(g, w, h) {
      for (let x = 30; x < w; x += 150) {
        g.fillStyle = "#1d2152";
        g.fillRect(x, 0, 26, h * 0.6);
        g.fillStyle = x % 300 < 150 ? "#5be0ff55" : "#a6f56a44";
        g.fillRect(x + 11, 0, 4, h * 0.6);
      }
    },
    prop(o, i) {
      box(o, 22, 56, 22, mat("#2b3066", 0.35, 0.7));
      const led = [glow("#7cfc9a"), glow("#5be0ff")];
      for (let k = 0; k < 8; k++) {
        const y = 6 + k * 6;
        box(o, 17, 3.5, 1, mat("#0b0d24", 0.2, 0.6), 0, y, 11, 0.4);
        box(o, 1, 3.5, 17, mat("#0b0d24", 0.2, 0.6), 11, y, 0, 0.4);
        box(o, 2, 1, 1, led[rnd(i * 31 + k) < 0.6 ? 0 : 1], -6 + ((k * 5) % 9), y + 1, 11.6, 0.3);
        box(o, 1, 1, 2, led[rnd(i * 17 + k) < 0.5 ? 0 : 1], 11.6, y + 1, -6 + ((k * 7) % 9), 0.3);
      }
    },
  },
  sea: {
    name: "🐠 ใต้ทะเล",
    sky: ["#0a5573", "#04222f"],
    floor: "#25707c",
    wall: "#3d8a8f",
    accent: "#8ff7ff",
    accent2: "#ff8fb0",
    behind(g, w, h) {
      for (let i = 0; i < 9; i++) {
        g.fillStyle = "#bdf6ff0d";
        g.beginPath();
        const x = rnd(i) * w;
        g.moveTo(x, 0);
        g.lineTo(x + 40, 0);
        g.lineTo(x - 100, h * 0.6);
        g.lineTo(x - 190, h * 0.6);
        g.fill();
      }
      for (let i = 0; i < 12; i++) {
        const x = rnd(i + 20) * w,
          y = 30 + rnd(i + 40) * h * 0.25;
        g.fillStyle = ["#ffb35c", "#ff7b9c", "#ffe066"][i % 3];
        g.beginPath();
        g.ellipse(x, y, 20, 10, 0, 0, 7);
        g.moveTo(x - 16, y);
        g.lineTo(x - 34, y - 11);
        g.lineTo(x - 34, y + 11);
        g.fill();
      }
    },
    prop(o, i) {
      cyl(o, 10, 13, 8, mat("#7fae9f", 0.9, 0));
      const coral = mat(["#ff7b9c", "#ffb35c", "#b98cff", "#7cfc9a"][i % 4], 0.6, 0);
      for (let k = 0; k < 4; k++) {
        const h = 9 + ((i * 7 + k * 11) % 20),
          c = capsule(o, 2, h, coral, -6 + k * 4, 8 + h / 2, ((k * 5) % 9) - 4);
        c.rotation.z = (rnd(i + k) - 0.5) * 0.6;
        ball(o, 2.8, coral, c.position.x - Math.sin(c.rotation.z) * (h / 2), 9 + h, c.position.z);
      }
    },
  },
  roof: {
    name: "🌃 ดาดฟ้ากลางคืน",
    sky: ["#150d33", "#4a2458"],
    floor: "#4d4263",
    wall: "#6a5d80",
    accent: "#ff8fd0",
    accent2: "#ffd166",
    behind(g, w, h) {
      stars(g, w, h * 0.3, 160);
      orb(g, w * 0.14, h * 0.12, h * 0.06, "#fffbe0", "#d8cf9a");
      for (let i = 0; i < 24; i++) {
        const x = i * (w / 24),
          top = h * 0.55 - 120 - rnd(i + 3) * 300;
        g.fillStyle = i % 2 ? "#291a52" : "#362468";
        g.fillRect(x, top, w / 24 - 6, h - top);
        g.fillStyle = "#ffd166";
        for (let k = 0; k < 60; k++) if (rnd(i * 60 + k) < 0.3) g.fillRect(x + 8 + (k % 3) * 22, top + 12 + (k >> 2) * 14, 10, 8);
      }
    },
    prop(o, i) {
      box(o, 22, 14, 22, mat("#9a8fa8", 0.5, 0.5));
      const dark = mat("#2b2233", 0.4, 0.7);
      if (i % 3) {
        cyl(o, 8, 8, 1.5, dark, 0, 14);
        box(o, 14, 1, 2, mat("#cdd7ea", 0.2, 0.9), 0, 16, 0, 0.3).userData.spin = true;
      } else {
        cyl(o, 0.8, 1.4, 34, dark, 0, 14);
        box(o, 12, 1, 1, dark, 0, 38, 0, 0.3);
        ball(o, 2, glow("#ff5f6d", 2), 0, 49, 0);
      }
    },
  },
};

// ---- the room: rebuilt when the place changes ----
let room = new THREE.Group();
const spinners = [];
const buildRoom = (p) => {
  scene.remove(room);
  room.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    if (o.material.map && o.material.map != blob) o.material.map.dispose();
    o.material.dispose();
  });
  scene.background?.dispose();
  room = new THREE.Group();
  spinners.length = 0;
  scene.background = texture(1920, 1080, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, 0, h * 0.7);
    s.addColorStop(0, p.sky[0]);
    s.addColorStop(1, p.sky[1]);
    g.fillStyle = s;
    g.fillRect(0, 0, w, h);
    p.behind(g, w, h);
  });

  // floor: bevelled metal plates with seams, rivets and light strips
  const plates = texture(2048, 2048, (g, w) => {
    g.fillStyle = p.floor;
    g.fillRect(0, 0, w, w);
    const n = 12,
      s = w / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = i * s,
          y = j * s,
          f = g.createLinearGradient(x, y, x + s, y + s);
        f.addColorStop(0, "#ffffff14");
        f.addColorStop(1, "#00000030");
        g.fillStyle = f;
        g.fillRect(x + 4, y + 4, s - 8, s - 8);
        g.strokeStyle = "#0008";
        g.lineWidth = 5;
        g.strokeRect(x, y, s, s);
        g.fillStyle = "#ffffff40";
        for (const a of [16, s - 16]) for (const b of [16, s - 16]) g.fillRect(x + a - 3, y + b - 3, 6, 6);
        if (rnd(i * n + j) < 0.12) for (let k = 0; k < 6; k++) g.fillRect(x + 30, y + 34 + k * 17, s - 60, 7);
      }
  });
  const floor = mesh(room, new THREE.PlaneGeometry(560, 560), mat("#ffffff", 0.45, 0.45, { map: plates }), 124, 0, 124);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  const strip = glow(p.accent, 1.1);
  for (const r of [80, 150]) {
    const ring = mesh(room, new THREE.RingGeometry(r, r + 1.2, 4, 1, Math.PI / 4), strip, 0, 0.3, 0);
    ring.rotation.x = -Math.PI / 2;
  }

  // two back walls: armour panels, glass windows and glowing trim
  const wall = mat(p.wall, 0.35, 0.75),
    glass = mat("#9fd8ff", 0.05, 0.1, { transparent: true, opacity: 0.16 });
  const side = new THREE.Group();
  for (let n = 0; n < 9; n++) {
    const z = -142 + n * 34;
    box(side, 5, 9, 33, wall, -158, 0, z);
    if (n % 2) box(side, 1.5, 26, 31, glass, -158, 9, z);
    else {
      box(side, 4, 26, 31, wall, -158, 9, z);
      box(side, 0.8, 14, 18, mat("#10132e", 0.15, 0.8), -155.8, 15, z, 0.3);
      for (let k = 0; k < 3; k++) box(side, 1, 1.2, 12 - k * 3, glow(k % 2 ? p.accent2 : p.accent), -155.3, 18 + k * 4, z, 0.3);
    }
    box(side, 6, 3, 33, wall, -158, 35, z);
    box(side, 1, 1, 33, strip, -154.8, 36, z, 0.3);
    box(side, 8, 46, 4, wall, -157, 0, z - 17);
    box(side, 1, 36, 1, strip, -152.5, 4, z - 17, 0.3);
  }
  const other = side.clone(); // mirror across the u=v diagonal for the right-hand wall
  other.rotation.y = -Math.PI / 2;
  other.scale.z = -1;
  room.add(side, other);

  // central command platform
  const deck = mat("#5873a6", 0.3, 0.7),
    base = mat("#2b3a66", 0.4, 0.7);
  contact(room, 170, 170, 0, 0);
  box(room, 112, 5, 112, base, 0, 0, 0, 2.4);
  box(room, 96, 6.4, 96, deck, 0, 5, 0, 3);
  for (const [w, d, x, z] of [
    [100, 1.4, 0, 56],
    [1.4, 100, 56, 0],
    [84, 1.4, 0, 48],
    [1.4, 84, 48, 0],
  ])
    box(room, w, 1, d, strip, x, x == 56 || z == 56 ? 2 : 8, z, 0.3);
  const top = 11.4;
  for (const along of [false, true]) {
    const c = new THREE.Group(); // one console, along v (or mirrored along u)
    box(c, 13, 11, 62, mat("#8798c4", 0.3, 0.75), -37, top, 1, 3);
    box(c, 1, 1, 56, strip, -30.3, top + 3, 1, 0.3);
    for (let k = 0; k < 4; k++) {
      const s = box(c, 7, 1, 10, glow(k % 2 ? p.accent2 : p.accent, 0.8), -36, top + 10.7, -22 + k * 15, 0.4);
      s.rotation.z = -0.12;
    }
    if (along) {
      c.rotation.y = -Math.PI / 2;
      c.scale.z = -1;
    }
    room.add(c);
  }

  // equipment around the room
  const put = (u, v, i) => {
    const o = new THREE.Group();
    o.position.set(u + 11, 0, v + 11);
    contact(o, 40, 40);
    p.prop(o, i);
    o.traverse((c) => c.userData.spin && spinners.push(c));
    room.add(o);
  };
  for (let n = 0; n < 9; n++) {
    put(-152, -130 + n * 27, n);
    put(-126 + n * 27, -152, n + 9);
  }
  [
    [20, 176],
    [48, 176],
    [176, 20],
    [176, 48],
  ].forEach(([u, v], i) => put(u, v, 20 + i));
  holos(p);
  scene.add(room);
};

// ---- holograms: [left x, top y, width, height, slope, second colour, has chip] in layout units, as in the reference art ----
const HOLO = [
  [108, 57, 62, 46, -0.5, 0],
  [232, 20, 72, 36, 0.07, 1],
  [320, 34, 60, 46, 0.5, 1, 1],
  [389, 90, 17, 40, 0.7, 0],
  [72, 100, 28, 42, -0.9, 1],
  [74, 148, 16, 30, 0.8, 1],
  [96, 148, 56, 44, 0.5, 0],
  [162, 200, 58, 30, 0.2, 0],
  [279, 200, 68, 44, -0.25, 1],
  [358, 182, 66, 50, -0.45, 1, 1],
];
const panels = [];
const screenArt = (color, chip, i, w, h) =>
  texture(w * 10, h * 10, (g, W, H) => {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, color + "55");
    bg.addColorStop(1, color + "22");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = g.fillStyle = color;
    g.lineWidth = 6;
    g.strokeRect(3, 3, W - 6, H - 6);
    g.fillRect(16, 16, W * 0.4, 12);
    g.lineWidth = 3;
    if (chip) {
      const cx = W / 2,
        cy = H / 2;
      for (let k = -2; k <= 2; k++)
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const x = cx + dx * 45 + Math.abs(dy) * k * 18,
            y = cy + dy * 45 + Math.abs(dx) * k * 18,
            ex = x + dx * (W / 2 - 75) * (0.6 + rnd(k + dx * 5 + dy * 9 + 20) * 0.4),
            ey = y + dy * (H / 2 - 75);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(ex, ey);
          g.stroke();
          g.beginPath();
          g.arc(ex, ey, 6, 0, 7);
          g.stroke();
        }
      g.fillRect(cx - 45, cy - 45, 90, 90);
      return;
    }
    for (let y = 48; y < H * 0.6; y += 22) g.fillRect(16, y, 30 + rnd(i * 50 + y) * (W * 0.55), 7);
    for (let x = 16, k = 0; x < W - 24; x += 30, k++) {
      const b = 12 + rnd(i * 9 + k) * H * 0.28;
      g.fillRect(x, H - 16 - b, 18, b);
    }
    g.beginPath();
    g.arc(W - 70, H * 0.3, 40, -1.5, 3);
    g.stroke();
  });
const holos = (p) => {
  panels.length = 0;
  HOLO.forEach(([x, y, w, h, m, second, chip], i) => {
    const color = second ? p.accent2 : p.accent,
      lift = 8,
      a = at(x, y + h + lift, lift / UP),
      b = at(x + w, y + h + m * w + lift, lift / UP),
      up = new THREE.Vector3(0, h / UP, 0);
    const geo = new THREE.BufferGeometry().setFromPoints([a, b, a.clone().add(up), b, b.clone().add(up), a.clone().add(up)]);
    geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1], 2));
    const o = mesh(
      room,
      geo,
      new THREE.MeshBasicMaterial({
        map: screenArt(color, chip, i, w, h),
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    panels.push(o);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    cyl(room, 3, 4, 1.5, mat("#8798c4", 0.3, 0.8), mid.x, 0, mid.z); // projector under the screen
    cyl(room, 1.8, 1.8, 0.5, glow(color), mid.x, 1.5, mid.z);
  });
};

// ---- people and robots ----
const faceTo = (o, x, z) => (o.rotation.y = Math.atan2(x - o.position.x, z - o.position.z));
const robot = ([x, y]) => {
  const o = new THREE.Group(),
    body = new THREE.Group(),
    shell = mat("#cfd8ee", 0.25, 0.75),
    joint = mat("#4a5580", 0.4, 0.8),
    eye = glow("#7cfc9a", 1.6);
  o.position.copy(at(x, y));
  contact(o, 20, 20);
  for (const s of [-3, 3]) {
    capsule(o, 1.7, 3, joint, s, 3.6);
    box(o, 4, 2, 5.5, shell, s, 0, 0.8, 0.9);
  }
  box(body, 11, 10, 8, shell, 0, 7, 0, 3.5);
  ball(body, 1.7, eye, 0, 12.5, 3.6);
  cyl(body, 2, 2, 2, joint, 0, 17);
  box(body, 13, 9.5, 10.5, shell, 0, 18.5, 0, 4.5);
  box(body, 10, 5.5, 1.5, mat("#0d1030", 0.08, 0.9), 0, 20.5, 4.9, 0.7);
  for (const s of [-2.4, 2.4]) ball(body, 1.1, eye, s, 23.2, 5.7);
  cyl(body, 0.4, 0.4, 3, joint, 0, 28);
  ball(body, 1.1, eye, 0, 31.5, 0);
  const arms = [-1, 1].map((s) => {
    const a = new THREE.Group();
    a.position.set(s * 7, 15.5, 0);
    ball(a, 2.2, joint);
    capsule(a, 1.5, 5, shell, 0, -4.5);
    ball(a, 1.9, joint, 0, -8.5);
    body.add(a);
    return a;
  });
  o.add(body);
  faceTo(o, 40, 40); // toward the centre, turned a little to the camera
  scene.add(o);
  return { o, body, arms, eye };
};
const human = (u, v, hair) => {
  const o = new THREE.Group(),
    suit = mat("#2f7286", 0.6, 0.2),
    pants = mat("#1f4a5c", 0.6, 0.2),
    skin = mat("#f0b890", 0.7, 0);
  o.position.set(u, 11.4, v);
  contact(o, 18, 18);
  for (const s of [-2.6, 2.6]) {
    capsule(o, 2.1, 6.5, pants, s, 5.4);
    box(o, 4, 2, 6, mat("#1a1d30", 0.5, 0.3), s, 0, 1, 0.9);
  }
  capsule(o, 5, 6, suit, 0, 17);
  ball(o, 5, skin, 0, 29.5);
  const cap = mesh(o, new THREE.SphereGeometry(5.4, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(hair, 0.7, 0), 0, 30);
  cap.rotation.x = -0.45;
  const arms = [-1, 1].map((s) => {
    const a = new THREE.Group();
    a.position.set(s * 6.2, 20.5, 0);
    capsule(a, 1.7, 7, suit, 0, -4);
    ball(a, 1.8, skin, 0, -9.5);
    a.rotation.x = -1.2; // hands on the console
    o.add(a);
    return a;
  });
  scene.add(o);
  return { o, arms };
};

// robot spots (feet), taken from the reference art; live agents fill them in this order
const SPOTS = [
  [196, 113], [297, 121], [163, 134], [327, 115], [131, 188], [341, 196], [219, 92], [277, 88], [171, 96], [93, 128],
  [366, 180], [58, 162], [68, 212], [441, 182], [105, 236], [163, 201], [188, 262], [250, 262], [332, 262], [356, 262],
  [147, 260],
];
const bots = SPOTS.map(robot);
const crew = [
  [-16, -20, "#8a5a3a"],
  [-24, 14, "#4a3328"],
  [16, -22, "#2b2233"],
].map(([u, v, hair]) => human(u, v, hair));
crew.forEach(({ o }, i) => (o.rotation.y = i == 2 ? Math.PI : -Math.PI / 2)); // each faces their console

const agents = new Map();
let place = localStorage.getItem("hqplace");
if (!PLACES[place]) place = "space";

const EYE = { work: "#7cfc9a", meet: "#ffd166", idle: "#38a8c8" };
const draw = (s) => {
  const live = [...agents.values()];
  bots.forEach((b, i) => {
    const state = live[i]?.state;
    b.eye.emissive.set(EYE[state] || EYE.work);
    b.body.position.y = Math.sin(s * 2 + i) * 0.5;
    const up = state == "work" || Math.sin(s * 0.6 + i * 2.3) > 0.93;
    b.arms.forEach((a, k) => {
      a.rotation.x = up && state == "work" ? -1.6 + Math.sin(s * 8 + i + k * 3) * 0.4 : 0;
      a.rotation.z = (k ? 1 : -1) * (up && state != "work" && k == i % 2 ? 2.4 : 0.15);
    });
  });
  crew.forEach(({ arms }, i) => arms.forEach((a, k) => (a.rotation.x = -1.2 + Math.sin(s * 6 + i * 2 + k * 3) * 0.1)));
  panels.forEach((o, i) => {
    o.position.y = Math.sin(s + i) * 0.8;
    o.material.opacity = 0.84 + Math.sin(s * 3 + i * 5) * 0.06;
  });
  spinners.forEach((o) => (o.rotation.y = s * 8));
  composer.render();
};

const drawTags = () => {
  const list = [...agents.values()].slice(0, SPOTS.length);
  tags.replaceChildren(
    ...list.map((a, i) => {
      const e = document.createElement("span");
      e.textContent = a.name + (a.text ? " · " + a.text : "");
      e.style.left = SPOTS[i][0] / 4.8 + "%";
      e.style.top = (SPOTS[i][1] - 40) / 2.7 + "%";
      return e;
    }),
  );
  if (window.BRIDGE_TOKEN) stat.textContent = "🟢 agent ที่ทำงานอยู่ตอนนี้: " + agents.size;
  if (still) draw(0);
};

new ResizeObserver(() => {
  const w = cv.clientWidth,
    h = cv.clientHeight,
    d = Math.min(2, devicePixelRatio || 1);
  if (!w || !h) return;
  renderer.setPixelRatio(d);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(d);
  composer.setSize(w, h);
  draw(performance.now() / 1000);
}).observe(cv);

document.getElementById("places").append(
  ...Object.entries(PLACES).map(([id, p]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = p.name;
    b.setAttribute("aria-pressed", id == place);
    b.onclick = () => {
      place = id;
      localStorage.setItem("hqplace", id);
      [...b.parentNode.children].forEach((o) => o.setAttribute("aria-pressed", o == b));
      buildRoom(p);
      draw(performance.now() / 1000);
    };
    return b;
  }),
);

buildRoom(PLACES[place]);
draw(0);
let last = 0;
if (!still)
  requestAnimationFrame(function frame(ms) {
    if (ms - last > 32) draw((last = ms) / 1000); // ~30 fps is enough for idle motion
    requestAnimationFrame(frame);
  });

if (window.BRIDGE_TOKEN) {
  const es = new EventSource("/events?token=" + BRIDGE_TOKEN);
  es.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t == "snap") {
      agents.clear();
      m.agents.forEach((a) => agents.set(a.id, a));
    } else if (m.t == "upd") agents.set(m.agent.id, m.agent);
    else if (m.t == "gone") agents.delete(m.id);
    drawTags();
  };
  es.onerror = () => (stat.textContent = "⚠️ ขาดการเชื่อมต่อ (กำลังต่อใหม่)");
  drawTags();
} else stat.textContent = "โหมดตัวอย่าง (รัน node bridge.js เพื่อดู agent จริง)";
