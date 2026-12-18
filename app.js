/* TwinDrive web demo: static pages over data/summary.js (numbers) and data/scenes/*.js (images, LiDAR, boxes). */
(function () {
  "use strict";
  const S = TD.summary;
  const $ = (sel, el = document) => el.querySelector(sel);
  const app = $("#app");

  // ---------- language ----------
  // tr(vi, en) keeps both versions of a text side by side; static text in index.html carries its English in data-en
  const LANG_KEY = "twindrive-lang";
  let lang = "vi";
  try {
    if (localStorage.getItem(LANG_KEY) === "en") lang = "en";
  } catch (e) {} // storage blocked: the choice lasts until the page is closed
  const tr = (vi, en) => (lang === "en" ? en : vi);
  function applyLang() {
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-en]").forEach((el) => {
      if (el.dataset.vi === undefined) el.dataset.vi = el.textContent;
      el.textContent = el.dataset[lang];
    });
    document
      .querySelectorAll("#lang button")
      .forEach((b) => b.setAttribute("aria-pressed", b.dataset.lang === lang));
    setLabels();
  }
  $("#lang").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.dataset.lang === lang) return;
    lang = b.dataset.lang;
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch (e) {}
    const y = window.scrollY;
    resume = snapshot && snapshot();
    applyLang();
    route();
    resume = null;
    setTimeout(() => window.scrollTo(0, y)); // after the explorer has rendered its cached scene
  });

  // ---------- formatting ----------
  const f = (x, d = 3) =>
    x == null || Number.isNaN(x) ? "–" : Number(x).toFixed(d);
  const n = (x) =>
    x == null
      ? "–"
      : Math.round(x)
          .toString()
          .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const pct = (x, d = 1) => (x == null ? "–" : Number(x).toFixed(d) + "%");
  const esc = (s) =>
    String(s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );
  const short = (s) => s.replace("scene-", "");
  // secondary explanations stay hidden behind an (i) button; native <details> keeps it keyboard-accessible
  const info = (t) =>
    `<details class="info"><summary aria-label="${tr("Xem giải thích", "Show explanation")}" title="${tr("Xem giải thích", "Show explanation")}">i</summary><div class="pop">${t}</div></details>`;
  const head = (tag, t, more) =>
    `<div class="sec-h"><${tag}>${t}</${tag}>${more ? info(more) : ""}</div>`;
  const pageHead = (t, lead, more) =>
    `<div class="page-head">${head("h1", t, more)}${lead ? `<p>${lead}</p>` : ""}</div>`;
  const closeInfo = (keep) =>
    document.querySelectorAll("details.info[open]").forEach((d) => {
      if (!d.contains(keep)) d.open = false;
    });
  document.addEventListener("click", (e) => closeInfo(e.target));
  document.addEventListener("scroll", () => closeInfo(null), true);
  // popup is position:fixed so tables (overflow-x) and image panels don't clip it; place it under the (i), flip up near the bottom
  document.addEventListener(
    "toggle",
    (e) => {
      const d = e.target;
      if (!d.matches || !d.matches("details.info") || !d.open) return;
      const r = d.firstElementChild.getBoundingClientRect(),
        p = d.lastElementChild;
      p.style.left = `${Math.max(8, Math.min(r.left - 8, innerWidth - p.offsetWidth - 8))}px`;
      const below = r.bottom + 6;
      p.style.top = `${below + p.offsetHeight > innerHeight ? Math.max(8, r.top - 6 - p.offsetHeight) : below}px`;
    },
    true,
  );
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const noCone = (r, key) => mean(r.classes.filter((k) => k !== "traffic_cone").map((k) => r[key][k]));

  const HIDDEN = ["bicycle"]; // chỉ 15 vật, AP quá nhiễu để đọc; mAP vẫn tính cả lớp này
  const LOC = {
    "singapore-onenorth": "Singapore, One North",
    "singapore-queenstown": "Singapore, Queenstown",
    "singapore-hollandvillage": "Singapore, Holland Village",
    "boston-seaport": "Boston, Seaport",
  };
  const ICON = {
    clear: "☀️",
    rain: "🌧️",
    fog: "🌫️",
    night: "🌙",
    glare: "🔆",
    none: "🛣️",
    static_car: "🚗",
    debris: "📦",
    ped_dart: "🚶",
    nuscenes: "📷",
    yaw10_up30: "↗️",
    town10: "🏙️",
    town12: "⛰️",
  };
  // display names, rebuilt by setLabels() whenever the language changes
  let CLS, GROUP, DIMS, CORR, SEV, HZ;
  function setLabels() {
    CLS = {
      car: tr("Ô tô", "Car"),
      truck: tr("Xe tải", "Truck"),
      bus: tr("Xe buýt", "Bus"),
      pedestrian: tr("Người đi bộ", "Pedestrian"),
      motorcycle: tr("Xe máy", "Motorcycle"),
      bicycle: tr("Xe đạp", "Bicycle"),
      traffic_cone: tr("Cọc tiêu", "Traffic cone"),
      barrier: tr("Rào chắn", "Barrier"),
    };
    GROUP = [
      [tr("Xe", "Vehicle"), "#16a34a"],
      [tr("Người", "Human"), "#ea8a00"],
      [tr("Vật nguy hiểm chèn thêm", "Inserted hazard"), "#db2777"],
      [tr("Vật khác", "Other"), "#0891b2"],
    ];
    DIMS = {
      weather: {
        label: tr("Thời tiết", "Weather"),
        def: "clear",
        opts: {
          clear: tr("Trời quang", "Clear"),
          rain: tr("Mưa", "Rain"),
          fog: tr("Sương mù", "Fog"),
          night: tr("Ban đêm", "Night"),
          glare: tr("Chói nắng", "Sun glare"),
        },
      },
      hazard: {
        label: tr("Tình huống", "Hazard"),
        def: "none",
        opts: {
          none: tr("Không chèn", "None"),
          static_car: tr("Xe hỏng trong làn", "Broken-down car in lane"),
          debris: tr("Thùng carton rơi", "Fallen cardboard box"),
          ped_dart: tr("Người lao ra đường", "Pedestrian darting out"),
        },
      },
      rig: {
        label: tr("Góc camera", "Camera rig"),
        def: "nuscenes",
        opts: {
          nuscenes: tr("Rig gốc nuScenes", "Original nuScenes rig"),
          yaw10_up30: tr("Lệch 10°, cao thêm 30 cm", "Rotated 10°, raised 30 cm"),
        },
      },
      map: {
        label: tr("Bản đồ CARLA", "CARLA map"),
        def: "town10",
        opts: { town10: "Town10", town12: "Town12" },
      },
    };
    CORR = {
      motion_blur: tr("Mờ chuyển động", "Motion blur"),
      beam_missing: tr("Mất tia LiDAR", "Missing LiDAR beams"),
      fog: tr("Sương mù (LiDAR)", "Fog (LiDAR)"),
      cross_sensor: tr("Đổi sang LiDAR ít tia", "Fewer-beam LiDAR"),
    };
    SEV = { light: tr("nhẹ", "light"), moderate: tr("vừa", "moderate"), heavy: tr("nặng", "heavy") };
    HZ = {
      static_car: tr("Xe hỏng", "Broken-down car"),
      debris: tr("Thùng carton", "Cardboard box"),
      ped_dart: tr("Người lao ra", "Darting pedestrian"),
    };
  }

  const sceneNames = Object.keys(S.scenes).sort();
  const nightScenes = new Set(
    sceneNames.filter((s) => S.scenes[s].variants === 9),
  ); // night scenes have no night/glare variants
  const det = S.detector;

  function spearman(a, b) {
    const rank = (v) => {
      const o = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]);
      const r = [];
      o.forEach(([, i], k) => (r[i] = k + 1));
      return r;
    };
    const ra = rank(a),
      rb = rank(b),
      m = a.length;
    return (
      1 -
      (6 * ra.reduce((s, r, i) => s + (r - rb[i]) ** 2, 0)) / (m * (m * m - 1))
    );
  }
  const roboCells = [];
  for (const c in S.robo3d)
    for (const s in S.robo3d[c]) roboCells.push({ c, s, ...S.robo3d[c][s] });
  const rho = spearman(
    roboCells.map((x) => x.mAP_real),
    roboCells.map((x) => x.mAP_sim),
  );
  const totals = { variants: 0, frames: 0 };
  for (const s of sceneNames) {
    totals.variants += S.scenes[s].variants;
    totals.frames += S.scenes[s].frames;
  }

  // ---------- routing ----------
  const pages = {
    "tong-quan": overview,
    "kham-pha": explore,
    "danh-gia": scorecard,
    "vi-sao": gap,
    "phuong-phap": method,
    qa: qaPage,
  };
  let cleanup = null;
  let snapshot = null, // set by a page that has state to keep when the language changes
    resume = null;
  function route() {
    const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
    const page = pages[path] ? path : "tong-quan";
    document
      .querySelectorAll("#nav a")
      .forEach((a) => a.classList.toggle("active", a.dataset.page === page));
    if (cleanup) {
      cleanup();
      cleanup = null;
    }
    snapshot = null;
    app.innerHTML = "";
    TD.intro(page === "tong-quan");
    pages[page](new URLSearchParams(query || ""));
    if (!query) window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);

  const html = (s) => {
    app.insertAdjacentHTML("beforeend", s);
    return app.lastElementChild;
  };

  // ---------- 1. overview ----------
  function overview() {
    const a = det.all;
    html(`<section class="hero">
      <div>
        <h1>${tr("Dựng lại cảnh lái xe thật trong mô phỏng, rồi đo xem bản sao giống thật đến đâu", "Rebuild real driving scenes in simulation, then measure how close the twin is to reality")}</h1>
        <div class="lead">${tr("10 đoạn lái xe thật của nuScenes, dựng lại trong CARLA, thêm biến thể và tự gán nhãn.", "10 real nuScenes driving clips, rebuilt in CARLA, extended with variants and labeled automatically.")}
        ${info(tr("Mỗi đoạn dài 20 giây, có camera, LiDAR, radar và nhãn 3D. Bản sao được sinh thêm biến thể thời tiết, góc camera và tình huống nguy hiểm; mọi khung hình được tự gán nhãn.", "Each clip is 20 seconds long, with camera, LiDAR, radar and 3D labels. The twin adds weather, camera-rig and hazard variants; every frame is labeled automatically."))}</div>
        <div class="actions"><a class="btn primary" href="#/kham-pha">${tr("Xem cảnh thật cạnh bản sao", "Compare real scenes with their twins")}</a><a class="btn" href="#/danh-gia">${tr("Xem kết quả đánh giá", "See the evaluation")}</a></div>
      </div>
      <div class="card">
        ${head("h4", tr("Dự án trả lời ba câu hỏi", "The project answers three questions"), tr("<ul><li><b>Dựng lại:</b> xe, người và cảm biến có đặt đúng chỗ như cảnh thật không.</li><li><b>Nhãn:</b> nhãn nào máy thấy được thì giữ, nhãn bị che hoàn toàn thì bỏ.</li><li><b>Model AI:</b> chạy cùng một detector trên cả hai rồi so điểm.</li></ul>", "<ul><li><b>Reconstruction:</b> are vehicles, people and sensors placed where they were in the real scene?</li><li><b>Labels:</b> keep labels the sensors can see, drop those that are fully occluded.</li><li><b>AI model:</b> run the same detector on both and compare the scores.</li></ul>"))}
        <ol style="margin:0;padding-left:20px;color:var(--ink)">
          <li style="margin-bottom:8px"><b>${tr("Dựng lại được không?", "Can the scene be rebuilt?")}</b></li>
          <li style="margin-bottom:8px"><b>${tr("Nhãn tự động có dùng được không?", "Are the automatic labels usable?")}</b></li>
          <li><b>${tr("Model AI thấy bản sao như thấy cảnh thật không?", "Does an AI model see the twin the way it sees the real scene?")}</b></li>
        </ol>
      </div>
    </section>`);
    html(`<section class="grid g3">
      ${kpi(sceneNames.length, tr("cảnh lái xe thật được dựng lại", "real driving scenes rebuilt"), tr("nuScenes mini, Boston và Singapore, ngày và đêm", "nuScenes mini, Boston and Singapore, day and night"))}
      ${kpi(totals.variants, tr("biến thể mô phỏng", "simulated variants"), tr("thời tiết, góc camera, tình huống nguy hiểm", "weather, camera rig, hazards"))}
      ${kpi(n(totals.frames), tr("khung hình có nhãn ở lượt trời quang", "labeled frames in the clear-weather pass"), tr("mỗi cảnh 20 giây, 10 khung mỗi giây", "20 seconds per scene, 10 frames per second"))}
      ${kpi(n(S.total.after.all), tr("nhãn 3D giữ lại sau khi lọc", "3D labels kept after filtering"), tr(`từ ${n(S.total.before.all)} nhãn; bỏ nhãn không có pixel và không có điểm LiDAR`, `out of ${n(S.total.before.all)} labels; labels with no pixels and no LiDAR points are dropped`))}
      <div class="card kpi"><div class="v"><span class="real-t">${f(a.mAP_real)}</span><span class="vs">${tr("thật", "real")}</span> <span class="sim-t">${f(a.mAP_sim)}</span><span class="vs">sim</span></div>
        <div class="l">${tr("mAP của detector PointPillars", "mAP of the PointPillars detector")} ${info(tr(`Cùng một model, ${a.frames} khung có nhãn gốc, chênh ${f(a.gap)}.`, `Same model, ${a.frames} frames with original labels, gap ${f(a.gap)}.`))}</div></div>
      ${kpi(f(rho, 2), tr("tương quan thứ hạng khi làm hỏng dữ liệu", "rank correlation under data corruption"), tr("Spearman giữa mAP thật và sim trên 12 kiểu nhiễu; 1.00 là cùng thứ tự", "Spearman between real and sim mAP over 12 corruptions; 1.00 means the same order"))}
    </section>`);
    html(`<section>${head("h2", tr("Quy trình", "Pipeline"), tr("Mỗi bước là một script trong repo; trang này chỉ đọc kết quả các bước đó.", "Each step is a script in the repo; this page only reads their results."))}
      <div class="pipeline">
        ${step(1, tr("Dữ liệu thật", "Real data"), tr("nuScenes mini: 6 camera, 1 LiDAR, 5 radar, nhãn 3D có sẵn.", "nuScenes mini: 6 cameras, 1 LiDAR, 5 radars, with 3D labels."))}
        ${step(2, tr("Chọn chỗ trên bản đồ", "Find a place on the map"), tr("Tìm đoạn đường CARLA khớp quỹ đạo xe thật nhất.", "Find the CARLA road that best fits the real car's trajectory."))}
        ${step(3, tr("Phát lại", "Replay"), tr("Xe ego và mọi xe, người khác chạy lại đúng quỹ đạo; cảm biến gắn như xe thật.", "The ego car and all other vehicles and people follow their real trajectories; sensors are mounted as on the real car."), true)}
        ${step(4, tr("Sinh biến thể", "Generate variants"), tr("Mưa, sương, đêm, chói nắng; lệch camera; chèn xe hỏng, thùng rơi, người lao ra.", "Rain, fog, night, sun glare; shifted cameras; a broken-down car, a fallen box or a darting pedestrian."), true)}
        ${step(5, tr("Gán nhãn tự động", "Label automatically"), tr("Giữ nhãn có pixel hoặc điểm LiDAR, bỏ nhãn bị che hoàn toàn.", "Keep labels with pixels or LiDAR points, drop fully occluded ones."), true)}
        ${step(6, tr("Đánh giá", "Evaluate"), tr("So vị trí, cảm biến, điểm detector và độ bền giữa thật và sim.", "Compare positions, sensors, detector scores and robustness between real and sim."))}
      </div>
      <div class="legend" style="margin-top:10px"><span><span class="sw" style="background:var(--sim-soft);border:1px solid var(--sim)"></span>${tr("Bước chạy trong CARLA", "Step that runs in CARLA")}</span></div>
    </section>`);
    const iouOk = sceneNames.filter(
      (s) => S.scenes[s].bev_iou_car >= 0.9,
    ).length;
    const bar = S.assets.barrier;
    const t10 = S.towns.town10.all,
      t12 = S.towns.town12.all;
    html(`<section><h2>${tr("Ba điều rút ra", "Three takeaways")}</h2><div class="grid g3">
      <div class="card finding"><div class="h">${tr("Vị trí vật khớp tốt", "Object positions match well")}</div>
        <div class="big">${iouOk}/${sceneNames.length}</div>
        <div class="t">${tr("cảnh có BEV IoU ô tô ≥ 0.9", "scenes with car BEV IoU ≥ 0.9")} ${info(tr("BEV IoU là độ trùng khung xe sim và thật khi nhìn từ trên xuống. Cảm biến đếm điểm trên vật cùng cỡ với xe thật.", "BEV IoU is the overlap of the sim and real car boxes seen from above. The sensors also return a similar number of points per object as on the real car."))}</div></div>
      <div class="card finding"><div class="h">${tr("Detector thấy sim khó hơn thật", "The detector finds sim harder than real")}</div>
        <div class="big"><span class="real-t">${f(det.all.mAP_real)}</span> → <span class="sim-t">${f(det.all.mAP_sim)}</span></div>
        <div class="t">${tr("mAP thật → sim, chủ yếu do mô hình 3D", "mAP real → sim, mostly because of the 3D models")} ${info(tr(`Lớp rào chắn rơi từ ${f(bar.AP_real)} xuống ${f(bar.AP_sim)} vì mô hình 3D của CARLA ngắn hơn thật ${f(bar.abs_err_lwh[0], 2)} m. Chuyện riêng về bản đồ: trên 3 cảnh, bỏ lớp cọc tiêu, đổi sang Town12 giảm chênh lệch từ ${f(noCone(t10, "AP_real") - noCone(t10, "AP_sim"))} xuống ${f(noCone(t12, "AP_real") - noCone(t12, "AP_sim"))}.`, `The barrier class falls from ${f(bar.AP_real)} to ${f(bar.AP_sim)} because CARLA's 3D model is ${f(bar.abs_err_lwh[0], 2)} m shorter than the real one. The map matters separately: on 3 scenes, without the traffic cone class, switching to Town12 reduces the gap from ${f(noCone(t10, "AP_real") - noCone(t10, "AP_sim"))} to ${f(noCone(t12, "AP_real") - noCone(t12, "AP_sim"))}.`))}</div></div>
      <div class="card finding"><div class="h">${tr("Bản sao giữ đúng thứ tự độ bền", "The twin preserves the robustness order")}</div>
        <div class="big">ρ = ${f(rho, 2)}</div>
        <div class="t">${tr("tương quan thứ hạng thật–sim trên 12 kiểu nhiễu", "real–sim rank correlation over 12 corruptions")} ${info(tr("Khi làm hỏng LiDAR theo 12 kiểu (Robo3D), mAP thật và sim giảm theo cùng thứ tự (Spearman, 1.00 là giống hệt). Bản sao dùng được để so sánh độ bền của model.", "When LiDAR is corrupted in 12 ways (Robo3D), real and sim mAP drop in nearly the same order (Spearman, 1.00 is identical). The twin can be used to compare model robustness."))}</div></div>
    </div><p style="margin-top:14px"><a href="#/vi-sao">${tr("Xem phân tích vì sao sim khác thật →", "See why sim differs from real →")}</a></p></section>`);
  }
  const kpi = (v, l, s) =>
    `<div class="card kpi"><div class="v">${v}</div><div class="l">${l} ${s ? info(s) : ""}</div></div>`;
  const step = (i, t, d, accent) =>
    `<div class="step${accent ? " accent" : ""}"><div class="n">${tr("Bước", "Step")} ${i}</div><div class="t">${t}</div><div class="d">${d}</div></div>`;

  // ---------- 2. explorer ----------
  function parseVariant(v) {
    if (v.startsWith("town12-")) {
      const [, hazard, weather] = v.split("-");
      return { map: "town12", rig: "nuscenes", hazard, weather };
    }
    const [rig, hazard, weather] = v.split("-");
    return { map: "town10", rig, hazard, weather };
  }
  const variantName = (st) =>
    `${st.map === "town12" ? "town12" : st.rig}-${st.hazard}-${st.weather}`;
  const describe = (st) =>
    ["weather", "hazard", "rig", "map"]
      .map((d) => DIMS[d].opts[st[d]])
      .join(" · ");

  function loadScene(name) {
    if (TD.scenes[name]) return Promise.resolve(TD.scenes[name]);
    return new Promise((res) => {
      const s = document.createElement("script");
      s.src = `data/scenes/${name}.js`;
      s.onload = () => res(TD.scenes[name] || null);
      s.onerror = () => res(null);
      document.body.appendChild(s);
    });
  }

  function explore(q) {
    const index = TD.index || [];
    const byName = Object.fromEntries(index.map((m) => [m.name, m]));
    const st = {
      scene: sceneNames.includes(q.get("scene"))
        ? q.get("scene")
        : sceneNames[0],
      weather: "clear",
      hazard: "none",
      rig: "nuscenes",
      map: "town10",
      i: 0,
      gt: true,
      det: true,
      timer: null,
      note: "",
    };
    if (q.get("v")) Object.assign(st, parseVariant(q.get("v")));
    if (resume) Object.assign(st, resume);
    snapshot = () => ({ ...st, timer: null, note: "" });
    html(pageHead(tr("Khám phá scene", "Explore scenes"), tr("Cột trái: dữ liệu thật · cột phải: bản sao CARLA, cùng thời điểm.", "Left column: real data · right column: the CARLA twin at the same moment."),
      tr("Chọn một cảnh ở danh sách bên trái, rồi chọn biến thể. Kéo thanh thời gian hoặc bấm ▶ để xem cả đoạn 20 giây.", "Pick a scene from the list, then a variant. Drag the time slider or press ▶ to watch the full 20 seconds.")));
    const root = html(
      `<div class="explorer"><aside class="card scenes" id="scene-list"></aside><div id="scene-main"></div></div>`,
    );
    const list = $("#scene-list", root),
      main = $("#scene-main", root);
    list.innerHTML = sceneNames
      .map((s) => {
        const m = byName[s],
          d = S.detector[s];
        return `<button class="scene-item" data-s="${s}">
        ${m ? `<img src="${m.thumb}" alt="${tr(`Ảnh camera trước của ${s}`, `Front camera image of ${s}`)}" loading="lazy">` : `<div class="noimg">${tr("chưa xuất ảnh", "no image exported")}</div>`}
        <div class="nm">${short(s)} ${nightScenes.has(s) ? `<span class="chip">${tr("đêm", "night")}</span>` : ""}</div>
        <div class="ds">${m ? esc(m.description) : ""}</div>
        <div class="ds muted">mAP ${tr("thật", "real")} ${f(d.mAP_real)} · sim ${f(d.mAP_sim)}</div></button>`;
      })
      .join("");
    list.addEventListener("click", (e) => {
      const b = e.target.closest(".scene-item");
      if (b) {
        st.scene = b.dataset.s;
        st.i = 0;
        st.note = "";
        open();
        history.replaceState(null, "", `#/kham-pha?scene=${st.scene}`);
      }
    });

    let data = null,
      tick = null; // timer always calls the latest render's tick, so variant/scene changes apply while playing
    const stop = () => {
      if (st.timer) {
        clearInterval(st.timer);
        st.timer = null;
      }
    };
    const play = () => {
      st.timer = setInterval(() => tick && tick(), 700);
    };
    cleanup = stop;

    async function open() {
      tick = null; // pause frames while the new scene loads
      list
        .querySelectorAll(".scene-item")
        .forEach((b) => b.classList.toggle("active", b.dataset.s === st.scene));
      main.innerHTML = `<div class="card muted">${tr(`Đang tải ${st.scene}…`, `Loading ${st.scene}…`)}</div>`;
      data = await loadScene(st.scene);
      if (data) fixState();
      render();
    }

    function variants() {
      return data ? Object.keys(data.variants) : [];
    }
    function fixState() {
      const vs = variants();
      if (vs.includes(variantName(st))) return;
      const want = variantName(st);
      const cur = {
        weather: st.weather,
        hazard: st.hazard,
        rig: st.rig,
        map: st.map,
      };
      Object.assign(st, {
        weather: "clear",
        hazard: "none",
        rig: "nuscenes",
        map: "town10",
      });
      if (want !== "nuscenes-none-clear")
        st.note = tr(`Cảnh này không có biến thể ${describe(cur)}; đang hiện trời quang, rig gốc.`, `This scene has no variant ${describe(cur)}; showing clear weather with the original rig.`);
    }
    function pick(dim, val) {
      const vs = variants()
        .map((v) => ({ v, p: parseVariant(v) }))
        .filter((x) => x.p[dim] === val);
      const exact = vs.find((x) => x.v === variantName({ ...st, [dim]: val }));
      const score = (p) =>
        ["weather", "hazard", "rig", "map"].filter((d) => p[d] === st[d])
          .length;
      const best = exact || vs.sort((a, b) => score(b.p) - score(a.p))[0];
      if (!best) return;
      const changed = ["weather", "hazard", "rig", "map"].filter(
        (d) => d !== dim && best.p[d] !== st[d],
      );
      st.note = changed.length
        ? `${tr("Không có tổ hợp này, nên đã đổi", "That combination is not available, so this was changed:")} ${changed.map((d) => `${DIMS[d].label.toLowerCase()} ${tr("thành", "to")} “${DIMS[d].opts[best.p[d]]}”`).join(", ")}.`
        : "";
      Object.assign(st, best.p);
      render();
    }

    function render() {
      const sm = S.scenes[st.scene],
        d = S.detector[st.scene];
      const meta = byName[st.scene];
      if (!data) {
        main.innerHTML = `<div class="card"><h2>${st.scene}</h2>
          <div class="note warn">${tr("Chưa có ảnh và LiDAR của cảnh này trong thư mục <code>web/data/scenes</code>. Chạy <code>web_export.py</code> trên máy có dữ liệu rồi tải lại trang. Số liệu bên dưới vẫn đọc từ kết quả đánh giá.", "The images and LiDAR of this scene are not in <code>web/data/scenes</code> yet. Run <code>web_export.py</code> on a machine that has the data, then reload the page. The numbers below still come from the evaluation results.")}</div></div>
          ${statsCard(sm, d, null)}`;
        return;
      }
      const v = variantName(st),
        V = data.variants[v],
        P = data.passes[V.pass];
      const T = data.t.length;
      st.i = Math.min(st.i, T - 1);
      const vs = variants().map(parseVariant);
      const has = (dim, val) => vs.some((p) => p[dim] === val);
      const seg = (dim) => {
        const D = DIMS[dim];
        return `<div class="control"><div class="lb">${D.label}</div><div class="seg" data-dim="${dim}">${Object.entries(
          D.opts,
        )
          .map(
            ([k, lab]) =>
              `<button data-v="${k}" class="${st[dim] === k ? "on" : ""}" ${has(dim, k) ? "" : `disabled title="${tr("Cảnh này không có lựa chọn này", "Not available for this scene")}"`}><span class="ic" aria-hidden="true">${ICON[k]}</span>${lab}</button>`,
          )
          .join("")}</div></div>`;
      };
      const hz =
        st.hazard !== "none"
          ? sm.hazards.find((h) => h.variant === `nuscenes-${st.hazard}-clear`)
          : null;
      main.innerHTML = `
        <div class="card">
          <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline">
            <h2 style="margin:0">${st.scene} <span class="muted" style="font-weight:400;font-size:15px">${esc(LOC[data.location] || data.location)}${data.night ? tr(" · ban đêm", " · night") : ""}</span></h2>
            <span class="muted" style="font-size:13px">${tr("Mô tả gốc:", "Original description:")} ${esc(data.description)}</span>
          </div>
          <div class="controls" style="margin-top:14px">
            ${seg("weather")}${seg("hazard")}${seg("rig")}${has("map", "town12") ? seg("map") : ""}
          </div>
          ${st.note ? `<div class="note info" style="margin-top:12px">${esc(st.note)}</div>` : ""}
          ${hz && !hz.placed ? `<div class="note warn" style="margin-top:12px">${tr(`Không đặt được ${DIMS.hazard.opts[st.hazard].toLowerCase()} ở cảnh này: xe ego gần như đứng yên nên không có hướng va chạm. Ảnh sim là cảnh không chèn.`, `Could not place this hazard (${DIMS.hazard.opts[st.hazard].toLowerCase()}) in this scene: the ego car is almost stationary, so there is no collision course. The sim image shows the scene without it.`)}</div>` : ""}
        </div>
        <div class="card" style="margin-top:16px">
          <div class="timebar">
            <button class="iconbtn" id="play" aria-label="${st.timer ? tr("Dừng", "Pause") : tr("Phát", "Play")}">${st.timer ? "❚❚" : "▶"}</button>
            <input type="range" id="slider" min="0" max="${T - 1}" value="${st.i}" aria-label="${tr("Thời điểm", "Time")}">
            <span class="t" id="tlabel"></span>
          </div>
          <div class="toggles" style="margin-top:10px">
            <label><input type="checkbox" id="tg-gt" ${st.gt ? "checked" : ""}> ${tr("Nhãn (khung liền)", "Labels (solid boxes)")}</label>
            <label><input type="checkbox" id="tg-det" ${st.det ? "checked" : ""}> ${tr("Detector PointPillars (khung đứt, điểm ≥ 0.3)", "PointPillars detector (dashed boxes, score ≥ 0.3)")}</label>
            <span class="legend">${GROUP.map(([g, c]) => `<span><span class="sw" style="background:${c}"></span>${g}</span>`).join("")}</span>
          </div>
        </div>
        <div class="views" style="margin-top:16px">
          ${view("real-cam", "real-t", tr("Thật: camera trước", "Real: front camera"), "nuScenes", tr("Khung: hộp 3D gốc chiếu lên ảnh", "Boxes: original 3D boxes projected onto the image"))}
          ${view("sim-cam", "sim-t", tr("Sim: camera trước", "Sim: front camera"), describe(st), tr("Khung: nhãn tự động sau lọc", "Boxes: automatic labels after filtering"))}
          ${view("real-bev", "real-t", tr("Thật: LiDAR nhìn từ trên", "Real: LiDAR from above"), tr("bán kính 50 m", "50 m radius"), tr("Xe ego ở giữa, đầu xe hướng lên. Màu điểm theo độ cao.", "Ego car in the center, facing up. Points are colored by height."), true)}
          ${view("sim-bev", "sim-t", tr("Sim: LiDAR nhìn từ trên", "Sim: LiDAR from above"), V.pass === v ? tr("bán kính 50 m", "50 m radius") : tr("dùng chung với lượt nhãn gốc", "shared with the source label pass"), V.pass === v ? tr("Cùng cách vẽ với bên trái.", "Drawn the same way as on the left.") : tr(`Biến thể thời tiết dùng lại LiDAR và nhãn của ${V.pass}; chỉ ảnh camera thay đổi.`, `Weather variants reuse the LiDAR and labels of ${V.pass}; only the camera images change.`), true)}
        </div>
        ${statsCard(sm, d, hz)}`;
      main.querySelectorAll(".seg").forEach((el) =>
        el.addEventListener("click", (e) => {
          const b = e.target.closest("button");
          if (b && !b.disabled) pick(el.dataset.dim, b.dataset.v);
        }),
      );
      $("#slider", main).addEventListener("input", (e) => {
        st.i = +e.target.value;
        frame();
      });
      tick = () => {
        st.i = (st.i + 1) % T;
        $("#slider", main).value = st.i;
        frame();
      };
      $("#play", main).addEventListener("click", () => {
        if (st.timer) stop();
        else play();
        $("#play", main).textContent = st.timer ? "❚❚" : "▶";
        $("#play", main).setAttribute("aria-label", st.timer ? tr("Dừng", "Pause") : tr("Phát", "Play"));
      });
      $("#tg-gt", main).addEventListener("change", (e) => {
        st.gt = e.target.checked;
        frame();
      });
      $("#tg-det", main).addEventListener("change", (e) => {
        st.det = e.target.checked;
        frame();
      });
      frame();

      function frame() {
        const i = st.i;
        $("#tlabel", main).textContent =
          `t = ${f(data.t[i], 1)} s · ${tr("khung", "frame")} ${i + 1}/${T}`;
        camera(
          $("#real-cam", main),
          data.real.img[i],
          st.gt ? data.real.box2d[i] : [],
        );
        camera($("#sim-cam", main), V.img[i], st.gt && P ? P.box2d[i] : []);
        bev(
          $("#real-bev", main),
          data.real.bev[i],
          st.gt ? data.real.gt[i] : [],
          st.det ? data.real.det[i] : [],
        );
        bev(
          $("#sim-bev", main),
          P && P.bev[i],
          st.gt && P ? P.gt[i] : [],
          st.det && P ? P.det[i] : [],
        );
      }
    }
    open();
  }

  const view = (
    id,
    cls,
    title,
    tag,
    foot,
    sq,
  ) => `<div class="view"><div class="vh"><b class="${cls}">${title} ${info(foot)}</b><span class="muted" title="${esc(tag)}">${esc(tag)}</span></div>
    <div class="frame${sq ? " sq" : ""}" id="${id}"></div></div>`;

  function camera(el, src, boxes) {
    if (!el.firstChild)
      el.innerHTML = `<img alt=""><svg preserveAspectRatio="none"></svg><div class="empty" hidden>${tr("Không có ảnh cho khung này", "No image for this frame")}</div>`;
    const img = el.querySelector("img"),
      svg = el.querySelector("svg"),
      empty = el.querySelector(".empty");
    const draw = () => {
      const w = img.naturalWidth || 640,
        h = img.naturalHeight || 360;
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.innerHTML = boxes
        .map(
          ([x1, y1, x2, y2, g]) =>
            `<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="none" stroke="${GROUP[g][1]}" stroke-width="2" vector-effect="non-scaling-stroke"/>`,
        )
        .join("");
    };
    img.onerror = () => {
      img.hidden = true;
      svg.innerHTML = "";
      empty.hidden = false;
    };
    img.onload = () => {
      img.hidden = false;
      empty.hidden = true;
      draw();
    };
    if (img.getAttribute("src") !== src) img.src = src;
    else draw();
    img.alt = tr(`Ảnh camera trước, ${src}`, `Front camera image, ${src}`);
  }

  function decode(p) {
    if (p._xy) return p;
    const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    p._xy = new Int16Array(bytes(p.xy).buffer);
    p._z = new Int8Array(bytes(p.z).buffer);
    return p;
  }

  function bev(el, pts, gt, dt) {
    let cv = el.querySelector("canvas");
    if (!cv) {
      el.innerHTML = `<canvas role="img" aria-label="${tr("LiDAR nhìn từ trên xuống", "LiDAR seen from above")}"></canvas><div class="empty" hidden>${tr("Không có LiDAR cho khung này", "No LiDAR for this frame")}</div>`;
      cv = el.querySelector("canvas");
    }
    const W = 600,
      dpr = window.devicePixelRatio || 1;
    cv.width = cv.height = W * dpr;
    const c = cv.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = W / 100,
      cx = W / 2,
      cy = W / 2; // 6 px per metre, 50 m each way
    const X = (x, y) => [cx - y * s, cy - x * s]; // ego frame: x forward (up), y left
    c.fillStyle = "#fbfbfc";
    c.fillRect(0, 0, W, W);
    c.strokeStyle = "#e2e5eb";
    c.lineWidth = 1;
    c.font = "11px sans-serif";
    c.fillStyle = "#5f6878";
    for (const r of [10, 20, 30, 40]) {
      c.beginPath();
      c.arc(cx, cy, r * s, 0, Math.PI * 2);
      c.stroke();
      c.fillText(`${r} m`, cx + 3, cy - r * s - 3);
    }
    el.querySelector(".empty").hidden = !!pts;
    if (pts) {
      const p = decode(pts);
      for (let k = 0; k < p._z.length; k++) {
        const t = Math.max(0, Math.min(1, (p._z[k] / 10 + 1) / 3.5)); // -1 m .. 2.5 m
        c.fillStyle = `rgb(${Math.round(203 - 173 * t)},${Math.round(213 - 155 * t)},${Math.round(225 - 87 * t)})`;
        const [u, v] = X(p._xy[2 * k] / 10, p._xy[2 * k + 1] / 10);
        c.fillRect(u - 1, v - 1, 2, 2);
      }
    }
    const box = ([x, y, w, l, yaw, g], dash) => {
      const co = Math.cos(yaw),
        si = Math.sin(yaw);
      const pts = [
        [l / 2, w / 2],
        [l / 2, -w / 2],
        [-l / 2, -w / 2],
        [-l / 2, w / 2],
      ].map(([a, b]) => X(x + co * a - si * b, y + si * a + co * b));
      c.strokeStyle = GROUP[g][1];
      c.lineWidth = dash ? 1.5 : 2;
      c.setLineDash(dash ? [5, 4] : []);
      c.beginPath();
      pts.forEach(([u, v], k) => (k ? c.lineTo(u, v) : c.moveTo(u, v)));
      c.closePath();
      c.stroke();
      if (!dash) {
        const [u, v] = X(x, y),
          [a, b] = X(x + (co * l) / 2, y + (si * l) / 2);
        c.beginPath();
        c.moveTo(u, v);
        c.lineTo(a, b);
        c.stroke();
      }
    };
    (gt || []).forEach((b) => box(b, false));
    (dt || []).forEach((b) => box(b, true));
    c.setLineDash([]);
    c.fillStyle = "#18202f";
    c.fillRect(cx - 0.95 * s, cy - 2.3 * s, 1.9 * s, 4.6 * s); // ego car
    c.fillStyle = "#fff";
    c.fillRect(cx - 0.6 * s, cy - 2.1 * s, 1.2 * s, 0.9 * s);
  }

  function statsCard(sm, d, hz) {
    const hzHtml = hz
      ? hz.placed
        ? `<div class="stat"><div class="v">${f(hz.first_seen_camera_ttc_s, 1)} s</div><div class="l">${tr("camera thấy vật chèn trước va chạm (TTC)", "before collision when the camera first sees the hazard (TTC)")}</div></div>
         <div class="stat"><div class="v">${n(hz.max_lidar_pts)}</div><div class="l">${tr("điểm LiDAR nhiều nhất trên vật chèn", "most LiDAR points on the hazard")}</div></div>`
        : `<div class="stat"><div class="v">–</div><div class="l">${tr("không đặt được vật chèn ở cảnh này", "hazard could not be placed in this scene")}</div></div>`
      : "";
    return `<div class="card" style="margin-top:16px">${head("h3", tr("Số đo của cảnh này", "Measurements for this scene"), tr('Đo trên lượt trời quang, rig gốc, Town10. Xem định nghĩa ở trang <a href="#/phuong-phap">Phương pháp</a>.', 'Measured on the clear-weather pass with the original rig on Town10. Definitions are on the <a href="#/phuong-phap">Method</a> page.'))}
      <div class="stats">
        <div class="stat"><div class="v">${n(sm.before)} → ${n(sm.after)}</div><div class="l">${tr(`nhãn trước → sau khi lọc (bỏ ${pct(sm.ghost * 100)})`, `labels before → after filtering (${pct(sm.ghost * 100)} dropped)`)}</div></div>
        <div class="stat"><div class="v">${pct(sm.veh_on_lane)}</div><div class="l">${tr("xe nằm trên làn xe chạy của CARLA", "vehicles on a CARLA driving lane")}</div></div>
        <div class="stat"><div class="v">${f(sm.bev_iou_car, 2)}</div><div class="l">${tr("BEV IoU ô tô (trung vị, càng gần 1 càng khớp)", "car BEV IoU (median, closer to 1 is better)")}</div></div>
        <div class="stat"><div class="v"><span class="real-t">${f(d.mAP_real)}</span> / <span class="sim-t">${f(d.mAP_sim)}</span></div><div class="l">${tr("mAP thật / sim của detector", "detector mAP, real / sim")}</div></div>
        <div class="stat"><div class="v">${f(sm.iou2d, 2)}</div><div class="l">${tr("2D IoU mask camera (trung vị)", "camera mask 2D IoU (median)")}</div></div>
        <div class="stat"><div class="v">${f(sm.lidar_ratio, 2)}×</div><div class="l">${tr("điểm LiDAR sim / thật trên cùng vật", "sim / real LiDAR points on the same object")}</div></div>
        ${hzHtml}
      </div></div>`;
  }

  // ---------- 3. scorecard ----------
  const chip = (ok, text) =>
    `<span class="chip ${ok ? "good" : "bad"}">${text}</span>`;
  function scorecard() {
    const cnt = (fn) => sceneNames.filter((s) => fn(S.scenes[s])).length;
    const N = sceneNames.length;
    const crit = [
      [
        "A",
        tr("Xe đặt đúng chỗ", "Cars in the right place"),
        tr("BEV IoU ô tô ≥ 0.9", "car BEV IoU ≥ 0.9"),
        cnt((m) => m.bev_iou_car >= 0.9),
        tr("Hộp xe sim trùng hộp xe thật khi nhìn từ trên xuống.", "Sim car boxes overlap the real ones when seen from above."),
      ],
      [
        "B",
        tr("Camera nhìn đúng", "Camera sees correctly"),
        "2D IoU mask ≥ 0.65",
        cnt((m) => m.iou2d >= 0.65),
        tr("Vùng pixel của vật trong ảnh sim trùng khung chiếu từ nhãn.", "The object's pixels in the sim image overlap the box projected from its label."),
      ],
      [
        "C",
        tr("LiDAR đủ điểm", "Enough LiDAR points"),
        tr("tỉ số điểm sim/thật 0.5–2", "sim/real point ratio 0.5–2"),
        cnt((m) => m.lidar_ratio >= 0.5 && m.lidar_ratio <= 2),
        tr("Số điểm LiDAR trên mỗi vật cùng cỡ với dữ liệu thật.", "The number of LiDAR points per object is similar to the real data."),
      ],
      [
        "D",
        tr("Radar đúng", "Radar is correct"),
        tr("tỉ số điểm 0.5–2 và sai số vận tốc ≤ 0.3 m/s", "point ratio 0.5–2 and velocity error ≤ 0.3 m/s"),
        cnt(
          (m) =>
            m.radar_ratio >= 0.5 && m.radar_ratio <= 2 && m.radar_v_err <= 0.3,
        ),
        tr("Số điểm radar và vận tốc đo được giống thật.", "Radar point counts and measured velocities are close to real."),
      ],
    ];
    html(pageHead(tr("Đánh giá", "Evaluation"), tr(`Bao nhiêu trong ${N} cảnh đạt từng tiêu chí.`, `How many of the ${N} scenes meet each criterion.`),
      tr("Bản sao được chấm theo hai lớp: số đo trực tiếp (vị trí, camera, LiDAR, radar, nhãn) và điểm của một detector AI chạy trên cả dữ liệu thật lẫn sim.", "The twin is scored in two ways: direct measurements (position, camera, LiDAR, radar, labels) and the score of an AI detector run on both real and sim data.")));
    html(
      `<section class="grid g4">${crit
        .map(
          ([
            g,
            q,
            th,
            k,
            d,
          ]) => `<div class="card score-card"><div class="g">${tr("TIÊU CHÍ", "CRITERION")} ${g}</div><div class="q">${q} ${info(d)}</div>
      <div class="v">${k}/${N} ${chip(k === N, k === N ? tr("đạt", "met") : tr("chưa đủ", "not all"))}</div>${meter(k / N, k === N ? "good" : "warn")}<div class="muted" style="font-size:12.5px;margin-top:6px">${tr("Ngưỡng:", "Threshold:")} ${th}</div></div>`,
        )
        .join("")}</section>`,
    );

    const cls = det.all.classes.filter((k) => !HIDDEN.includes(k));
    html(`<section class="card">${head("h3", tr("Điểm detector theo lớp vật", "Detector score by object class"), tr(`AP (độ chính xác trung bình, 0 đến 1) của PointPillars trên ${det.all.frames} khung có nhãn gốc của 10 cảnh. Cùng model, cùng khung, chỉ khác nguồn dữ liệu. Lớp xe đạp không hiển thị vì chỉ có 15 vật, AP dao động quá mạnh; mAP trong trang vẫn tính cả lớp này.`, `AP (average precision, 0 to 1) of PointPillars on ${det.all.frames} frames with original labels from 10 scenes. Same model, same frames, only the data source differs. The bicycle class is hidden because it has only 15 objects and its AP is too noisy; the mAP on this site still includes it.`))}
      <div class="legend" style="margin-bottom:8px"><span><span class="sw" style="background:var(--real)"></span>${tr("Thật (nuScenes)", "Real (nuScenes)")}</span><span><span class="sw" style="background:var(--sim)"></span>Sim (CARLA)</span></div>
      ${barsChart(cls.map((k) => ({ label: CLS[k] || k, a: det.all.AP_real[k], b: det.all.AP_sim[k], note: tr(`${n(S.assets[k] ? S.assets[k].instances : 0)} vật`, `${n(S.assets[k] ? S.assets[k].instances : 0)} objects`) })))}
    </section>`);

    const bad = (ok) => (ok ? "" : ' style="color:var(--bad);font-weight:700"');
    html(`<section class="card">${head("h3", tr("Chi tiết từng cảnh", "Scene by scene"), tr("Ô đỏ là chưa đạt ngưỡng. Bấm tên cảnh để mở trong trang Khám phá.", "Red cells miss the threshold. Click a scene name to open it on the Explore page."))}<div class="table-wrap"><table>
      <thead><tr><th>${tr("Cảnh", "Scene")}</th><th class="num">${tr("Khung", "Frames")}</th><th class="num">${tr("Nhãn trước → sau", "Labels before → after")}</th><th class="num">${tr("Bỏ", "Dropped")}</th><th class="num">${tr("Xe trên làn", "Vehicles on lane")}</th><th class="num">BEV IoU</th><th class="num">2D IoU</th>
      <th class="num">${tr("LiDAR sim/thật", "LiDAR sim/real")}</th><th class="num">${tr("Radar sim/thật", "Radar sim/real")}</th><th class="num">${tr("Sai số v radar", "Radar v error")}</th><th class="num">${tr("mAP thật", "mAP real")}</th><th class="num">mAP sim</th></tr></thead><tbody>
      ${sceneNames
        .map((s) => {
          const m = S.scenes[s],
            d = det[s];
          return `<tr><td><a href="#/kham-pha?scene=${s}">${short(s)}</a>${nightScenes.has(s) ? ` <span class="chip">${tr("đêm", "night")}</span>` : ""}</td>
        <td class="num">${m.frames}</td><td class="num">${n(m.before)} → ${n(m.after)}</td><td class="num">${pct(m.ghost * 100)}</td>
        <td class="num">${pct(m.veh_on_lane)}</td><td class="num"${bad(m.bev_iou_car >= 0.9)}>${f(m.bev_iou_car)}</td><td class="num"${bad(m.iou2d >= 0.65)}>${f(m.iou2d)}</td>
        <td class="num"${bad(m.lidar_ratio >= 0.5 && m.lidar_ratio <= 2)}>${f(m.lidar_ratio, 2)}</td><td class="num"${bad(m.radar_ratio >= 0.5 && m.radar_ratio <= 2)}>${f(m.radar_ratio, 2)}</td>
        <td class="num"${bad(m.radar_v_err <= 0.3)}>${f(m.radar_v_err, 2)} m/s</td><td class="num real-t">${f(d.mAP_real)}</td><td class="num sim-t">${f(d.mAP_sim)}</td></tr>`;
        })
        .join("")}
      <tr class="total"><td>${tr("Tất cả", "All")}</td><td class="num">${n(totals.frames)}</td><td colspan="8"></td><td class="num real-t">${f(det.all.mAP_real)}</td><td class="num sim-t">${f(det.all.mAP_sim)}</td></tr>
      </tbody></table></div></section>`);

    html(`<section class="card">${head("h3", tr("Biến thể và tình huống nguy hiểm chèn thêm", "Variants and inserted hazards"), tr('Mỗi cảnh có tới 11 biến thể. Vật nguy hiểm được đặt ngay trên đường đi của xe ego; ô ghi thời điểm camera thấy vật lần đầu, tính bằng số giây trước va chạm (TTC). Cảnh ban đêm không có biến thể "ban đêm" và "chói nắng". Ba cảnh không đặt được gì vì xe ego gần như đứng yên (chờ ở ngã tư, chờ người qua đường).', 'Each scene has up to 11 variants. The hazard is placed directly in the path of the ego car; each cell shows when the camera first sees it, in seconds before collision (TTC). Night scenes have no "night" or "sun glare" variant. In three scenes nothing could be placed because the ego car is almost stationary (waiting at an intersection or for pedestrians to cross).'))}<div class="table-wrap"><table class="matrix">
      <thead><tr><th>${tr("Cảnh", "Scene")}</th><th>${tr("Số biến thể", "Variants")}</th><th>${tr("Thời tiết", "Weather")}</th>${Object.values(
        HZ,
      )
        .map((h) => `<th>${h}</th>`)
        .join("")}</tr></thead><tbody>
      ${sceneNames
        .map((s) => {
          const m = S.scenes[s];
          const w = nightScenes.has(s)
            ? tr("quang, mưa, sương", "clear, rain, fog")
            : tr("quang, mưa, sương, đêm, chói", "clear, rain, fog, night, glare");
          return `<tr><td><a href="#/kham-pha?scene=${s}">${short(s)}</a></td><td>${m.variants}</td><td style="font-size:13px">${w}</td>${Object.keys(
            HZ,
          )
            .map((k) => {
              const h = m.hazards.find(
                (x) => x.variant === `nuscenes-${k}-clear`,
              );
              return `<td>${h && h.placed ? `<a href="#/kham-pha?scene=${s}&v=nuscenes-${k}-clear"><span class="chip good">${f(h.first_seen_camera_ttc_s, 1)} s</span></a>` : `<span class="chip">${tr("không đặt được", "not placed")}</span>`}</td>`;
            })
            .join("")}</tr>`;
        })
        .join("")}
      </tbody></table></div>
      <p class="muted" style="font-size:13px;margin-top:10px">${tr("Đặt được:", "Placed:")} ${Object.keys(
        HZ,
      )
        .map(
          (k) =>
            `${HZ[k].toLowerCase()} ${sceneNames.filter((s) => S.scenes[s].hazards.some((h) => h.variant === `nuscenes-${k}-clear` && h.placed)).length}/${N}`,
        )
        .join(", ")}.</p></section>`);

    html(`<section class="card">${head("h3", `${tr("Độ bền khi dữ liệu LiDAR bị làm hỏng (Robo3D)", "Robustness to corrupted LiDAR data (Robo3D)")} <span class="chip good">Spearman ${f(rho, 2)}</span>`, tr("Làm hỏng LiDAR của cả thật và sim theo 4 kiểu × 3 mức, chạy lại detector. Nếu bản sao tốt, mAP của hai bên phải giảm theo cùng thứ tự. Spearman 1.00 là thứ tự giống hệt.", "Corrupt both real and sim LiDAR in 4 ways × 3 levels and rerun the detector. If the twin is good, mAP should drop in the same order on both sides. Spearman 1.00 means an identical order."))}
      <div class="legend" style="margin-bottom:8px"><span><span class="dot" style="background:var(--real)"></span> ${tr("Thật", "Real")}</span><span><span class="dot" style="background:var(--sim)"></span> Sim</span><span class="muted">${tr("Đường nối là khoảng chênh", "The connecting line is the gap")}</span></div>
      ${dumbbell([{ label: tr("Không làm hỏng", "No corruption"), a: det.all.mAP_real, b: det.all.mAP_sim, bold: true }, ...roboCells.map((x) => ({ label: `${CORR[x.c]}, ${SEV[x.s]}`, a: x.mAP_real, b: x.mAP_sim }))])}
    </section>`);

    html(
      S.qa
        ? `<section class="card">${head("h3", tr("Kiểm tra nhãn bằng mắt", "Visual label check"), tr(`${S.qa.frames} khung do 4 người chấm theo 9 mục lỗi.`, `${S.qa.frames} frames checked by 4 people against 9 error types.`))}<div class="stats">
          ${[[S.qa.groups.labels.pass_rate, tr("đạt chất lượng nhãn", "pass label quality")], [S.qa.groups.scene.pass_rate, tr("đạt độ hợp lý của cảnh", "pass scene plausibility")], [S.qa.pass_rate, tr("đạt cả 9 mục", "pass all 9 checks")]]
            .map(([p, l]) => `<div class="stat"><div class="v">${pct(p * 100, 0)}</div>${meter(p, p >= 0.8 ? "good" : "warn")}<div class="l">${l}</div></div>`).join("")}
          </div><p style="margin:12px 0 0"><a href="#/qa">${tr("Xem chi tiết QA thủ công →", "See the manual QA details →")}</a></p></section>`
        : "",
    );
  }

  // horizontal grouped bars, two series a (real) and b (sim), values 0..1
  function barsChart(rows) {
    const W = 760,
      L = 120,
      R = 70,
      rowH = 34,
      H = rows.length * rowH + 24,
      x = (v) => L + v * (W - L - R);
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${tr("Biểu đồ cột ngang so sánh AP thật và sim theo lớp", "Horizontal bar chart comparing real and sim AP by class")}">`;
    for (const t of [0, 0.25, 0.5, 0.75, 1])
      s += `<line x1="${x(t)}" x2="${x(t)}" y1="0" y2="${H - 20}" stroke="#eef0f4"/><text x="${x(t)}" y="${H - 6}" font-size="11" fill="#5f6878" text-anchor="middle">${t}</text>`;
    rows.forEach((r, i) => {
      const y = i * rowH + 4;
      s += `<text x="${L - 8}" y="${y + 13}" font-size="13" fill="#18202f" text-anchor="end">${r.label}</text>`;
      if (r.note)
        s += `<text x="${L - 8}" y="${y + 26}" font-size="10.5" fill="#5f6878" text-anchor="end">${r.note}</text>`;
      s += `<rect x="${L}" y="${y + 2}" width="${Math.max(1, x(r.a) - L)}" height="11" fill="#6b7280" rx="2"/><text x="${x(r.a) + 4}" y="${y + 12}" font-size="11" fill="#4b5567">${f(r.a)}</text>`;
      s += `<rect x="${L}" y="${y + 15}" width="${Math.max(1, x(r.b) - L)}" height="11" fill="#2563eb" rx="2"/><text x="${x(r.b) + 4}" y="${y + 25}" font-size="11" fill="#2563eb">${f(r.b)}</text>`;
    });
    return s + "</svg>";
  }

  function dumbbell(rows) {
    const W = 760,
      L = 200,
      R = 30,
      rowH = 26,
      H = rows.length * rowH + 26,
      x = (v) => L + (v / 0.5) * (W - L - R);
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${tr("Biểu đồ mAP thật và sim theo kiểu làm hỏng dữ liệu", "Chart of real and sim mAP by data corruption")}">`;
    for (const t of [0, 0.1, 0.2, 0.3, 0.4, 0.5])
      s += `<line x1="${x(t)}" x2="${x(t)}" y1="0" y2="${H - 20}" stroke="#eef0f4"/><text x="${x(t)}" y="${H - 6}" font-size="11" fill="#5f6878" text-anchor="middle">${t.toFixed(1)}</text>`;
    rows.forEach((r, i) => {
      const y = i * rowH + 14;
      s += `<text x="${L - 10}" y="${y + 4}" font-size="12.5" fill="#18202f" text-anchor="end" ${r.bold ? 'font-weight="700"' : ""}>${r.label}</text>`;
      s += `<line x1="${x(r.a)}" x2="${x(r.b)}" y1="${y}" y2="${y}" stroke="#c9ced8" stroke-width="2"/>`;
      s += `<circle cx="${x(r.a)}" cy="${y}" r="5" fill="#6b7280"><title>${tr("Thật", "Real")} ${f(r.a)}</title></circle><circle cx="${x(r.b)}" cy="${y}" r="5" fill="#2563eb"><title>Sim ${f(r.b)}</title></circle>`;
    });
    return s + "</svg>";
  }

  // ---------- 4. why sim differs ----------
  function gap() {
    html(pageHead(tr("Vì sao sim khác thật", "Why sim differs from real"), tr(`Khoảng chênh mAP <b>${f(det.all.gap)}</b> (thật ${f(det.all.mAP_real)} → sim ${f(det.all.mAP_sim)}) đến từ ba nguyên nhân đo được.`, `The mAP gap of <b>${f(det.all.gap)}</b> (real ${f(det.all.mAP_real)} → sim ${f(det.all.mAP_sim)}) comes from three measurable causes.`),
      tr("Ba nguyên nhân: mô hình 3D có sẵn của CARLA sai kích thước, bản đồ CARLA không khớp đường thật, và việc chọn bản đồ nào để đặt cảnh.", "The three causes: CARLA's stock 3D models have the wrong size, CARLA maps do not match the real roads, and the choice of map for each scene.")));

    const A = S.assets,
      ks = Object.keys(A).filter((k) => !HIDDEN.includes(k));
    const pts = ks.map((k) => ({
      k,
      err: Math.max(...A[k].abs_err_lwh),
      drop: A[k].AP_real - A[k].AP_sim,
      n: A[k].instances,
    }));
    html(`<section class="card">${head("h3", tr("1. Mô hình 3D sai kích thước thì detector bỏ sót", "1. Wrongly sized 3D models make the detector miss objects"), tr("CARLA chỉ có một số ít mô hình xe, rào, cọc. Mỗi chấm là một lớp vật: trục ngang là sai số kích thước lớn nhất (dài, rộng hoặc cao) giữa mô hình CARLA và vật thật, trục dọc là AP giảm bao nhiêu khi chuyển từ thật sang sim. Chấm càng to càng nhiều vật. Trong bảng, chữ đỏ là lệch từ 0.4 m trở lên ở ít nhất một chiều.", "CARLA has only a few vehicle, barrier and cone models. Each dot is an object class: the horizontal axis is the largest size error (length, width or height) between the CARLA model and the real object, the vertical axis is how much AP drops from real to sim. Larger dots mean more objects. In the table, red marks an error of 0.4 m or more in at least one dimension."))}
      ${scatter(pts)}
      <div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>${tr("Lớp", "Class")}</th><th class="num">${tr("Số vật", "Objects")}</th><th class="num">${tr("Số mô hình CARLA", "CARLA models")}</th><th class="num">${tr("Thật D×R×C (m)", "Real L×W×H (m)")}</th><th class="num">${tr("CARLA D×R×C (m)", "CARLA L×W×H (m)")}</th><th class="num">${tr("AP thật", "AP real")}</th><th class="num">AP sim</th></tr></thead><tbody>
      ${ks
        .map((k) => {
          const a = A[k];
          const big = Math.max(...a.abs_err_lwh) >= 0.4;
          return `<tr><td>${CLS[k] || k}</td><td class="num">${a.instances}</td><td class="num">${a.blueprints_used}</td><td class="num">${a.nuscenes_lwh.map((v) => f(v, 2)).join(" × ")}</td>
        <td class="num"${big ? ' style="color:var(--bad);font-weight:700"' : ""}>${a.blueprint_lwh.map((v) => f(v, 2)).join(" × ")}</td><td class="num real-t">${f(a.AP_real)}</td><td class="num sim-t">${f(a.AP_sim)}</td></tr>`;
        })
        .join("")}
      </tbody></table></div></section>`);

    const L = S.lanes,
      tot = Object.values(L).reduce((a, b) => a + b, 0);
    const LN = {
      Driving: [tr("Làn xe chạy", "Driving lane"), "#16a34a"],
      Shoulder: [tr("Lề đường", "Shoulder"), "#ea8a00"],
      Sidewalk: [tr("Vỉa hè", "Sidewalk"), "#db2777"],
      Median: [tr("Dải phân cách", "Median"), "#7c3aed"],
      None: [tr("Ngoài đường", "Off road"), "#6b7280"],
    };
    const order = ["Driving", "Shoulder", "Sidewalk", "Median", "None"].filter(
      (k) => L[k],
    );
    let acc = 0;
    const filt = S.filters,
      fk = Object.keys(filt);
    const FN = {
      "all frames": tr("Mọi khung", "All frames"),
      "<= 50 % of vehicles off road": tr("≤ 50% xe ngoài đường", "≤ 50% of vehicles off road"),
      "<= 25 % of vehicles off road": tr("≤ 25% xe ngoài đường", "≤ 25% of vehicles off road"),
      "every vehicle on road": tr("Mọi xe trên đường", "Every vehicle on road"),
    };
    html(`<section class="card">${head("h3", tr("2. Đường của CARLA không trùng đường thật", "2. CARLA roads do not match the real roads"), tr("Bản đồ CARLA không phải Boston hay Singapore. Khi đặt các xe thật vào CARLA theo đúng tọa độ, nhiều xe rơi ra ngoài làn xe chạy. Xe nằm trên vỉa hè hay ngoài đường trông khác thường, nên detector chấm thấp hơn.", "The CARLA maps are not Boston or Singapore. When real vehicles are placed in CARLA at their exact coordinates, many fall outside the driving lanes. Vehicles on sidewalks or off the road look unusual, so the detector scores them lower."))}
      <p style="margin:0 0 8px">${tr(`Chỉ <b>${pct((L.Driving / tot) * 100, 0)}</b> vị trí xe rơi vào làn xe chạy:`, `Only <b>${pct((L.Driving / tot) * 100, 0)}</b> of vehicle positions fall on a driving lane:`)}</p>
      <svg class="chart" viewBox="0 0 760 40" role="img" aria-label="${tr("Tỉ lệ vị trí xe theo loại làn CARLA", "Share of vehicle positions by CARLA lane type")}">${order
        .map((k) => {
          const w = (L[k] / tot) * 760,
            x = acc;
          acc += w;
          return `<rect x="${x}" y="0" width="${w}" height="28" fill="${LN[k][1]}"><title>${LN[k][0]}: ${n(L[k])}</title></rect>${w > 50 ? `<text x="${x + 6}" y="19" font-size="12" fill="#fff">${pct((L[k] / tot) * 100, 0)}</text>` : ""}`;
        })
        .join("")}</svg>
      <div class="legend">${order.map((k) => `<span><span class="sw" style="background:${LN[k][1]}"></span>${LN[k][0]} (${n(L[k])})</span>`).join("")}</div>
      <p style="margin-top:14px">${tr("Bỏ các khung có nhiều xe ngoài đường thì khoảng chênh nhỏ lại:", "Removing frames with many off-road vehicles narrows the gap:")}</p>
      <div class="table-wrap"><table><thead><tr><th>${tr("Giữ lại", "Kept")}</th><th class="num">${tr("Số khung", "Frames")}</th><th class="num">${tr("Số cảnh", "Scenes")}</th><th class="num">${tr("mAP thật", "mAP real")}</th><th class="num">mAP sim</th><th class="num">${tr("Chênh", "Gap")}</th></tr></thead><tbody>
      ${fk
        .map((k) => {
          const r = filt[k];
          return `<tr><td>${FN[k] || k}</td><td class="num">${r.frames}</td><td class="num">${r.scenes}</td><td class="num real-t">${f(r.mAP_real)}</td><td class="num sim-t">${f(r.mAP_sim)}</td><td class="num"><b>${f(r.gap)}</b></td></tr>`;
        })
        .join("")}
      </tbody></table></div><p class="muted" style="font-size:13px;margin-top:8px">${tr(`Dòng cuối chỉ có ${filt[fk[fk.length - 1]].frames} khung, quá ít để kết luận.`, `The last row has only ${filt[fk[fk.length - 1]].frames} frames, too few to draw a conclusion.`)}</p></section>`);

    const T10 = S.towns.town10,
      T12 = S.towns.town12;
    const three = Object.keys(T12).filter((k) => k !== "all");
    const anchorScenes = Object.keys(S.anchor).sort();
    const towns = ["Town10HD_Opt", "Town12", "Town15"];
    html(`<section class="card">${head("h3", tr("3. Chọn bản đồ khớp hơn thì bản sao tốt hơn", "3. A better-matching map makes a better twin"), tr(`Batch chính chạy trên Town10. Thử lại 3 cảnh trên Town12 (bản đồ lớn, nhiều kiểu đường hơn), giữ nguyên mọi thứ khác. Cọc tiêu chỉ có ở cảnh 0103 với vài chục vật, nên AP của lớp này dao động mạnh; bỏ lớp đó đi, Town12 vẫn tốt hơn Town10 (chênh ${f(noCone(T12.all, "AP_real") - noCone(T12.all, "AP_sim"))} so với ${f(noCone(T10.all, "AP_real") - noCone(T10.all, "AP_sim"))}).`, `The main batch runs on Town10. Three scenes were rerun on Town12 (a large map with more road types), keeping everything else the same. Traffic cones appear only in scene 0103, with a few dozen objects, so the AP of that class is noisy; without it, Town12 is still better than Town10 (gap ${f(noCone(T12.all, "AP_real") - noCone(T12.all, "AP_sim"))} versus ${f(noCone(T10.all, "AP_real") - noCone(T10.all, "AP_sim"))}).`))}
      <div class="table-wrap"><table><thead><tr><th>${tr("Cảnh", "Scene")}</th><th class="num">${tr("mAP thật", "mAP real")}</th><th class="num">mAP sim Town10</th><th class="num">mAP sim Town12</th><th class="num">${tr("Chênh Town10", "Gap Town10")}</th><th class="num">${tr("Chênh Town12", "Gap Town12")}</th></tr></thead><tbody>
      ${three.map((s) => `<tr><td><a href="#/kham-pha?scene=${s}&v=town12-none-clear">${short(s)}</a></td><td class="num real-t">${f(T12[s].mAP_real)}</td><td class="num sim-t">${f(T10[s].mAP_sim)}</td><td class="num sim-t">${f(T12[s].mAP_sim)}</td><td class="num">${f(T10[s].gap)}</td><td class="num">${f(T12[s].gap)}</td></tr>`).join("")}
      <tr class="total"><td>${tr("3 cảnh", "3 scenes")}</td><td class="num real-t">${f(T12.all.mAP_real)}</td><td class="num sim-t">${f(T10.all.mAP_sim)}</td><td class="num sim-t">${f(T12.all.mAP_sim)}</td><td class="num">${f(T10.all.gap)}</td><td class="num">${f(T12.all.gap)}</td></tr>
      <tr><td>${tr("3 cảnh, bỏ lớp cọc tiêu", "3 scenes, without traffic cones")}</td><td class="num real-t">${f(noCone(T12.all, "AP_real"))}</td><td class="num sim-t">${f(noCone(T10.all, "AP_sim"))}</td><td class="num sim-t">${f(noCone(T12.all, "AP_sim"))}</td>
        <td class="num">${f(noCone(T10.all, "AP_real") - noCone(T10.all, "AP_sim"))}</td><td class="num">${f(noCone(T12.all, "AP_real") - noCone(T12.all, "AP_sim"))}</td></tr>
      </tbody></table></div>
      <div class="compare" style="margin-top:14px">
        ${["nuscenes-none-clear", "town12-none-clear"].map((v, i) => `<figure><img src="img/scene-0796/${v}/10.jpg" alt="${tr(`Cảnh 0796 trên ${i ? "Town12" : "Town10"}`, `Scene 0796 on ${i ? "Town12" : "Town10"}`)}" loading="lazy" onerror="this.parentNode.hidden=true"><figcaption>${tr("Cảnh 0796 trên", "Scene 0796 on")} ${i ? tr("Town12: đường dốc, xe bám mặt đường", "Town12: sloped road, vehicles follow the surface") : "Town10"}</figcaption></figure>`).join("")}
      </div>
      <h4 style="margin-top:18px">${tr("Tỉ lệ xe nằm trên đường khi đặt cảnh vào từng bản đồ", "Share of vehicles on the road when the scene is placed on each map")}</h4>
      <div class="table-wrap"><table><thead><tr><th>${tr("Cảnh", "Scene")}</th>${towns.map((t) => `<th class="num">${t.replace("HD_Opt", "")}</th>`).join("")}</tr></thead><tbody>
      ${anchorScenes
        .map((s) => {
          const r = S.anchor[s],
            best = Math.max(...towns.map((t) => (r[t] ? r[t].veh_on_road : 0)));
          return `<tr><td>${short(s)}</td>${towns.map((t) => `<td class="num"${r[t] && r[t].veh_on_road === best ? ' style="font-weight:700;color:var(--good)"' : ""}>${r[t] ? pct(r[t].veh_on_road) : "–"}</td>`).join("")}</tr>`;
        })
        .join("")}
      </tbody></table></div><div class="muted" style="font-size:13px;margin-top:8px">${tr("Xanh: bản đồ tốt nhất cho cảnh đó.", "Green: the best map for that scene.")} ${info(tr("Chọn bản đồ theo tỉ lệ này là bước tiếp theo của dự án.", "Choosing the map by this share is the project's next step."))}</div></section>`);
  }

  function scatter(pts) {
    const W = 760,
      H = 300,
      L = 56,
      B = 40,
      T = 14,
      R = 20;
    const maxE = Math.ceil(Math.max(1, ...pts.map((p) => p.err)) * 2) / 2 + 0.5,
      minD = Math.min(-0.2, ...pts.map((p) => p.drop)),
      maxD = Math.max(0.6, ...pts.map((p) => p.drop));
    const x = (v) => L + (v / maxE) * (W - L - R),
      y = (v) => T + ((maxD - v) / (maxD - minD)) * (H - T - B);
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${tr("Biểu đồ phân tán sai số kích thước và mức giảm AP", "Scatter plot of size error against AP drop")}">`;
    for (let t = 0; t <= maxE + 1e-9; t += 0.5)
      s += `<line x1="${x(t)}" x2="${x(t)}" y1="${T}" y2="${H - B}" stroke="#eef0f4"/><text x="${x(t)}" y="${H - B + 16}" font-size="11" fill="#5f6878" text-anchor="middle">${t.toFixed(1)}</text>`;
    for (let t = -0.2; t <= maxD + 1e-9; t += 0.2)
      s += `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="${Math.abs(t) < 1e-9 ? "#b8bfcc" : "#eef0f4"}"/><text x="${L - 6}" y="${y(t) + 4}" font-size="11" fill="#5f6878" text-anchor="end">${t.toFixed(1)}</text>`;
    s += `<text x="${(L + W - R) / 2}" y="${H - 4}" font-size="12" fill="#4b5567" text-anchor="middle">${tr("Sai số kích thước lớn nhất (m)", "Largest size error (m)")}</text>`;
    s += `<text transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" font-size="12" fill="#4b5567" text-anchor="middle">${tr("AP thật − AP sim", "AP real − AP sim")}</text>`;
    for (const p of pts) {
      const r = 4 + Math.sqrt(p.n) * 0.7;
      s += `<circle cx="${x(p.err)}" cy="${y(p.drop)}" r="${r}" fill="#2563eb" fill-opacity=".25" stroke="#2563eb"><title>${CLS[p.k]}: ${tr(`lệch ${f(p.err, 2)} m, AP giảm ${f(p.drop)}`, `${f(p.err, 2)} m off, AP drop ${f(p.drop)}`)}</title></circle>`;
      s += `<text x="${x(p.err) + r + 4}" y="${y(p.drop) + 4}" font-size="12" fill="#18202f">${CLS[p.k] || p.k}</text>`;
    }
    return s + "</svg>";
  }

  // ---------- 5. method ----------
  function method() {
    html(
      `<div class="page-head"><h1>${tr("Phương pháp", "Method")}</h1><p>${tr("Cách bản sao được dựng, các số đo nghĩa là gì, và những gì dự án chưa làm được.", "How the twin is built, what the measurements mean, and what the project cannot do yet.")}</p></div>`,
    );
    html(`<section class="grid g2">
      <div class="card"><h3>${tr("Dựng một cảnh", "Building a scene")}</h3><ol style="padding-left:20px;margin:0;color:var(--ink-2)">
        <li>${tr("<b>Chọn chỗ:</b> thử nhiều vị trí và hướng trên bản đồ CARLA, giữ chỗ mà quỹ đạo xe ego nằm trên làn và nhiều xe khác nằm trên đường nhất.", "<b>Find a place:</b> try many positions and headings on the CARLA map and keep the one where the ego trajectory stays in lane and the most other vehicles are on the road.")}</li>
        <li>${tr("<b>Phát lại:</b> mỗi bước mô phỏng, đặt xe ego và mọi xe, người có nhãn vào đúng vị trí, hướng; nâng theo độ cao mặt đường của bản đồ. Chọn mô hình 3D gần kích thước thật nhất.", "<b>Replay:</b> at each simulation step, put the ego car and every labeled vehicle and person at their exact position and heading, raised to the map's road surface. Use the 3D model closest to the real size.")}</li>
        <li>${tr("<b>Cảm biến:</b> 6 camera, 1 LiDAR và 5 radar gắn đúng vị trí và góc như xe nuScenes.", "<b>Sensors:</b> 6 cameras, 1 LiDAR and 5 radars mounted at the same positions and angles as on the nuScenes car.")}</li>
        <li>${tr("<b>Biến thể:</b> đổi thời tiết và ánh sáng, xoay camera 10° và nâng 30 cm, hoặc chèn vật nguy hiểm trên đường đi của xe ego ở thời điểm chọn sẵn.", "<b>Variants:</b> change weather and lighting, rotate the cameras 10° and raise them 30 cm, or insert a hazard in the ego car's path at a chosen time.")}</li>
        <li>${tr("<b>Nhãn:</b> mỗi vật được giữ nếu có pixel trong ảnh phân đoạn của camera hoặc có điểm LiDAR trong hộp; ngược lại bị bỏ (ghost).", "<b>Labels:</b> an object is kept if it has pixels in a camera segmentation image or LiDAR points inside its box; otherwise it is dropped (ghost).")}</li>
      </ol></div>
      <div class="card"><h3>${tr("Đánh giá", "Evaluation")}</h3><ol style="padding-left:20px;margin:0;color:var(--ink-2)">
        <li>${tr("<b>So trực tiếp:</b> vị trí hộp xe, vùng pixel trong ảnh, số điểm LiDAR và radar trên cùng một vật ở thật và sim.", "<b>Direct comparison:</b> box positions, image pixel regions, and LiDAR and radar point counts on the same object in real and sim.")}</li>
        <li>${tr("<b>So bằng detector:</b> chạy PointPillars (huấn luyện trên nuScenes) trên LiDAR thật và LiDAR sim của cùng khung, chấm theo chuẩn nuScenes.", "<b>Detector comparison:</b> run PointPillars (trained on nuScenes) on the real and sim LiDAR of the same frame, scored with the nuScenes protocol.")}</li>
        <li>${tr("<b>So độ bền:</b> làm hỏng LiDAR theo Robo3D (4 kiểu × 3 mức) trên cả hai rồi so thứ tự mAP.", "<b>Robustness comparison:</b> corrupt the LiDAR of both with Robo3D (4 types × 3 levels) and compare the mAP order.")}</li>
        <li>${tr(`<b>Kiểm tra bằng mắt:</b> 4 người chấm 220 phiếu nhãn theo 9 mục lỗi. Xem trang <a href="#/qa">QA thủ công</a>.`, `<b>Visual check:</b> 4 people reviewed 220 label sheets against 9 error types. See the <a href="#/qa">Manual QA</a> page.`)}</li>
      </ol></div></section>`);
    const G = [
      [
        "mAP, AP",
        tr("Điểm của detector, từ 0 đến 1. AP tính cho từng lớp vật, mAP là trung bình các lớp. Cao hơn là phát hiện đúng nhiều hơn.", "Detector score, from 0 to 1. AP is computed per object class, mAP is the mean over classes. Higher means more correct detections."),
      ],
      [
        "BEV IoU",
        tr("Độ trùng giữa hộp xe sim và hộp xe thật khi nhìn từ trên xuống. 1 là trùng hoàn toàn.", "Overlap between the sim and real car boxes seen from above. 1 is a perfect overlap."),
      ],
      [
        "2D IoU mask",
        tr("Độ trùng giữa vùng pixel của vật trong ảnh sim và khung chiếu từ nhãn 3D, tính trên vật lớn hơn 2000 pixel.", "Overlap between the object's pixels in the sim image and the box projected from its 3D label, for objects larger than 2000 pixels."),
      ],
      [
        tr("Ghost (nhãn bị bỏ)", "Ghost (dropped label)"),
        tr("Nhãn không có pixel nào trong ảnh và không có điểm LiDAR nào, tức là cảm biến không thể thấy vật đó.", "A label with no image pixels and no LiDAR points, meaning the sensors cannot see the object."),
      ],
      ["TTC", tr("Thời gian còn lại trước va chạm nếu xe giữ nguyên tốc độ.", "Time to collision: the time left before impact if the car keeps its speed.")],
      [
        "Spearman",
        tr("Hệ số tương quan thứ hạng: 1 là hai dãy số xếp theo cùng thứ tự.", "Rank correlation coefficient: 1 means both series are in the same order."),
      ],
      ["Robo3D", tr("Bộ kiểu làm hỏng dữ liệu LiDAR dùng để đo độ bền của model.", "A set of LiDAR data corruptions used to measure model robustness.")],
      [
        tr("Lượt nhãn", "Label pass"),
        tr("Một lần phát lại có ghi nhãn. Biến thể thời tiết dùng lại nhãn của lượt trời quang cùng tình huống.", "One replay that records labels. Weather variants reuse the labels of the clear-weather pass with the same hazard."),
      ],
    ];
    html(
      `<section class="card"><h3>${tr("Thuật ngữ", "Glossary")}</h3><dl class="gloss grid g2" style="margin:0">${G.map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join("")}</dl></section>`,
    );
    html(`<section class="card"><h3>${tr("Giới hạn hiện tại", "Current limitations")}</h3><ul style="padding-left:20px;margin:0;color:var(--ink-2)">
      <li>${tr("Chỉ 10 cảnh của nuScenes mini; một số lớp vật (xe đạp, cọc tiêu) có quá ít mẫu để AP ổn định.", "Only the 10 scenes of nuScenes mini; some classes (bicycle, traffic cone) have too few samples for a stable AP.")}</li>
      <li>${tr("CARLA không có bản đồ Boston, Singapore. Đường của bản sao chỉ gần giống đường thật, nên nhiều xe nằm ngoài làn.", "CARLA has no map of Boston or Singapore. The twin's roads only approximate the real ones, so many vehicles are outside the lanes.")}</li>
      <li>${tr("Mô hình 3D của CARLA ít và lệch kích thước, rõ nhất ở rào chắn và xe buýt.", "CARLA has few 3D models and their sizes are off, most visibly for barriers and buses.")}</li>
      <li>${tr("Xe được nâng theo độ cao mặt đường nhưng chưa nghiêng theo dốc.", "Vehicles are raised to the road surface but not yet tilted with the slope.")}</li>
      <li>${tr("Ba cảnh không đặt được vật nguy hiểm vì xe ego đứng yên.", "Hazards could not be placed in three scenes because the ego car is stationary.")}</li>
      <li>${tr("Số QA thủ công là số nhóm tổng hợp; file chấm tương ứng chưa có trong repo nên chưa tái lập được.", "The manual QA numbers were compiled by the team; the matching score files are not in the repo, so they cannot be reproduced yet.")}</li></ul></section>`);
    html(`<section class="card"><h3>${tr("Chạy lại", "Reproduce")}</h3><p class="muted" style="font-size:13.5px">${tr("Cần máy có GPU chạy CARLA 1.0 và dữ liệu nuScenes mini. Các bước chính:", "You need a GPU machine running CARLA 1.0 and the nuScenes mini dataset. Main steps:")}</p>
      <pre style="background:var(--line-2);padding:12px;border-radius:8px;overflow-x:auto;font-size:13px;margin:0"><code style="background:none;padding:0">python anchor_search.py ...        ${tr("# chọn chỗ trên bản đồ", "# find a place on the map")}
python export.py ...               ${tr("# phát lại mọi cảnh × mọi biến thể, ghi cảm biến và nhãn", "# replay every scene × every variant, record sensors and labels")}
python detect.py ... &amp;&amp; python evaluate.py ...   ${tr("# detector và mAP", "# detector and mAP")}
python web_export.py --dataroot /workspace/data/nuscenes --out out/p5v2 --web web --extra town12=out/p5town12</code></pre>
      <p class="muted" style="font-size:13px;margin-top:10px">${tr("Dữ liệu nuScenes thuộc Motional, chỉ dùng cho mục đích phi thương mại theo giấy phép CC BY-NC-SA 4.0.", "The nuScenes data belongs to Motional and is for non-commercial use only under the CC BY-NC-SA 4.0 license.")}</p></section>`);
  }

  // ---------- 6. manual QA ----------
  const meter = (p, cls = "") => `<span class="meter ${cls}"><i style="width:${Math.max(1, p * 100)}%"></i></span>`;

  function qaPage() {
    const QA_CHECK = {
      box_off: [tr("Box lệch", "Misaligned box"), tr("lệch quá 1/4 kích thước, sai cỡ hoặc sai hướng", "off by more than 1/4 of its size, wrong size or wrong heading"), "labels"],
      missing: [tr("Thiếu nhãn", "Missing label"), tr("xe, người nhìn rõ mà không có nhãn", "a clearly visible vehicle or person has no label"), "labels"],
      wrong_class: [tr("Sai lớp", "Wrong class"), tr("ví dụ xe tải ghi là ô tô", "for example a truck labeled as a car"), "labels"],
      floating: [tr("Lơ lửng / lún", "Floating / sunken"), tr("vật không chạm mặt đường", "the object does not touch the road surface"), "labels"],
      implausible: [tr("Vật vô lý", "Implausible object"), tr("chủ yếu xe nằm trên vỉa hè", "mostly vehicles on the sidewalk"), "scene"],
      penetration: [tr("Xuyên nhau", "Interpenetration"), tr("vật cắm vào xe khác, tường, cây", "the object cuts into another vehicle, a wall or a tree"), "scene"],
      not_visible: [tr("Nhãn vật không nhìn thấy", "Label on an invisible object"), tr("vật bị che hết hoặc chìm trong sương, bóng tối mà vẫn giữ nhãn", "the object is fully occluded or lost in fog or darkness but keeps its label"), ""],
      weather: [tr("Sai thời tiết", "Wrong weather"), tr("ví dụ fog mà không thấy sương", "for example a fog variant with no visible fog"), ""],
      hazard: [tr("Tình huống vô lý", "Implausible hazard"), tr("vật cản không nằm trong làn xe mình", "the obstacle is not in the ego lane"), ""],
    };
    const QA_GROUP = { labels: tr("Chất lượng nhãn", "Label quality"), scene: tr("Độ hợp lý của cảnh", "Scene plausibility"), "": tr("Khác", "Other") };
    const Q = S.qa;
    html(pageHead(tr("QA thủ công", "Manual QA"), tr("Nhóm xem tận mắt một mẫu khung đã gán nhãn và đánh dấu 9 loại lỗi.", "The team looked at a sample of labeled frames and marked 9 types of error."), Q ? `<ul>
      <li>${tr("Số đo tự động không bắt được mọi lỗi, nên cần người xem. Mỗi phiếu là 6 ảnh camera của một khung, vẽ sẵn nhãn 3D.", "Automatic measurements do not catch every error, so people need to look. Each sheet shows the 6 camera images of one frame with the 3D labels drawn on.")}</li>
      <li>${tr(`${Q.frames} khung, chia đều ${Object.keys(Q.by_variant).length} loại biến thể (mỗi loại ${Object.values(Q.by_variant)[0].frames} khung), trộn các cảnh.`, `${Q.frames} frames, split evenly over ${Object.keys(Q.by_variant).length} variant types (${Object.values(Q.by_variant)[0].frames} frames each), with scenes mixed.`)}</li>
      <li>${tr("4 người chấm, mỗi khung một người chấm chính.", "4 reviewers, with one main reviewer per frame.")}${Q.agreement ? tr(` ${Q.agreement.frames} khung (20%) có thêm người thứ hai chấm lại để đo độ đồng thuận.`, ` A second person also reviewed ${Q.agreement.frames} frames (20%) to measure agreement.`) : ""}</li>
      <li>${tr("Nhãn được giữ vẽ bằng mặt nạ màu và hộp 3D; nhãn bị lọc vẽ bằng khung đỏ mảnh (không tính là lỗi).", "Kept labels are drawn as colored masks and 3D boxes; filtered labels as thin red boxes (not counted as errors).")}</li>
      <li>${tr(Q.source, Q.source_en || Q.source)}.</li></ul>` : ""));
    if (!Q) {
      html(`<div class="note warn">${tr("Chưa có kết quả QA trong <code>data/summary.js</code>. Chạy <code>qa.py merge</code> rồi <code>web_export.py --summary</code>.", "There are no QA results in <code>data/summary.js</code> yet. Run <code>qa.py merge</code>, then <code>web_export.py --summary</code>.")}</div>`);
      return;
    }
    const ci = ([a, b]) => `${tr("khoảng tin cậy 95%:", "95% confidence interval:")} ${Math.round(a * 100)}–${Math.round(b * 100)}%`;
    const kpi = (v, l, s) => `<div class="card kpi"><div class="v">${pct(v * 100, 0)}</div>${meter(v, v >= 0.8 ? "good" : "warn")}<div class="l" style="margin-top:6px">${l} ${info(s)}</div></div>`;
    html(`<section class="grid g3">
      ${kpi(Q.groups.labels.pass_rate, tr("khung đạt về <b>chất lượng nhãn</b>", "of frames pass on <b>label quality</b>"), tr(`Không lệch, không thiếu, không sai lớp, không lơ lửng. ${ci(Q.groups.labels.ci95)}`, `No misaligned, missing, wrong-class or floating labels. ${ci(Q.groups.labels.ci95)}`))}
      ${kpi(Q.groups.scene.pass_rate, tr("khung đạt về <b>độ hợp lý của cảnh</b>", "of frames pass on <b>scene plausibility</b>"), tr(`Không có vật vô lý, không xuyên nhau. ${ci(Q.groups.scene.ci95)}`, `No implausible objects, no interpenetration. ${ci(Q.groups.scene.ci95)}`))}
      ${kpi(Q.pass_rate, tr("khung đạt <b>cả 9 mục</b>", "of frames pass <b>all 9 checks</b>"), tr(`Thêm: thời tiết, nhãn vật bị che, tình huống. ${ci(Q.pass_ci95)}`, `Adds weather, labels on occluded objects, and hazards. ${ci(Q.pass_ci95)}`))}
    </section>`);

    const A = Q.agreement;
    html(`<section class="card">${head("h3", tr("Lỗi theo từng mục", "Errors by check"), tr(`Tỉ lệ khung có lỗi đó trong ${Q.frames} khung. Một khung có thể có nhiều lỗi.${A ? " Cột cuối: tỉ lệ khung mà hai người chấm ghi giống nhau cho mục đó." : ""}`, `Share of the ${Q.frames} frames with that error. A frame can have several errors.${A ? " Last column: share of frames where both reviewers gave the same answer for that check." : ""}`))}
      <div class="table-wrap"><table><thead><tr><th>${tr("Mục", "Check")}</th><th>${tr("Nhóm", "Group")}</th><th class="num">${tr("Khung lỗi", "Frames with error")}</th><th style="width:30%">${tr("Tỉ lệ", "Share")}</th>${A ? tr('<th class="num">Hai người ghi giống</th>', '<th class="num">Reviewers agree</th>') : ""}</tr></thead><tbody>
      ${Object.entries(QA_CHECK).map(([k, [name, what, g]]) => {
        if (Q.errors[k] === undefined) return ""; // chưa có số cho mục này
        const e = Q.errors[k] / Q.frames;
        return `<tr><td><b>${name}</b> ${info(what)}</td><td style="font-size:13px">${QA_GROUP[g]}</td>
          <td class="num">${Q.errors[k]}</td><td>${meter(e, e >= 0.15 ? "bad" : e >= 0.05 ? "warn" : "")} ${pct(e * 100, 1)}</td>
          ${A ? `<td class="num">≥ ${pct(A.per_check_agree_min * 100, 0)}</td>` : ""}</tr>`;
      }).join("")}
      </tbody></table></div></section>`);

    const vs = Object.entries(Q.by_variant).sort((a, b) => b[1].pass_rate - a[1].pass_rate);
    const vlabel = (v) => {
      const p = parseVariant(v);
      const parts = ["weather", "hazard", "rig", "map"].filter((d) => p[d] !== DIMS[d].def).map((d) => `${ICON[p[d]]} ${DIMS[d].opts[p[d]]}`);
      return parts.length ? parts.join(" + ") : `${ICON.clear} ${tr("Trời quang, bản gốc", "Clear, original")}`;
    };
    html(`<section class="card">${head("h3", tr("Tỉ lệ đạt cả 9 mục theo biến thể", "Share passing all 9 checks, by variant"), tr(`Mỗi biến thể ${vs[0][1].frames} khung, nên mỗi khung là 5 điểm phần trăm: chênh lệch nhỏ giữa các hàng chưa có ý nghĩa. Bấm tên để xem biến thể trong trang Khám phá.`, `Each variant has ${vs[0][1].frames} frames, so one frame is 5 percentage points: small differences between rows are not meaningful. Click a name to open the variant on the Explore page.`))}
      <div class="table-wrap"><table><thead><tr><th>${tr("Biến thể", "Variant")}</th><th class="num">${tr("Khung", "Frames")}</th><th style="width:40%">${tr("Đạt cả 9 mục", "Pass all 9 checks")}</th></tr></thead><tbody>
      ${vs.map(([v, r]) => `<tr><td><a href="#/kham-pha?v=${v}">${vlabel(v)}</a></td><td class="num">${r.frames}</td><td>${meter(r.pass_rate, "good")} ${pct(r.pass_rate * 100, 0)}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="note warn" style="margin-top:12px">${ICON.fog} ${tr("Sương mù gần như không hiện trong ảnh.", "Fog is barely visible in the images.")} ${info(tr('Thông số <code>fog</code> trong <code>variants.yaml</code> còn quá nhẹ.', 'The <code>fog</code> setting in <code>variants.yaml</code> is still too light.'))}</div></section>`);

    html(`<section class="grid g2">
      <div class="card"><h3>${tr("Đối chiếu với số đo tự động", "Cross-check with automatic measurements")}</h3><ul style="padding-left:20px;margin:0;color:var(--ink-2)">
        <li>${tr("<b>Xe trên vỉa hè</b> ↔ bản đồ không khớp", "<b>Vehicles on the sidewalk</b> ↔ the map does not match")} ${info(tr('Đường CARLA chỉ gần giống đường thật, nhiều hộp xe rơi ra ngoài làn. Xem <a href="#/vi-sao">Vì sao sim khác thật</a>.', 'CARLA roads only approximate the real ones, so many vehicle boxes fall outside the lanes. See <a href="#/vi-sao">Why sim differs from real</a>.'))}</li>
        <li>${tr("<b>Box lệch</b> ↔ mô hình 3D sai cỡ", "<b>Misaligned box</b> ↔ wrongly sized 3D models")}</li>
        <li>${tr("<b>Thiếu nhãn = 0</b> ↔ không có vật thiếu nhãn", "<b>Missing labels = 0</b> ↔ no unlabeled objects")} ${info(tr("Số đo tự động cũng cho thấy gần như không có vùng pixel của vật nào mà thiếu nhãn.", "The automatic measurements also show almost no object pixels without a label."))}</li></ul></div>
      ${A ? `<div class="card">${head("h3", tr("Độ tin cậy của chính QA", "Reliability of the QA itself"), tr(`Đo trên ${A.frames} khung được hai người chấm. Cohen's kappa: 1 là đồng ý hoàn toàn, 0 là chỉ ngang mức ngẫu nhiên.`, `Measured on ${A.frames} frames reviewed by two people. Cohen's kappa: 1 is full agreement, 0 is no better than chance.`))}
        <div class="stats" style="grid-template-columns:minmax(0,1fr)">
          <div class="stat"><div class="v">${f(A.pass_kappa, 2)}</div><div class="l">${tr("kappa “đạt cả 9 mục”", "kappa for “pass all 9 checks”")}</div></div></div></div>` : ""}
    </section>`);
  }

  applyLang();
  route();
})();
