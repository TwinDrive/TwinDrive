/* Intro screen, shown once per browser session: a VF3-like car turns on a city street. A vertical split sweeps across it:
   left of the line the "real" render, right of it the same scene as CARLA sees it (semantic segmentation + LiDAR rings).
   three.js comes from the CDN via the import map in index.html; offline, the CSS gradient stays as background. */
(function () {
  "use strict";
  const KEY = "td-intro-seen";
  const el = document.getElementById("intro");
  let seen = false;
  try { seen = sessionStorage.getItem(KEY) === "1"; } catch (e) { /* storage blocked: show it */ }
  if (seen) { el.remove(); return; }

  const root = document.documentElement;
  root.classList.add("intro-on");
  let closed = false, stop = () => {};
  const close = () => {
    if (closed) return;
    closed = true;
    try { sessionStorage.setItem(KEY, "1"); } catch (e) { /* ignore */ }
    root.classList.remove("intro-on");
    el.classList.add("leaving");
    removeEventListener("keydown", onKey);
    setTimeout(() => { stop(); el.remove(); }, 750);
  };
  const onKey = (e) => { if (["Enter", "Escape", " ", "ArrowDown", "PageDown"].includes(e.key)) { e.preventDefault(); close(); } };
  addEventListener("keydown", onKey);
  el.querySelector(".intro-enter").addEventListener("click", close);
  el.addEventListener("wheel", (e) => { if (e.deltaY > 0) close(); }, { passive: true });
  let y0 = 0;
  el.addEventListener("touchstart", (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener("touchend", (e) => { if (y0 - e.changedTouches[0].clientY > 40) close(); }, { passive: true });

  Promise.all([
    import("three"),
    import("three/addons/geometries/RoundedBoxGeometry.js"),
    import("three/addons/environments/RoomEnvironment.js"),
  ]).then(([THREE, { RoundedBoxGeometry }, { RoomEnvironment }]) => {
    if (!closed) stop = start(THREE, RoundedBoxGeometry, RoomEnvironment);
  }).catch(() => {});

  function start(THREE, RoundedBoxGeometry, RoomEnvironment) {
    const canvas = el.querySelector("canvas");
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const real = new THREE.Scene(), sim = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 400);

    // ---------- "real" look: dusk sky, fog, sun, reflections ----------
    const sky = document.createElement("canvas");
    sky.width = 2; sky.height = 256;
    const sg = sky.getContext("2d"), grad = sg.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#0a1636"); grad.addColorStop(0.55, "#33598f"); grad.addColorStop(1, "#9fb8d6");
    sg.fillStyle = grad; sg.fillRect(0, 0, 2, 256);
    real.background = new THREE.CanvasTexture(sky);
    real.background.colorSpace = THREE.SRGBColorSpace;
    real.fog = new THREE.Fog(0x6f8db5, 30, 140);
    real.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    real.environmentIntensity = 0.55;
    real.add(new THREE.HemisphereLight(0xa9c2ff, 0x2a2c36, 1.1));
    const sun = new THREE.DirectionalLight(0xffd6a8, 2.6);
    sun.position.set(-12, 14, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 50 });
    sun.shadow.bias = -0.0005;
    real.add(sun);

    // ---------- CARLA look: CityScapes palette CARLA uses for its semantic camera ----------
    const SEG = { road: 0x804080, line: 0x9dea32, side: 0xf423e8, ground: 0x510051, building: 0x464646,
      pole: 0x999999, veg: 0x6b8e23, car: 0x00008e, sky: 0x4682b4 };
    sim.background = new THREE.Color(SEG.sky);
    sim.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1.2));
    const simSun = new THREE.DirectionalLight(0xffffff, 0.9);
    simSun.position.copy(sun.position);
    sim.add(simSun);
    const segMat = {};
    const seg = (k) => segMat[k] || (segMat[k] = new THREE.MeshLambertMaterial({ color: SEG[k], emissive: SEG[k], emissiveIntensity: 0.5, toneMapped: false }));

    // every object exists twice: one mesh per scene, same geometry
    const pair = () => { const p = { real: new THREE.Group(), sim: new THREE.Group() }; real.add(p.real); sim.add(p.sim); return p; };
    const add = (p, geo, mat, k, x, y, z, rot) => {
      for (const [g, m] of [[p.real, mat], [p.sim, seg(k)]]) {
        const o = new THREE.Mesh(geo, m);
        o.position.set(x, y, z);
        if (rot) o.rotation.set(rot[0], rot[1], rot[2]);
        o.castShadow = o.receiveShadow = m === mat;
        g.add(o);
      }
    };
    const std = (color, o) => new THREE.MeshStandardMaterial(Object.assign({ color }, o));

    // ---------- car: VF3 proportions (3.19 x 1.68 x 1.62 m), front = +x ----------
    const car = pair();
    const rb = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 4, r);
    const paint = new THREE.MeshPhysicalMaterial({ color: 0xf0bf2a, roughness: 0.32, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.06 });
    const roofMat = new THREE.MeshPhysicalMaterial({ color: 0xf2f2ef, roughness: 0.3, clearcoat: 1 });
    const black = std(0x232529, { roughness: 0.7 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b121c, roughness: 0.04, metalness: 0.3, clearcoat: 1 });
    const chrome = std(0xffffff, { metalness: 1, roughness: 0.12 });
    const lamp = std(0xffffff, { emissive: 0xe4f2ff, emissiveIntensity: 3 });
    const tail = std(0x330000, { emissive: 0xff2020, emissiveIntensity: 2.2 });
    const tire = std(0x141414, { roughness: 0.9 });
    const rim = std(0x8d939b, { metalness: 0.85, roughness: 0.3 });
    add(car, rb(3.1, 0.66, 1.6, 0.16), paint, "car", 0, 0.81, 0);               // body
    add(car, rb(2.2, 0.52, 1.5, 0.1), glass, "car", -0.15, 1.38, 0);             // greenhouse
    add(car, rb(2.32, 0.09, 1.56, 0.04), roofMat, "car", -0.15, 1.67, 0);       // white roof
    add(car, new THREE.BoxGeometry(0.1, 0.5, 1.53), paint, "car", -0.1, 1.38, 0); // B pillar
    add(car, new THREE.BoxGeometry(0.24, 0.5, 1.53), paint, "car", -0.98, 1.38, 0); // C pillar, off the rear glass plane
    for (const sx of [1, -1]) add(car, rb(0.3, 0.42, 1.64, 0.1), black, "car", sx * 1.44, 0.5, 0); // bumpers
    add(car, new THREE.BoxGeometry(1.1, 0.2, 1.58), black, "car", 0, 0.46, 0);  // sill between wheels
    add(car, rb(0.06, 0.3, 1.48, 0.03), black, "car", 1.55, 0.94, 0);            // front band
    for (const sz of [1, -1]) {
      add(car, rb(0.05, 0.12, 0.32, 0.03), lamp, "car", 1.58, 0.95, sz * 0.55);   // headlamps
      add(car, new THREE.BoxGeometry(0.03, 0.035, 0.52), chrome, "car", 1.59, 0.97, sz * 0.27, [-sz * 0.26, 0, 0]); // V
      add(car, new THREE.BoxGeometry(0.04, 0.1, 0.26), tail, "car", -1.56, 0.97, sz * 0.6);
      add(car, rb(0.12, 0.14, 0.1, 0.03), black, "car", 0.78, 1.22, sz * 0.84);  // mirrors
      for (const sx of [1, -1]) {
        add(car, new THREE.CylinderGeometry(0.33, 0.33, 0.22, 32), tire, "car", sx * 1.04, 0.33, sz * 0.71, [Math.PI / 2, 0, 0]);
        add(car, new THREE.CylinderGeometry(0.21, 0.21, 0.23, 24), rim, "car", sx * 1.04, 0.33, sz * 0.71, [Math.PI / 2, 0, 0]);
        add(car, new THREE.TorusGeometry(0.42, 0.08, 10, 24, Math.PI), black, "car", sx * 1.04, 0.33, sz * 0.8); // arch flares
      }
    }
    add(car, new THREE.BoxGeometry(0.02, 0.12, 0.42), roofMat, "car", 1.6, 0.52, 0); // plate

    // ---------- street: 3 lanes along x, sidewalks, buildings, poles, trees ----------
    const city = pair();
    const L = 280, rnd = mulberry(7);
    add(city, new THREE.PlaneGeometry(600, 600), std(0x34373b, { roughness: 1 }), "ground", 0, -0.02, 0, [-Math.PI / 2, 0, 0]);
    add(city, new THREE.PlaneGeometry(L, 10.5), std(0x2b2e33, { roughness: 0.85 }), "road", 0, 0, 0, [-Math.PI / 2, 0, 0]);
    const paintMat = std(0xe8e8e2, { roughness: 0.6 });
    const flat = [-Math.PI / 2, 0, 0];
    for (const sz of [1, -1]) {
      add(city, new THREE.BoxGeometry(L, 0.15, 4), std(0x8f8f8a, { roughness: 0.9 }), "side", 0, 0.075, sz * 7.25);
      add(city, new THREE.PlaneGeometry(L, 0.15), paintMat, "line", 0, 0.01, sz * 5, flat);
      const dash = new THREE.PlaneGeometry(3, 0.15);
      for (let x = -L / 2; x < L / 2; x += 7.5) add(city, dash, paintMat, "line", x, 0.01, sz * 1.75, flat);
    }
    const stripe = new THREE.PlaneGeometry(3.5, 0.5);
    for (let z = -4.5; z <= 4.5; z += 1) add(city, stripe, paintMat, "line", -11, 0.01, z, flat); // zebra crossing

    const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 6.5, 8), armGeo = new THREE.BoxGeometry(0.12, 0.12, 1.6);
    const headGeo = new THREE.BoxGeometry(0.6, 0.1, 0.3), poleMat = std(0x4a4d52, { metalness: 0.6, roughness: 0.5 });
    const headMat = std(0xffffff, { emissive: 0xffd9a0, emissiveIntensity: 4 });
    const trunk = new THREE.CylinderGeometry(0.12, 0.16, 2.4, 6), crown = new THREE.IcosahedronGeometry(1.4, 0);
    const trunkMat = std(0x4a3626), leafMat = std(0x3d6b35, { flatShading: true, roughness: 0.9 });
    for (const sz of [1, -1]) {
      for (let x = -L / 2 + 6; x < L / 2; x += 20) {
        add(city, poleGeo, poleMat, "pole", x, 3.25, sz * 5.7);
        add(city, armGeo, poleMat, "pole", x, 6.4, sz * 5.0);
        add(city, headGeo, headMat, "pole", x, 6.32, sz * 4.3);
      }
      for (let x = -L / 2 + 1; x < L / 2; x += 10) {
        add(city, trunk, trunkMat, "veg", x, 1.2, sz * 8.2);
        add(city, crown, leafMat, "veg", x, 3.2, sz * 8.2, [0, rnd() * 3, 0]);
      }
    }

    // windows: one texture of lit / dark panes, repeated per building at ~3 m per pane
    const win = (lit) => {
      const c = document.createElement("canvas"), g = c.getContext("2d"), r = mulberry(3); // same seed: lit panes line up
      c.width = c.height = 256;
      g.fillStyle = lit ? "#000" : "#bdbdb6"; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        const on = r() < 0.35;
        g.fillStyle = lit ? (on ? "#ffe2a8" : "#000") : (on ? "#d9c7a0" : "#22303f");
        g.fillRect(i * 32 + 6, j * 32 + 6, 20, 22);
      }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (!lit) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const wallTex = win(false), litTex = win(true);
    const tints = [0xffffff, 0xe6ddd0, 0xd3dbe6, 0xcfcfcf, 0xf0e6da];
    for (const sz of [1, -1]) {
      for (let x = -L / 2; x < L / 2;) {
        const w = 7 + rnd() * 9, h = 9 + rnd() * rnd() * 45, d = 10 + rnd() * 8;
        const map = wallTex.clone(), em = litTex.clone();
        map.repeat.set(w / 24, h / 24); em.repeat.copy(map.repeat);
        const m = std(tints[(rnd() * tints.length) | 0], { map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.8 });
        add(city, new THREE.BoxGeometry(w - 0.6, h, d), m, "building", x + w / 2, h / 2, sz * (10 + d / 2));
        x += w;
      }
    }

    // LiDAR rings around the car, sim side only; beams stop at the building line
    const pts = [], cols = [], col = new THREE.Color();
    for (let i = 0; i < 36; i++) {
      const r = 2.4 + i * 0.35 + i * i * 0.028;
      for (let a = 0; a < Math.PI * 2; a += 0.006) {
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (Math.abs(z) > 9.9) continue;
        pts.push(x, Math.abs(z) > 5.25 ? 0.17 : 0.03, z);
        col.setHSL(0.13 + 0.42 * (r / 50), 1, 0.6);
        cols.push(col.r, col.g, col.b);
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    lg.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    sim.add(new THREE.Points(lg, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, toneMapped: false })));

    // ---------- loop ----------
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0, H = 0;
    const resize = () => {
      W = el.clientWidth; H = el.clientHeight;
      renderer.setSize(W, H, false);
      const aspect = W / H, p = aspect < 1; // portrait: step back down the road so the whole car fits
      camera.aspect = aspect;
      camera.fov = p ? 40 : 35;
      camera.position.set(p ? 14 : 9, p ? 1.9 : 1.35, p ? 4.2 : 3.4); // stays over the road, clear of the trees
      camera.lookAt(0, p ? 0.3 : 0.6, 0);
      camera.updateProjectionMatrix();
    };
    resize();
    addEventListener("resize", resize);

    const ease = (x) => x * x * (3 - 2 * x);
    // 14 s loop: real, wipe to CARLA, CARLA, wipe back. split = share of the screen still "real"
    const splitAt = (t) => {
      const p = (t % 14) / 14;
      if (p < 0.25) return 1;
      if (p < 0.5) return 1 - ease((p - 0.25) / 0.25);
      if (p < 0.75) return 0;
      return ease((p - 0.75) / 0.25);
    };
    const t0 = performance.now();
    let raf = 0;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const t = reduce ? 5 : (now - t0) / 1000;
      car.real.rotation.y = car.sim.rotation.y = 0.5 + t * 0.32;
      const s = reduce ? 0.5 : splitAt(t), cut = Math.round(s * W);
      el.style.setProperty("--split", `${cut}px`);
      renderer.setScissorTest(true);
      renderer.setViewport(0, 0, W, H);
      if (cut > 0) { renderer.setScissor(0, 0, cut, H); renderer.render(real, camera); }
      if (cut < W) { renderer.setScissor(cut, 0, W - cut, H); renderer.render(sim, camera); }
    };
    raf = requestAnimationFrame(frame);
    el.classList.add("live");

    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("resize", resize);
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }

  // tiny seeded RNG so the city looks the same on every visit
  function mulberry(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
})();
