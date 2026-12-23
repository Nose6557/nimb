/* charts.js — прості графіки на SVG без бібліотек. Кольори беруть токени теми. */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const MON = ["січ", "лют", "бер", "кві", "тра", "чер", "лип", "сер", "вер", "жов", "лис", "гру"];
  const monLabel = (k) => MON[+k.slice(5) - 1] + " ’" + k.slice(2, 4);

  // rows: [{key:'2026-05', a:8, b:4}] — стовпчики a, точки b
  function months(box, rows) {
    box.innerHTML = "";
    if (!rows.length) { box.innerHTML = '<p class="empty">Ще немає записів</p>'; return; }
    const W = Math.max(box.clientWidth || 320, 260), H = 200;
    const m = { t: 10, r: 4, b: 26, l: 24 };
    const max = Math.max(1, ...rows.map((r) => r.a));
    const ticks = max <= 4 ? [0, 2, 4] : [0, Math.ceil(max / 2), Math.ceil(max / 2) * 2];
    const top = ticks[ticks.length - 1] || 1;
    const y = (v) => m.t + (H - m.t - m.b) * (1 - v / top);
    const step = (W - m.l - m.r) / rows.length;
    const bw = Math.min(28, step * 0.62);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", "aria-hidden": "true" }, box);
    // Та сама інформація таблицею — для читача екрана.
    const tbl = document.createElement("table"); tbl.className = "sr-only";
    tbl.innerHTML = "<caption>Епізоди по місяцях</caption><tr><th>Місяць</th><th>Епізоди</th><th>Дні з таблеткою</th></tr>";
    rows.forEach((r) => { const tr = tbl.insertRow(); [monLabel(r.key), r.a, r.b].forEach((v) => { tr.insertCell().textContent = v; }); });
    box.appendChild(tbl);
    ticks.forEach((t) => {
      el("line", { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: "var(--chart-grid)" }, svg);
      const tx = el("text", { x: m.l - 6, y: y(t) + 4, "text-anchor": "end" }, svg); tx.textContent = t;
    });
    const every = Math.ceil(rows.length / Math.max(3, Math.floor(W / 64)));
    const tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true; box.appendChild(tip);
    rows.forEach((r, i) => {
      const cx = m.l + step * i + step / 2;
      const h = y(0) - y(r.a);
      const bar = el("rect", { x: cx - bw / 2, y: y(r.a), width: bw, height: Math.max(0, h), rx: Math.min(6, bw / 2), fill: "var(--accent)", opacity: ".9" }, svg);
      if (r.b) el("circle", { cx, cy: y(r.b), r: 3.5, fill: "var(--chart-2)", stroke: "var(--surface)", "stroke-width": 1.5 }, svg);
      if (i % every === 0) { const t = el("text", { x: cx, y: H - 6, "text-anchor": "middle" }, svg); t.textContent = monLabel(r.key); }
      const hit = el("rect", { x: cx - step / 2, y: m.t, width: step, height: H - m.t - m.b, fill: "transparent" }, svg);
      const show = (ev) => {
        svg.querySelectorAll("rect[fill='var(--accent)']").forEach((b) => b.setAttribute("opacity", b === bar ? "1" : ".45"));
        tip.innerHTML = "";
        const a = document.createElement("div"); a.className = "t"; a.textContent = monLabel(r.key);
        const b = document.createElement("div"); b.textContent = `Епізоди: ${r.a}`;
        const c = document.createElement("div"); c.textContent = `Дні з таблеткою: ${r.b}`;
        tip.append(a, b, c); tip.hidden = false;
        const bx = box.getBoundingClientRect();
        const px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - bx.left;
        tip.style.left = Math.max(0, Math.min(px + 10, bx.width - tip.offsetWidth)) + "px";
        tip.style.top = "0px";
      };
      hit.addEventListener("pointermove", show);
      hit.addEventListener("pointerdown", show);
      hit.addEventListener("pointerleave", () => { tip.hidden = true; svg.querySelectorAll("rect[fill='var(--accent)']").forEach((b) => b.setAttribute("opacity", ".9")); });
    });
  }

  // Тиск за 30 днів. rows: [{day, p, d, pain, int, title}] — p середній тиск, d зміна за добу (можуть бути null).
  // Зверху — лінія тиску з позначками днів болю, знизу — стовпчики зміни; яскраві — від 4 гПа.
  const JUMP = 4;
  const sgn = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toLocaleString("uk-UA", { maximumFractionDigits: 1 });
  function pressure(box, rows, onOpen) {
    box.innerHTML = "";
    const has = rows.filter((r) => r.p != null);
    const W = Math.max(box.clientWidth || 320, 260), H = 270, m = { l: 38, r: 8 };
    const A = { t: 14, b: 150 }, B = { t: 176, b: 240 };
    let lo = Math.floor((Math.min(...has.map((r) => r.p)) - 1) / 5) * 5, hi = Math.ceil((Math.max(...has.map((r) => r.p)) + 1) / 5) * 5;
    if ((hi - lo) % 10) lo -= 5; // щоб середня поділка була круглою
    const dm = Math.max(8, Math.ceil(Math.max(...rows.map((r) => Math.abs(r.d || 0)))));
    const step = (W - m.l - m.r) / rows.length, x = (i) => m.l + step * (i + 0.5);
    const y = (v) => A.b - ((v - lo) / (hi - lo)) * (A.b - A.t), mid = (B.t + B.b) / 2, yd = (v) => mid - (v / dm) * ((B.b - B.t) / 2);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", tabindex: "0", "aria-label": "Тиск за 30 днів. Стрілками вліво і вправо — по днях." }, box);
    const txt = (s, X, Y, a) => { const t = el("text", { x: X, y: Y, "text-anchor": a || "end" }, svg); t.textContent = s; };
    rows.forEach((r, i) => { if (r.pain) el("rect", { x: x(i) - step / 2, y: A.t, width: step, height: B.b - A.t, fill: "var(--accent-soft)" }, svg); });
    [lo, (lo + hi) / 2, hi].forEach((v) => { el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: "var(--chart-grid)" }, svg); txt(Math.round(v), m.l - 6, y(v) + 4); });
    [JUMP, -JUMP].forEach((v) => { el("line", { x1: m.l, x2: W - m.r, y1: yd(v), y2: yd(v), stroke: "var(--border-strong)", "stroke-dasharray": "2 4" }, svg); txt(sgn(v), m.l - 6, yd(v) + 4); });
    el("line", { x1: m.l, x2: W - m.r, y1: mid, y2: mid, stroke: "var(--chart-grid)" }, svg);
    let path = "", pen = false;
    rows.forEach((r, i) => { if (r.p == null) { pen = false; return; } path += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(r.p).toFixed(1)}`; pen = true; });
    el("path", { d: path, fill: "none", stroke: "var(--text-muted)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    const bw = Math.max(3, Math.min(12, step * 0.6));
    rows.forEach((r, i) => {
      if (r.d) el("rect", { x: x(i) - bw / 2, y: Math.min(mid, yd(r.d)), width: bw, height: Math.max(1, Math.abs(yd(r.d) - mid)), rx: 2, fill: Math.abs(r.d) >= JUMP ? "var(--risk-mid)" : "var(--chart-muted)" }, svg);
      if (r.pain) el("circle", { cx: x(i), cy: r.p == null ? A.b : y(r.p), r: 5.5, fill: "var(--accent)", stroke: "var(--surface)", "stroke-width": 2 }, svg);
    });
    const every = Math.ceil(rows.length / Math.max(4, Math.floor(W / 80)));
    rows.forEach((r, i) => { if ((rows.length - 1 - i) % every === 0) { const last = i === rows.length - 1; txt(last ? "сьогодні" : r.title, last ? W - m.r : x(i), H - 8, last ? "end" : "middle"); } });
    const cur = el("line", { y1: A.t, y2: B.b, stroke: "var(--text)", "stroke-width": 1, visibility: "hidden" }, svg);
    const tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true; tip.setAttribute("role", "status"); box.appendChild(tip);
    let at = -1;
    const show = (i) => {
      at = Math.max(0, Math.min(rows.length - 1, i)); const r = rows[at];
      tip.innerHTML = "";
      [r.title, r.p == null ? "Немає даних про тиск" : `${Math.round(r.p)} гПа${r.d == null ? "" : `, за добу ${sgn(r.d)}`}`, r.pain ? "Боліло" + (r.int != null ? `, сила ${r.int}` : "") : r.known ? "Без болю" : "До першого запису"].forEach((s, k) => { const d = document.createElement("div"); if (!k) d.className = "t"; d.textContent = s; tip.appendChild(d); });
      tip.hidden = false; cur.setAttribute("visibility", "visible"); cur.setAttribute("x1", x(at)); cur.setAttribute("x2", x(at));
      const k = box.clientWidth / W, px = x(at) * k;
      tip.style.top = "0px"; tip.style.left = (px + 10 + tip.offsetWidth > box.clientWidth ? Math.max(0, px - 10 - tip.offsetWidth) : px + 10) + "px";
    };
    const hide = () => { tip.hidden = true; cur.setAttribute("visibility", "hidden"); };
    const idx = (ev) => { const b = svg.getBoundingClientRect(); return Math.floor(((ev.clientX - b.left) * (W / b.width) - m.l) / step); };
    svg.addEventListener("pointermove", (ev) => show(idx(ev)));
    svg.addEventListener("pointerdown", (ev) => show(idx(ev)));
    svg.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse") hide(); });
    svg.addEventListener("blur", hide);
    svg.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") { ev.preventDefault(); show(at < 0 ? rows.length - 1 : at + (ev.key === "ArrowLeft" ? -1 : 1)); }
      else if (ev.key === "Enter" && at >= 0 && rows[at].pain) onOpen(rows[at].day);
      else if (ev.key === "Escape") hide();
    });
    svg.addEventListener("dblclick", (ev) => { const r = rows[idx(ev)]; if (r && r.pain) onOpen(r.day); });
    const tbl = document.createElement("table"); tbl.className = "sr-only";
    tbl.innerHTML = "<caption>Тиск за 30 днів</caption><tr><th>День</th><th>Тиск, гПа</th><th>Зміна за добу</th><th>Біль</th></tr>";
    rows.forEach((r) => { const tr = tbl.insertRow(); [r.title, r.p ?? "—", r.d == null ? "—" : sgn(r.d), r.pain ? "так" : "ні"].forEach((v) => { tr.insertCell().textContent = v; }); });
    box.appendChild(tbl);
  }

  // rows: [{label, n, muted?}]
  function hbars(box, rows, fmt) {
    box.innerHTML = "";
    const max = Math.max(1, ...rows.map((r) => r.n));
    const top = Math.max(...rows.map((r) => r.n));
    if (!rows.some((r) => r.n)) { box.innerHTML = '<p class="small muted">Немає даних</p>'; return; }
    rows.forEach((r) => {
      const row = document.createElement("div"); row.className = "hbar";
      const l = document.createElement("span"); l.textContent = r.label;
      const t = document.createElement("div"); t.className = "hbar-track";
      const f = document.createElement("div"); f.className = "hbar-fill" + (r.muted ? " muted" : "");
      if (!r.muted && r.n !== top) f.style.opacity = ".5";
      f.style.width = (r.n / max) * 100 + "%";
      t.appendChild(f);
      const v = document.createElement("span"); v.className = "v"; v.textContent = fmt ? fmt(r) : r.n;
      row.append(l, t, v); box.appendChild(row);
    });
  }

  // days: Map day -> level ('ok'|'l1'|'l2'|'l3'), weeks: скільки тижнів показати.
  // months: контейнер для підписів місяців над стовпчиками-тижнями.
  const LEVEL_TXT = { ok: "без болю", l1: "слабкий біль", l2: "середній біль", l3: "сильний біль" };
  function heat(box, days, weeks, dayKey, months) {
    box.innerHTML = ""; if (months) months.innerHTML = "";
    const now = new Date(); now.setHours(12, 0, 0, 0);
    const end = new Date(now); end.setDate(end.getDate() + (7 - ((end.getDay() + 6) % 7) - 1)); // неділя цього тижня
    const start = new Date(end); start.setDate(start.getDate() - weeks * 7 + 1);
    let col = 0, lastMon = -1;
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const i = document.createElement("i");
      const k = dayKey(d);
      if (d > now) i.className = "out";
      else {
        if (days.has(k)) i.className = days.get(k);
        i.dataset.day = k;
        i.title = `${d.getDate()} ${MON[d.getMonth()]}: ${LEVEL_TXT[days.get(k)] || "немає запису"}`;
      }
      box.appendChild(i);
      if ((d.getDay() + 6) % 7 === 0) { // понеділок — новий стовпчик
        if (months && d.getMonth() !== lastMon && d.getDate() <= 7) {
          const s = document.createElement("span"); s.textContent = MON[d.getMonth()]; s.style.left = col * 15 + "px"; months.appendChild(s);
          lastMon = d.getMonth();
        }
        col++;
      }
    }
    const sc = box.parentElement; if (sc) sc.scrollLeft = sc.scrollWidth;
  }

  window.Charts = { months, pressure, hbars, heat, monLabel };
})();
