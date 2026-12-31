/* app.js — екрани, навігація і відмальовування. Дані — тільки через Store. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const { T } = Tags;
  const dayKey = Env.dayKey, shift = Env.shift;
  const S = { episodes: [], okDays: [], prefs: Store.prefs(), place: null, env: {}, envErrors: [], model: null, range: 365 };

  /* ---------- дрібні помічники ---------- */
  const pad = (n) => String(n).padStart(2, "0");
  const toLocalInput = (iso) => { if (!iso) return ""; const d = new Date(iso); return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
  const hm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fmtN = (x, k = 0) => Number(x).toLocaleString("uk-UA", { maximumFractionDigits: k, minimumFractionDigits: k });
  const MON_FULL = ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень", "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"];
  const MON_SHORT = ["січ", "лют", "бер", "кві", "тра", "чер", "лип", "сер", "вер", "жов", "лис", "гру"];
  const WD = ["Понеділок", "Вівторок", "Середа", "Четвер", "П’ятниця", "Субота", "Неділя"];
  const WD_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
  // Тривалість: точна (старі записи з «Минуло») або приблизна (чипи, версія 7).
  const durKeyMs = (ms) => (ms < 3600e3 ? "lt1" : ms < 4 * 3600e3 ? "h1_4" : ms < 24 * 3600e3 ? "h4_24" : "day");
  const durKey = (e) => e.duration || (e.ended_at ? durKeyMs(new Date(e.ended_at) - new Date(e.started_at)) : null);
  const durLabel = (e) => (e.ended_at ? durText(new Date(e.ended_at) - new Date(e.started_at)) : e.duration ? T.duration[e.duration] : "");
  const durText = (ms) => { const m = Math.max(0, Math.round(ms / 6e4)); const h = Math.floor(m / 60); return h ? `${h} год ${m % 60} хв` : `${m} хв`; };
  const dmy = (d) => `${d.getDate()} ${MON_SHORT[d.getMonth()]}`;
  // Тост кладемо у відкритий лист, інакше лист (верхній шар) його перекриває.
  function toast(text) {
    const t = document.createElement("div"); t.className = "toast"; t.textContent = text; t.setAttribute("role", "status");
    const host = [...document.querySelectorAll("dialog[open]")].pop() || document.body;
    host.appendChild(t); setTimeout(() => t.remove(), 2600);
  }
  // Українська множина: pl(5, "запис", "записи", "записів") → "5 записів".
  const PR = new Intl.PluralRules("uk");
  const pl = (n, one, few, many) => `${n} ${{ one, few, many, other: few }[PR.select(n)] || many}`;
  // Помилка всередині листа — під полями, поруч із кнопкою.
  function sheetErr(id, text) { const m = $(id); m.textContent = text || ""; m.hidden = !text; }
  // Своє підтвердження замість confirm(): повертає true / false.
  function ask(title, text, yes, no) {
    return new Promise((res) => {
      const d = $("#ask-sheet"); let done = false;
      // d.dataset.choice: "yes" | "no" | "close" — щоб відрізнити «Ні» від закриття листа.
      const end = (v, how) => { if (done) return; done = true; d.dataset.choice = how; if (d.open) d.close(); res(v); };
      $("#ask-title").textContent = title; $("#ask-text").textContent = text;
      $("#ask-yes").textContent = yes; $("#ask-no").textContent = no;
      $("#ask-yes").onclick = () => end(true, "yes"); $("#ask-no").onclick = () => end(false, "no");
      d.addEventListener("close", () => end(false, "close"), { once: true });
      d.showModal();
    });
  }
  function busy(btn, on) { btn.classList.toggle("loading", on); btn.disabled = on; }
  // Сила болю 0–10: 11 кнопок замість повзунка. Повторний тап знімає вибір.
  function intChips(box, value, onPick) {
    box.innerHTML = "";
    for (let n = 0; n <= 10; n++) {
      const b = document.createElement("button"); b.type = "button"; b.className = "int-chip"; b.textContent = n;
      b.setAttribute("aria-pressed", value === n); b.setAttribute("aria-label", `Сила ${n} з 10`);
      b.onclick = () => { value = value === n ? null : n; [...box.children].forEach((c, i) => c.setAttribute("aria-pressed", value === i)); onPick(value); };
      box.appendChild(b);
    }
  }
  // «Коли?» — швидкі варіанти «N хв тому» або свій час. Повертає ISO або null (закрили).
  const AGO = [[0, "Зараз"], [15, "15 хв тому"], [30, "30 хв тому"], [60, "1 год тому"], [120, "2 год тому"], [180, "3 год тому"]];
  function agoChips(box, min, onPick) {
    box.innerHTML = "";
    const now = Date.now();
    AGO.filter(([m]) => !min || now - m * 6e4 >= min).forEach(([m, label]) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.textContent = label;
      b.onclick = () => { [...box.children].forEach((c) => { c.classList.toggle("on", c === b); c.setAttribute("aria-pressed", c === b); }); onPick(new Date(now - m * 6e4).toISOString()); };
      box.appendChild(b);
    });
  }
  // «Зранку / В обід / Ввечері» — ставить годину на вибраний день. Якщо ця година ще не настала — береться вчора.
  const DAYPART = [[8, "Зранку", "Учора зранку"], [13, "В обід", "Учора в обід"], [19, "Ввечері", "Учора ввечері"]];
  function daypartChips(box, base, onPick) {
    box.innerHTML = "";
    const now = Date.now();
    const isToday = dayKey(base) === dayKey(new Date());
    DAYPART.forEach(([h, label, yLabel]) => {
      const d = new Date(base); d.setHours(h, 0, 0, 0);
      const past = isToday && +d > now;
      if (past) d.setDate(d.getDate() - 1);
      const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.textContent = past ? yLabel : label;
      b.onclick = () => { [...box.children].forEach((c) => { c.classList.toggle("on", c === b); c.setAttribute("aria-pressed", c === b); }); onPick(d.toISOString()); };
      box.appendChild(b);
    });
  }
  // На десктопі в Chrome/Edge клік по полю відкриває вибір дати з колонками годин і хвилин.
  // userAgentData є лише в Chromium; у Safari/Firefox вибір без часу, там лишаємо введення цифрами.
  const chromiumDesktop = matchMedia("(pointer: fine)").matches && !!navigator.userAgentData;
  function pickerOnClick(inp) {
    if (!chromiumDesktop || typeof inp.showPicker !== "function") return;
    inp.addEventListener("click", () => { try { inp.showPicker(); } catch (_) {} });
  }
  pickerOnClick(document.getElementById("ep-start"));
  function fail(e) { console.error(e); toast(e && e.message ? e.message : "Щось пішло не так"); }
  const today = () => dayKey(new Date());

  /* ---------- тема ---------- */
  function applyTheme(t) {
    const root = document.documentElement;
    if (t === "light" || t === "dark") root.dataset.theme = t; else delete root.dataset.theme;
    requestAnimationFrame(() => { $('meta[name="theme-color"]').content = getComputedStyle(document.body).backgroundColor; });
    $$("#theme-seg .seg").forEach((b) => b.classList.toggle("active", b.dataset.themeV === (t || "system")));
  }
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => applyTheme(S.prefs.theme));

  /* ---------- навігація ---------- */
  function go(name) {
    $$(".screen").forEach((s) => s.classList.toggle("active", s.id === "screen-" + name));
    $$(".tab").forEach((t, i) => {
      const on = t.dataset.go === name;
      t.classList.toggle("active", on);
      if (on) { t.setAttribute("aria-current", "page"); $("#tabs").style.setProperty("--i", i); } else t.removeAttribute("aria-current");
    });
    const app = name !== "auth" && name !== "reset";
    $("#tabs").hidden = !app; document.body.classList.toggle("no-tabs", !app);
    if (name === "stats") renderStats();
    window.scrollTo(0, 0);
  }
  $$("[data-go]").forEach((b) => b.addEventListener("click", () => go(b.dataset.go)));

  /* ---------- вхід ---------- */
  let authTab = "in";
  $$("[data-authtab]").forEach((b) => b.addEventListener("click", () => {
    authTab = b.dataset.authtab;
    $$("[data-authtab]").forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", x === b); });
    $("#auth-go").textContent = authTab === "in" ? "Увійти" : "Створити акаунт";
    $("#auth-forgot").hidden = authTab !== "in";
    $("#auth-pass").autocomplete = authTab === "in" ? "current-password" : "new-password";
    $("#auth-msg").hidden = true;
  }));
  function authMsg(text, ok) { const m = $("#auth-msg"); m.textContent = text; m.className = "note " + (ok ? "ok" : "error"); m.hidden = false; }
  // Помилки Supabase → зрозумілі тексти українською.
  function authText(e) {
    const m = String((e && e.message) || e);
    if (/[а-яіїєґ]/i.test(m)) return m; // уже наш текст
    if (/invalid login/i.test(m)) return "Невірна пошта або пароль.";
    if (/not confirmed/i.test(m)) return "Спершу підтвердь пошту за посиланням з листа.";
    if (/already registered|already exists/i.test(m)) return "Акаунт з цією поштою вже є. Перейди на «Вхід».";
    if (/rate limit|too many|seconds/i.test(m)) return "Забагато спроб. Зачекай хвилину й спробуй ще раз.";
    if (/password.*(at least|short|weak)|weak password/i.test(m)) return "Пароль заслабкий. Візьми довший, з цифрами й літерами.";
    if (/same password|different from the old/i.test(m)) return "Новий пароль має відрізнятися від старого.";
    if (/invalid.*email|email.*invalid/i.test(m)) return "Перевір адресу пошти.";
    if (/fetch|network|failed to/i.test(m) || !navigator.onLine) return "Немає зʼєднання з сервером. Перевір інтернет.";
    return "Не вдалося. Спробуй ще раз. (" + m + ")";
  }
  $("#auth-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    $("#auth-msg").hidden = true;
    const email = $("#auth-email").value.trim(), pass = $("#auth-pass").value;
    if (!/^\S+@\S+\.\S+$/.test(email)) return authMsg("Перевір адресу пошти.");
    if (pass.length < 6) return authMsg("Пароль — щонайменше 6 символів.");
    const btn = $("#auth-go"); busy(btn, true);
    try {
      if (authTab === "in") await Store.signIn(email, pass);
      else {
        const r = await Store.signUp(email, pass);
        if (r.needsConfirm) { busy(btn, false); return authMsg("Лист з підтвердженням уже на пошті. Відкрий посилання й увійди. Якщо акаунт з цією поштою вже є — просто увійди.", true); }
      }
      await offerMigrate();
      await enter();
    } catch (e) {
      authMsg(authText(e));
    } finally { busy(btn, false); }
  });
  // Записи гостя переносимо в акаунт лише за згодою.
  async function offerMigrate() {
    const n = Store.guestCount();
    if (!n) return;
    const yes = await ask("Перенести записи?", `У цьому браузері є ${pl(n, "запис", "записи", "записів")} без акаунта. Перенести в акаунт ${Store.user.email}?`, "Перенести", "Ні, залишити в браузері");
    if (!yes) return;
    try { const moved = await Store.migrateGuest(); if (moved) toast(`Перенесено: ${pl(moved, "запис", "записи", "записів")}`); }
    catch (e) { toast("Не вдалося перенести записи. Вони лишились у браузері."); }
  }
  $("#auth-forgot").addEventListener("click", async () => {
    const email = $("#auth-email").value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) { $("#auth-email").focus(); return authMsg("Впиши пошту, на яку зареєстровано акаунт, і натисни ще раз."); }
    const btn = $("#auth-forgot"); btn.disabled = true;
    try { await Store.resetPassword(email); authMsg("Якщо акаунт з цією поштою є, лист із посиланням для нового пароля вже в дорозі.", true); }
    catch (e) { authMsg(authText(e)); }
    finally { btn.disabled = false; }
  });
  $("#reset-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const pass = $("#reset-pass").value, msg = $("#reset-msg");
    msg.hidden = true;
    if (pass.length < 6) { msg.textContent = "Пароль — щонайменше 6 символів."; msg.hidden = false; return; }
    const btn = $("#reset-go"); busy(btn, true);
    try {
      await Store.updatePassword(pass); history.replaceState(null, "", location.pathname); $("#reset-pass").value = "";
      if (changingPass) { changingPass = false; go("settings"); toast("Пароль змінено"); } else { toast("Пароль змінено"); await enter(); }
    }
    catch (e) { msg.textContent = authText(e); msg.hidden = false; }
    finally { busy(btn, false); }
  });
  $("#auth-guest").addEventListener("click", () => { Store.useGuest(); enter(); });
  // «Змінити пароль» у налаштуваннях — той самий екран, що й після листа.
  let changingPass = false;
  $("#reset-cancel").addEventListener("click", () => { changingPass = false; go("settings"); });

  /* ---------- завантаження ---------- */
  async function enter() {
    go("home");
    S.prefs = await Store.pullPrefs().catch(() => Store.prefs());
    applyTheme(S.prefs.theme);
    renderSettings();
    renderRisk();
    await reload();
    loadEnv();
  }
  async function reload() {
    try { [S.episodes, S.okDays] = await Promise.all([Store.list(), Store.okDays()]); }
    catch (e) { fail(e); }
    renderHome(); renderHistory(); renderNet(); openHash();
    if (Object.keys(S.env).length) { S.model = Env.analyze(S.episodes, S.env); renderRisk(); }
    if ($("#screen-stats").classList.contains("active")) renderStats();
  }
  async function loadEnv() {
    try {
      S.place = await Env.place(S.prefs);
      renderLocNow();
      const first = S.episodes.length ? dayKey(new Date(S.episodes[S.episodes.length - 1].started_at)) : today();
      const r = await Env.load(S.place, first < shift(today(), -30) ? first : shift(today(), -30)); // щонайменше 30 днів — для графіка тиску
      S.env = r.days; S.envErrors = r.errors;
    } catch (e) { S.envErrors = [String(e)]; }
    S.model = Env.analyze(S.episodes, S.env);
    renderRisk(); pushSync();
    if ($("#screen-stats").classList.contains("active")) { renderFactors(); renderPressure(); }
  }

  /* ---------- головна ---------- */
  // З версії 7 біль — це факт: «Болить» одразу створює запис. Кнопки «Минуло» і стану «Болить зараз» немає.
  function renderHome() {
    const d = new Date();
    $("#home-date").textContent = `${WD[(d.getDay() + 6) % 7]}, ${d.getDate()} ${MON_SHORT[d.getMonth()]}`;
    renderList($("#recent-list"), S.episodes.slice(0, 3), true);
    renderRelief();
  }
  $("#btn-pain").addEventListener("click", async () => {
    const now = new Date();
    try {
      const e = await Store.add({ started_at: now.toISOString(), onset: Tags.onsetOf(now) });
      if (S.okDays.includes(today())) await Store.unmarkOk(today());
      await reload();
      openSheet(e, { title: "Болить", live: true, undo: true });
    } catch (err) { fail(err); }
  });
  async function undoPain(id) {
    try { await Store.remove(id); if (sheet.open) sheet.close(); await reload(); toast("Запис прибрано"); } catch (e) { fail(e); }
  }
  $("#btn-past").addEventListener("click", () => openSheet(null, { title: "Минулий епізод" }));

  // Який день показує прогноз: 0 — сьогодні, 1 — завтра, 2 — післязавтра. Увечері за замовчуванням — завтра.
  S.riskDay = new Date().getHours() < 18 ? 0 : 1;
  const dayName = (i, k) => { const dt = new Date(k + "T12:00:00"); return i === 0 ? "Сьогодні" : i === 1 ? "Завтра" : WD_SHORT[(dt.getDay() + 6) % 7] + ", " + dt.getDate(); };
  const ICON = {
    gauge: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 12l4-4M12 7v1M7 12h1M16 12h1"/></svg>',
    temp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/></svg>',
    magnet: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4v8a6 6 0 0 0 12 0V4M6 4h4v8a2 2 0 0 0 4 0V4h4"/></svg>',
    wind: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/></svg>',
  };
  function renderRisk() {
    const card = $("#risk-card");
    const m = S.model, t = today(), sel = shift(t, S.riskDay);
    $("#risk-place span").textContent = S.place ? (S.place.name || "За геолокацією") + (S.place.how === "default" ? " · змінити" : "") : "";
    $("#risk-when").textContent = S.riskDay === 0 ? "Ризик сьогодні" : S.riskDay === 1 ? "Ризик на завтра" : "Ризик: " + WD[(new Date(sel + "T12:00:00").getDay() + 6) % 7].toLowerCase();
    const r = m ? Env.riskFor(S.env[sel], m) : null;
    const why = $("#risk-why"), chips = $("#risk-factors"), days = $("#risk-days"), line = $("#env-line"), note = $("#risk-note");
    chips.innerHTML = ""; days.innerHTML = ""; line.innerHTML = "";
    if (!r) {
      card.dataset.level = ""; $("#risk-level").textContent = "—";
      why.textContent = S.envErrors.length ? "Не вдалося завантажити погоду. Перевір інтернет." : "Завантажую погоду…";
      note.textContent = ""; note.parentElement.hidden = true; $("#risk-few").hidden = true; return;
    }
    card.dataset.level = r.level;
    $("#risk-level").textContent = Env.LEVEL[r.level];
    const names = r.factors.map((f) => f.label.toLowerCase()).join(", ");
    why.textContent = r.level !== "low"
      ? `${r.factors.map((f) => f.label).join(", ")}. ${m.analyzed ? `У такі дні в тебе болить приблизно у ${fmtN(r.mult, 1)} раза частіше, ніж зазвичай.` : "За загальною оцінкою, у такі дні голова болить частіше."}`
      : r.factors.length ? `Є слабкі чинники (${names}), але ризик майже такий, як у звичайний день.` : "Нічого незвичного в погоді.";
    if (r.level !== "low") r.factors.forEach((f) => { const c = document.createElement("span"); c.className = "chip static"; c.textContent = f.label; chips.appendChild(c); });
    [0, 1, 2].forEach((i) => {
      const k = shift(t, i), rr = Env.riskFor(S.env[k], m);
      const d = document.createElement("button"); d.type = "button"; d.className = "seg"; if (rr) d.dataset.level = rr.level;
      d.setAttribute("aria-pressed", i === S.riskDay);
      d.innerHTML = `<span></span><i class="lv-mark" aria-hidden="true"></i><span class="sr-only"></span>`;
      d.querySelector("span").textContent = dayName(i, k);
      d.querySelector(".sr-only").textContent = ", ризик " + (rr ? Env.LEVEL[rr.level].toLowerCase() : "невідомий");
      d.onclick = () => { S.riskDay = i; renderRisk(); };
      days.appendChild(d);
    });
    const e = S.env[sel] || {};
    // Плитки умов. «hot» — значення за порогом моделі (тиск ±4 гПа, спека 29°, Kp≥5, PM2.5≥25).
    const tiles = [];
    if (e.pressure_mean != null) {
      const dl = e.pressure_delta, hot = dl != null && Math.abs(dl) >= 4;
      tiles.push(["gauge", "Тиск", `${fmtN(e.pressure_mean)} гПа`, dl != null ? `${dl > 0 ? "↑" : dl < 0 ? "↓" : ""} ${fmtN(Math.abs(dl), 1)} за добу` : "", hot]);
    }
    if (e.temp_max != null) tiles.push(["temp", "Температура", `до ${fmtN(e.temp_max)} °C`, "", e.temp_max >= 29]);
    if (e.kp_max != null) tiles.push(["magnet", "Магнітне поле", (e.kp_max >= 5 ? "Буря" : e.kp_max >= 4 ? "Збурене" : "Спокійне") + ` · Kp ${fmtN(e.kp_max, 1)}`, "", e.kp_max >= 5]);
    if (e.pm25_mean != null) tiles.push(["wind", "Повітря", (e.pm25_mean >= 25 ? "Брудне" : e.pm25_mean >= 15 ? "Помірне" : "Чисте") + ` · PM2.5 ${fmtN(e.pm25_mean)} мкг/м³`, "", e.pm25_mean >= 25]);
    tiles.forEach(([ic, k, v, dv, hot]) => {
      const t = document.createElement("div"); t.className = "env-tile" + (hot ? " hot" : "");
      t.innerHTML = `${ICON[ic]}<span><small></small><b></b></span>`;
      t.querySelector("small").textContent = k;
      const b = t.querySelector("b"); b.textContent = v;
      if (dv) { const x = document.createElement("em"); x.textContent = " " + dv.trim(); b.appendChild(x); }
      line.appendChild(t);
    });
    note.parentElement.hidden = false;
    const few = $("#risk-few"); few.hidden = m.analyzed;
    if (!m.analyzed) few.textContent = "Твоїх даних замало. " + needText(m) + " Поки що це загальна оцінка, а не про тебе.";
    note.textContent = (m.analyzed ? `Оцінка за твоїми даними: ${pl(m.n, "день", "дні", "днів")}, з них з болем — ${m.e}.` : "Це підказка, а не медичний висновок.")
      + (S.envErrors.length ? " Частина даних тимчасово недоступна." : "");
  }

  // «Є 12 з 30 днів і 2 з 5 днів болю.»
  function needText(m) {
    const N = Env.NEED, bits = [];
    if (m.n < N.days) bits.push(`${m.n} з ${N.days} днів щоденника`);
    if (m.e < N.eps) bits.push(`${m.e} з ${N.eps} днів болю`);
    return `Є ${bits.join(" і ")}.`;
  }

  /* ---------- «Чи допомогла таблетка?» ----------
     Через 2 години після останньої таблетки й до 48 годин. Відповідь пишеться в relief запису. */
  const RELIEF_AFTER = 2 * 3600e3, RELIEF_UNTIL = 48 * 3600e3, LS_SKIP = "nimb_relief_skip";
  const skipped = () => { try { return JSON.parse(localStorage.getItem(LS_SKIP) || "[]"); } catch { return []; } };
  const lastMed = (e) => Math.max(0, ...(e.meds || []).map((m) => (m.at ? +new Date(m.at) : 0)));
  let reliefEp = null;
  function renderRelief() {
    const card = $("#relief-card"), skip = skipped(), now = Date.now();
    reliefEp = S.episodes.find((e) => { const t = lastMed(e), age = now - t; return t && !e.relief && age >= RELIEF_AFTER && age <= RELIEF_UNTIL && !skip.includes(e.id); }) || null;
    card.hidden = !reliefEp;
    if (!reliefEp) return;
    const d = new Date(lastMed(reliefEp)), k = dayKey(d);
    const names = [...new Set(reliefEp.meds.map((m) => T.meds[m.name] || m.name))].join(", ");
    $("#relief-sub").textContent = `${names}, ${k === today() ? "сьогодні" : k === shift(today(), -1) ? "вчора" : dmy(d)} о ${hm(d)}`;
    const row = $("#relief-row"); row.innerHTML = "";
    Object.entries(T.relief).forEach(([v, label]) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "btn ghost"; b.textContent = label;
      b.onclick = () => { $$(".btn", row).forEach((x) => (x.disabled = true)); answerRelief(reliefEp, v); };
      row.appendChild(b);
    });
  }
  async function answerRelief(e, v) {
    try { await Store.update(e.id, { ...e, relief: v }); await reload(); toast("Записано"); } catch (err) { fail(err); renderRelief(); }
  }
  $("#relief-skip").addEventListener("click", () => {
    try { localStorage.setItem(LS_SKIP, JSON.stringify([...skipped(), reliefEp.id].slice(-50))); } catch {}
    renderRelief();
  });
  setInterval(() => { if (!document.hidden && Store.mode !== "none") renderRelief(); }, 60e3);
  // Перехід зі сповіщення: #relief=ID[&answer=yes|no] або #risk=1.
  let pendingHash = /^#(relief|risk)=/.test(location.hash) ? location.hash : "";
  function openHash() {
    if (!pendingHash || Store.mode === "none") return;
    const q = new URLSearchParams(pendingHash.slice(1)); pendingHash = "";
    if (location.hash) history.replaceState(null, "", location.pathname);
    go("home");
    if (q.has("risk")) { const h = new Date().getHours(); S.riskDay = h >= 17 ? 1 : 0; renderRisk(); $("#risk-card").scrollIntoView({ block: "center" }); return; }
    const e = S.episodes.find((x) => x.id === q.get("relief"));
    if (!e) return;
    if (["yes", "no"].includes(q.get("answer"))) answerRelief(e, q.get("answer"));
    else if (reliefEp !== e) openSheet(e);
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (ev) => {
    if (ev.data && ev.data.nimb === "open" && /^#(relief|risk)=/.test(ev.data.hash)) { pendingHash = ev.data.hash; if (Store.mode !== "none") reload(); }
  });

  /* ---------- список записів ---------- */
  function epTitle(e) {
    const bits = [T.onset[e.onset] || "Біль"];
    if (e.meds && e.meds.length) bits.push(e.meds.length > 1 ? `${e.meds.length} таблетки` : e.meds[0].name);
    if (T.typeShort[e.type]) bits.push(T.typeShort[e.type]);
    return bits.join(" · ");
  }
  function renderList(box, items, compact) {
    box.innerHTML = ""; box.classList.toggle("is-empty", !items.length);
    if (!items.length) { box.innerHTML = `<p class="empty">${Store.stale && !S.episodes.length ? "Не вдалося завантажити записи. Перевір інтернет." : compact ? "Поки немає записів. Коли заболить — тисни «Болить»." : "Нічого не знайшов"}</p>`; return; }
    items.forEach((e) => {
      const d = new Date(e.started_at);
      const b = document.createElement("button"); b.className = "item";
      b.innerHTML = `<span class="date"><b></b><span></span></span><span class="what"><b></b><p></p></span><span class="int"></span>`;
      b.querySelector(".date b").textContent = d.getDate();
      b.querySelector(".date span").textContent = MON_SHORT[d.getMonth()];
      b.querySelector(".what b").textContent = epTitle(e);
      const sub = b.querySelector(".what p"), trig = e.triggers || [];
      if (e.note) sub.textContent = "«" + e.note.split("\n")[0] + "»";
      else if (trig.length) { sub.className = "trig"; trig.forEach((x) => { const c = document.createElement("span"); c.className = "chip static"; c.textContent = T.triggers[x] || x; sub.appendChild(c); }); }
      else sub.textContent = durLabel(e) || "Тригери не вказано";
      const i = b.querySelector(".int");
      i.innerHTML = `<span>Сила</span><b></b><span>/10</span>`;
      if (e.intensity != null) { i.querySelector("b").textContent = e.intensity; i.dataset.i = ""; i.style.setProperty("--i", e.intensity); i.classList.toggle("hi", e.intensity >= 7); i.setAttribute("aria-label", `Сила ${e.intensity} з 10`); }
      else { i.querySelector("b").textContent = "—"; i.lastChild.remove(); i.classList.add("none"); i.setAttribute("aria-label", "Сила не вказана"); }
      b.onclick = () => openSheet(e);
      box.appendChild(b);
    });
  }

  /* ---------- історія ---------- */
  let histF = "";
  $$("#hist-f .chip").forEach((b) => b.addEventListener("click", () => {
    histF = b.dataset.f;
    $$("#hist-f .chip").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
    renderHistory();
  }));
  function renderHistory() {
    const q = $("#hist-q").value.trim().toLowerCase();
    const fOk = (e) => histF === "" || (histF === "strong" && e.intensity >= 7) || (histF === "meds" && e.meds && e.meds.length) || (histF === "aura" && e.type === "migraine_aura");
    // Дні без запису — дні без болю, окремо їх не показуємо.
    const items = S.episodes.filter((e) => fOk(e) && (!q || [e.note, epTitle(e), T.type[e.type], ...(e.type === "migraine_aura" ? ["аура", ...(e.aura || []).map((x) => T.aura[x])] : []), ...(e.triggers || []).map((x) => T.triggers[x])].join(" ").toLowerCase().includes(q))).map((e) => ({ at: e.started_at, e }));
    $("#hist-count").textContent = S.episodes.length ? pl(S.episodes.length, "запис", "записи", "записів") : "";
    const box = $("#hist-list"); box.innerHTML = "";
    if (!items.length) { box.innerHTML = `<p class="empty">${Store.stale && !S.episodes.length ? "Не вдалося завантажити записи. Перевір інтернет." : S.episodes.length ? "Нічого не знайшов" : "Поки немає записів. Можна імпортувати щоденник у Налаштуваннях."}</p>`; return; }
    let cur = null, list = null;
    items.forEach((it) => {
      const d = new Date(it.at), k = d.getFullYear() + "-" + d.getMonth();
      if (k !== cur) {
        cur = k;
        const n = items.filter((x) => x.e && (() => { const y = new Date(x.at); return y.getFullYear() + "-" + y.getMonth() === k; })()).length;
        const h = document.createElement("p"); h.className = "month-h"; h.textContent = `${MON_FULL[d.getMonth()]} ${d.getFullYear()} · ${n}`;
        list = document.createElement("div"); list.className = "list";
        box.append(h, list);
      }
      const tmp = document.createElement("div"); renderList(tmp, [it.e]); list.appendChild(tmp.firstChild);
    });
  }
  $("#hist-q").addEventListener("input", renderHistory);

  /* ---------- лист запису ---------- */
  const sheet = $("#ep-sheet");
  let editing = null, form = null, sheetLive = false;
  function chipGroup(name, labels, opts = {}) {
    const box = $(`[data-group="${name}"]`, sheet); box.innerHTML = "";
    Object.entries(labels).forEach(([k, v]) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.dataset.k = k; b.textContent = v;
      const paint = () => {
        if (name === "meds") { const n = form.meds.filter((m) => m.name === k).length; b.classList.toggle("on", n > 0); b.textContent = n > 1 ? `${v} ×${n}` : v; }
        else if (opts.single) b.classList.toggle("on", form[name] === k);
        else b.classList.toggle("on", form[name].includes(k));
        b.setAttribute("aria-pressed", b.classList.contains("on"));
      };
      b.onclick = () => {
        if (name === "meds") {
          const n = form.meds.filter((m) => m.name === k).length;
          if (n >= 2) form.meds = form.meds.filter((m) => m.name !== k);
          // «Болить» і редагування запису — поточний час; новий минулий епізод — час початку. Час потім можна змінити нижче.
          else form.meds.push({ name: k, at: sheetLive || editing ? new Date().toISOString() : fromLocalInput($("#ep-start").value) || new Date().toISOString() });
          $("#ep-relief-f").hidden = !form.meds.length;
          renderMedTimes();
        } else if (opts.single) { form[name] = form[name] === k ? null : k; if (name === "type") $("#ep-aura-f").hidden = form.type !== "migraine_aura"; }
        else form[name] = form[name].includes(k) ? form[name].filter((x) => x !== k) : [...form[name], k];
        $$(".chip", box).forEach((c) => c._paint());
      };
      b._paint = paint; paint(); box.appendChild(b);
    });
  }
  // Час кожної таблетки — окреме поле, щоб записати «випив 2 години тому».
  function renderMedTimes() {
    const box = $("#ep-med-times"); box.innerHTML = "";
    const count = {};
    form.meds.forEach((m) => {
      count[m.name] = (count[m.name] || 0) + 1;
      // Підпис окремо від поля: label навколо datetime-local на десктопі перекидає фокус на день і не дає змінити час.
      const l = document.createElement("div"); l.className = "med-time";
      const id = `ep-med-at-${box.children.length}`;
      const s = document.createElement("label"); s.htmlFor = id; s.textContent = `${T.meds[m.name] || m.name}${count[m.name] > 1 ? ` · ${count[m.name]}-га` : ""} — коли випив`;
      const inp = document.createElement("input"); inp.type = "datetime-local"; inp.id = id; inp.step = 60; pickerOnClick(inp);
      inp.value = toLocalInput(m.at || form.started_at); inp.max = toLocalInput(new Date().toISOString());
      inp.onchange = () => { const v = fromLocalInput(inp.value); if (v) m.at = v; };
      l.append(s, inp); box.appendChild(l);
    });
  }
  // Для минулого запису таблетки «в момент початку» їдуть разом із початком.
  const offChips = (box) => [...box.children].forEach((c) => { c.classList.remove("on"); c.removeAttribute("aria-pressed"); });
  $("#ep-start").addEventListener("change", (ev) => {
    if (ev.isTrusted) { offChips($("#ep-start-day")); offChips($("#ep-start-quick")); } // час змінили вручну
    const v = fromLocalInput($("#ep-start").value);
    if (!form || !v) return;
    form.meds.forEach((m) => { if (!m.at || m.at === form._start) m.at = v; });
    form._start = v; renderMedTimes();
  });
  function openSheet(e, opt = {}) {
    editing = e && e.id ? e : null;
    const now = new Date();
    form = {
      started_at: e ? e.started_at : now.toISOString(), ended_at: e ? e.ended_at : null, duration: e ? durKey(e) : null,
      intensity: e ? e.intensity : null, sides: [...((e && e.sides) || [])], meds: ((e && e.meds) || []).map((m) => ({ ...m })),
      relief: e ? e.relief : null, triggers: [...((e && e.triggers) || [])], nausea: !!(e && e.nausea), note: (e && e.note) || "",
      type: (e && e.type) || null, aura: [...((e && e.aura) || [])],
      onset: e ? e.onset : null, source: e ? e.source : "app",
    };
    sheetLive = !!opt.live;
    const st = new Date(form.started_at);
    $("#ep-title").textContent = opt.title || (editing ? `Запис · ${dmy(st)}, ${hm(form.started_at)}` : "Запис");
    $("#ep-start").value = toLocalInput(form.started_at);
    intChips($("#ep-int"), form.intensity, (v) => { form.intensity = v; });
    $("#ep-undo").hidden = !opt.undo;
    // Після «Болить» запис уже створено: «Скасувати» лише закрило б лист, тож там є «Натиснув випадково».
    $("#ep-cancel").hidden = !!opt.undo;
    $("#ep-nausea").checked = form.nausea;
    $("#ep-note").value = form.note;
    chipGroup("sides", T.sides); chipGroup("meds", T.meds); chipGroup("relief", T.relief, { single: true }); chipGroup("duration", T.duration, { single: true }); chipGroup("triggers", T.triggers);
    chipGroup("type", T.type, { single: true }); chipGroup("aura", T.aura); $("#ep-aura-f").hidden = form.type !== "migraine_aura";
    $("#ep-relief-f").hidden = !form.meds.length;
    form._start = form.started_at; renderMedTimes();
    // Під час болю — швидкі «почалося N хв тому».
    const setStart = (at) => { $("#ep-start").value = toLocalInput(at); $("#ep-start").dispatchEvent(new Event("change")); };
    const dayBox = $("#ep-start-day"), q = $("#ep-start-quick");
    daypartChips(dayBox, st, (at) => { offChips(q); setStart(at); });
    q.hidden = !sheetLive;
    if (sheetLive) agoChips(q, 0, (at) => { offChips(dayBox); setStart(at); });
    $("#ep-del").hidden = !editing;
    sheetErr("#ep-err", "");
    sheet.showModal();
  }
  $("#ep-undo").addEventListener("click", () => { if (editing) undoPain(editing.id); });
  $$("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
  $$("dialog.sheet").forEach((d) => d.addEventListener("click", (ev) => { if (ev.target === d) d.close(); }));
  async function saveEp(id, data) {
    try { await Store.update(id, data); await reload(); } catch (e) { fail(e); }
  }
  $("#ep-save").addEventListener("click", async () => {
    const start = fromLocalInput($("#ep-start").value) || new Date().toISOString();
    sheetErr("#ep-err", "");
    if (start > new Date(Date.now() + 5 * 6e4).toISOString()) return sheetErr("#ep-err", "Початок у майбутньому. Перевір дату й час.");
    if (form.meds.some((m) => m.at && +new Date(m.at) > Date.now() + 5 * 6e4)) return sheetErr("#ep-err", "Час таблетки в майбутньому. Перевір дату й час.");
    const { _start, ...rest } = form;
    const data = {
      ...rest, started_at: start,
      // Точний кінець (старі записи) лишаємо, поки тривалість та сама і початок не змінився.
      ended_at: form.ended_at && editing && editing.started_at === start && form.duration === durKey(editing) ? form.ended_at : null,
      onset: editing && editing.started_at === start && form.onset ? form.onset : Tags.onsetOf(new Date(start)),
      intensity: form.intensity,
      nausea: $("#ep-nausea").checked, note: $("#ep-note").value.trim(),
    };
    if (!data.meds.length) data.relief = null;
    const btn = $("#ep-save"); busy(btn, true);
    try {
      if (editing) await Store.update(editing.id, data); else await Store.add(data);
      const d = dayKey(new Date(start)); if (S.okDays.includes(d)) await Store.unmarkOk(d);
      sheet.close(); await reload();
      const due = lastMed(data) + RELIEF_AFTER;
      toast(!data.relief && due > Date.now() ? `Збережено. О ${hm(due)} запитаю, чи допомогла таблетка` : "Збережено");
    } catch (e) { console.error(e); sheetErr("#ep-err", "Не вдалося зберегти. " + (e.message || "")); } finally { busy(btn, false); }
  });
  $("#ep-del").addEventListener("click", async () => {
    if (!editing || !(await ask("Видалити запис?", "Запис зникне з історії й статистики.", "Видалити", "Залишити"))) return;
    try { await Store.remove(editing.id); sheet.close(); await reload(); toast("Видалено"); } catch (e) { sheetErr("#ep-err", "Не вдалося видалити. " + (e.message || "")); }
  });

  /* ---------- статистика ---------- */
  $$("#stats-range .seg").forEach((b) => b.addEventListener("click", () => {
    S.range = +b.dataset.range;
    $$("#stats-range .seg").forEach((x) => x.classList.toggle("active", x === b));
    renderStats();
  }));
  function inRange(e) { return !S.range || Date.now() - new Date(e.started_at) <= S.range * 864e5; }
  function kpi(label, value, sub, cls) {
    const d = document.createElement("div"); d.className = "stat";
    d.innerHTML = `<span class="stat-lab"></span><span class="stat-num"></span><span class="stat-sub"></span>`;
    d.children[0].textContent = label; d.children[1].textContent = value; d.children[2].textContent = sub || ""; if (cls) d.children[2].classList.add(cls);
    return d;
  }
  function renderStats() {
    const all = S.episodes, eps = all.filter(inRange);
    const box = $("#kpis"); box.innerHTML = "";
    const now = Date.now();
    const lastN = (a, b) => all.filter((e) => { const x = now - new Date(e.started_at); return x >= a * 864e5 && x < b * 864e5; });
    const spanAll = all.length ? (now - new Date(all[all.length - 1].started_at)) / 864e5 : 0;
    const c30 = lastN(0, 30).length, p30 = lastN(30, 60).length;
    const spanDays = eps.length ? Math.max(1, (now - new Date(eps[eps.length - 1].started_at)) / 864e5) : 0;
    const days = [...new Set(eps.map((e) => dayKey(new Date(e.started_at))))].sort();
    const gaps = days.slice(1).map((d, i) => (new Date(d) - new Date(days[i])) / 864e5).sort((a, b) => a - b);
    const med = gaps.length ? (gaps.length % 2 ? gaps[(gaps.length - 1) / 2] : (gaps[gaps.length / 2 - 1] + gaps[gaps.length / 2]) / 2) : null;
    const medDays30 = new Set(lastN(0, 30).filter((e) => e.meds && e.meds.length).map((e) => dayKey(new Date(e.started_at)))).size;
    const FEW = 5; // менше записів — не рахуємо середніх і відсотків
    const rel = eps.filter((e) => e.relief); const relYes = rel.filter((e) => e.relief === "yes").length;
    const ints = eps.filter((e) => e.intensity != null);
    box.append(
      kpi("Епізодів", fmtN(eps.length), spanDays >= 30 ? `≈ ${fmtN(eps.length / (spanDays / 30.4), 1)} на місяць` : "менше місяця записів"),
      kpi("За 30 днів", fmtN(c30), spanAll >= 60 ? `${c30 - p30 > 0 ? "+" : ""}${c30 - p30} до попередніх 30` : "порівняю через 60 днів записів", spanAll < 60 ? "" : c30 > p30 ? "up" : c30 < p30 ? "down" : ""),
      kpi("Пауза, медіана", gaps.length >= FEW - 1 ? fmtN(med) : "—", gaps.length >= FEW - 1 ? "днів між днями болю" : `замало: ${days.length} з ${FEW} днів болю`),
      kpi("Дні з таблеткою", fmtN(medDays30), "за 30 днів"),
      kpi("Таблетка допомогла", rel.length >= FEW ? fmtN((relYes / rel.length) * 100) + "%" : rel.length ? `${relYes} з ${rel.length}` : "—", rel.length >= FEW ? `з ${pl(rel.length, "відповіді", "відповідей", "відповідей")}` : rel.length ? "замало для відсотка" : "ще немає відповідей"),
      kpi("Сила, середня", ints.length >= FEW ? fmtN(ints.reduce((s, e) => s + e.intensity, 0) / ints.length, 1) : "—", ints.length < FEW ? `замало: ${ints.length} з ${FEW} оцінок` : ints.length ? `з 10 · ${pl(ints.length, "запис", "записи", "записів")}` : ""),
    );
    const fn = $("#few-note"); fn.hidden = !eps.length || eps.length >= 10;
    fn.textContent = `За цей період лише ${pl(eps.length, "запис", "записи", "записів")}. Для висновків про час, дні тижня й тригери треба хоча б 10. Поки це просто підрахунок.`;
    const w = $("#med-warn");
    w.hidden = medDays30 < 10;
    w.textContent = "10 і більше днів з таблеткою за місяць. Часті знеболювальні самі можуть викликати головний біль — варто обговорити це з лікарем.";

    // по місяцях
    const months = [];
    if (eps.length) {
      const first = new Date(eps[eps.length - 1].started_at);
      const start = S.range ? new Date(Math.max(+first, now - S.range * 864e5)) : first;
      let y = start.getFullYear(), m = start.getMonth();
      const end = new Date();
      while (y < end.getFullYear() || (y === end.getFullYear() && m <= end.getMonth())) {
        const key = `${y}-${pad(m + 1)}`;
        const es = eps.filter((e) => dayKey(new Date(e.started_at)).startsWith(key));
        months.push({ key, a: es.length, b: new Set(es.filter((e) => e.meds && e.meds.length).map((e) => dayKey(new Date(e.started_at)))).size });
        if (++m > 11) { m = 0; y++; }
      }
    }
    Charts.months($("#chart-months"), months);

    // календар
    // Від першого запису до сьогодні: день без запису болю = день без болю.
    const lv = new Map();
    if (all.length) for (let d = dayKey(new Date(all[all.length - 1].started_at)), t = today(); d <= t; d = shift(d, 1)) lv.set(d, "ok");
    all.forEach((e) => {
      const k = dayKey(new Date(e.started_at)); const i = e.intensity;
      const c = i == null || i <= 3 ? "l1" : i <= 6 ? "l2" : "l3";
      const prev = lv.get(k); const rank = { ok: 0, l1: 1, l2: 2, l3: 3 };
      if (!prev || rank[c] > rank[prev]) lv.set(k, c);
    });
    // «Усе» — від першого запису, але не більше 3 років.
    const firstAll = all.length ? new Date(all[all.length - 1].started_at) : new Date();
    const weeks = S.range === 90 ? 13 : S.range ? 53 : Math.min(156, Math.max(53, Math.ceil((now - firstAll) / (7 * 864e5)) + 1));
    Charts.heat($("#heat"), lv, weeks, dayKey, $("#heat-months"));

    // розбивки
    const cnt = (fn) => { const m = {}; eps.forEach((e) => fn(e).forEach((k) => (m[k] = (m[k] || 0) + 1))); return m; };
    const on = cnt((e) => [e.onset || "none"]);
    Charts.hbars($("#b-onset"), [...Object.entries(T.onset).map(([k, v]) => ({ label: v, n: on[k] || 0 })), { label: "Не вказано", n: on.none || 0, muted: true }].filter((r) => r.n || !r.muted));
    const tr = cnt((e) => (e.triggers && e.triggers.length ? e.triggers : ["none"]));
    Charts.hbars($("#b-trig"), [...Object.entries(T.triggers).map(([k, v]) => ({ label: v, n: tr[k] || 0 })).filter((r) => r.n).sort((a, b) => b.n - a.n), { label: "Не згадано", n: tr.none || 0, muted: true }]);
    const wd = cnt((e) => [String((new Date(e.started_at).getDay() + 6) % 7)]);
    Charts.hbars($("#b-week"), WD.map((v, i) => ({ label: v, n: wd[i] || 0 })));
    const md = {}; eps.forEach((e) => (e.meds || []).forEach((m) => (md[m.name] = (md[m.name] || 0) + 1)));
    const noMed = eps.filter((e) => !e.meds || !e.meds.length).length;
    Charts.hbars($("#b-meds"), [...Object.entries(md).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ label: k, n })), { label: "Без таблетки", n: noMed, muted: true }]);
    renderFactors(); renderPressure();
  }
  // Тиск за 30 днів і дні болю. Підсумок словами — лише коли обох видів днів вистачає.
  function renderPressure() {
    const box = $("#chart-pressure"), sum = $("#pr-sum"), t = today(), rows = [];
    const first = S.episodes.length ? dayKey(new Date(S.episodes[S.episodes.length - 1].started_at)) : null;
    for (let i = 29; i >= 0; i--) {
      const day = shift(t, -i), e = S.env[day] || {}, eps = S.episodes.filter((x) => dayKey(new Date(x.started_at)) === day), ints = eps.map((x) => x.intensity).filter((x) => x != null);
      rows.push({ day, title: dmy(new Date(day + "T12:00:00")), p: e.pressure_mean ?? null, d: e.pressure_delta ?? null, pain: eps.length > 0, int: ints.length ? Math.max(...ints) : null, known: !!first && day >= first });
    }
    const has = rows.filter((r) => r.p != null).length >= 2;
    $("#pr-legend").hidden = !has; sum.hidden = !has;
    if (!has) { box.innerHTML = `<p class="empty">${S.envErrors.length ? "Дані про тиск зараз недоступні." : "Завантажую тиск…"}</p>`; return; }
    Charts.pressure(box, rows, (day) => { const e = S.episodes.find((x) => dayKey(new Date(x.started_at)) === day); if (e) openSheet(e); });
    const k = rows.filter((r) => r.known && r.d != null), jump = k.filter((r) => Math.abs(r.d) >= 4), calm = k.filter((r) => Math.abs(r.d) < 4), pain = (a) => a.filter((r) => r.pain).length;
    const facts = `Дні зі стрибком від 4 гПа: боліло ${pain(jump)} з ${jump.length}. Інші дні: ${pain(calm)} з ${calm.length}.`;
    const nPain = pain(k);
    if (!nPain) sum.textContent = "За ці 30 днів немає днів болю, тож порівнювати нічого.";
    else if (jump.length < 5 || calm.length < 5 || nPain < 5) sum.textContent = facts + " Замало днів, щоб робити висновок.";
    else {
      const a = pain(jump) / jump.length, b = pain(calm) / calm.length;
      sum.textContent = facts + (a >= b * 1.5 && a - b >= 0.15 ? " Цього місяця біль частіше збігався зі стрибками тиску. Це збіг, а не доказ причини." : b >= a * 1.5 && b - a >= 0.15 ? " Цього місяця біль частіше був у дні без стрибків." : " Помітної різниці немає.");
    }
  }
  function renderFactors() {
    const box = $("#factors"), note = $("#factors-note"); box.innerHTML = "";
    const m = S.model;
    if (!m || !Object.keys(S.env).length) { note.textContent = S.envErrors.length ? "Погода зараз недоступна." : "Завантажую погоду за дні з записами…"; return; }
    if (!m.n) { note.textContent = "Додай записи — і тут з'явиться порівняння з погодою."; return; }
    if (!m.analyzed) note.textContent = `Замало даних, щоб сказати, що впливає саме на тебе. ${needText(m)}`;
    else note.textContent = `Звичайний день: болить у ${fmtN(m.p0 * 100)}% днів. Порівнюю ${m.n} днів з погодою, з них з болем — ${m.e}. «×1,5» — болить у півтора раза частіше.`;
    // Спершу те, про що вже можна говорити. Решта — без числа: скільки днів є і скільки треба.
    const ready = (f) => m.analyzed && f.strength !== "little";
    m.factors.slice().sort((a, b) => ready(b) - ready(a) || (ready(a) ? b.rr - a.rr : b.nf - a.nf)).forEach((f) => {
      const d = document.createElement("div"); d.className = "factor";
      const ok = ready(f), x = !ok ? "wait" : f.rr >= 1.15 ? "up" : f.rr <= 0.87 ? "down" : "flat";
      d.innerHTML = `<b></b><span class="x ${x}"></span><span class="d"></span>`;
      d.children[0].textContent = f.label;
      d.children[1].textContent = !ok ? "замало даних" : "×" + fmtN(f.rr, 1) + (x === "down" ? " · рідше" : "");
      d.children[2].textContent = (f.nf ? `Болить у ${f.ef} з ${f.nf} таких днів. ` : "Таких днів ще не було. ") +
        (f.nf < Env.NEED.factorDays ? `Треба хоча б ${Env.NEED.factorDays}. ` : ok && f.strength === "some" ? "Оцінка приблизна: днів поки небагато. " : "") + `Умова: ${f.hint}.`;
      box.appendChild(d);
    });
  }

  /* ---------- налаштування ---------- */
  function renderSettings() {
    applyTheme(S.prefs.theme);
    $$("#loc-seg .seg").forEach((b) => b.classList.toggle("active", b.dataset.loc === S.prefs.location_mode));
    $("#loc-manual").hidden = S.prefs.location_mode !== "manual";
    $("#acc-who").textContent = Store.mode === "supabase" ? `Ти увійшов як ${Store.user.email}. Записи синхронізуються між пристроями.` : "Гостьовий режим: записи лише в цьому браузері. Створи акаунт, щоб не втратити їх — вони перенесуться.";
    $("#acc-btn").textContent = Store.mode === "supabase" ? "Вийти" : "Увійти або створити акаунт";
    $("#acc-pass").hidden = Store.mode !== "supabase";
    $("#delacc-btn").hidden = Store.mode !== "supabase";
    renderPush();
    $("#ver").textContent = `Версія ${NIMB_VERSION}.`;
  }
  function renderLocNow() {
    const p = S.place; if (!p) return;
    $("#loc-now").textContent = S.prefs.location_mode === "manual" && !S.prefs.place ? `Обери місто зі списку. Поки беру: ${p.name || "геолокацію"}.` : p.how === "manual" ? `Зараз: ${p.name}` : p.how === "auto" ? `Зараз: за геолокацією (${fmtN(p.lat, 2)}, ${fmtN(p.lon, 2)})` : `Геолокація недоступна — беру ${p.name}. Дозволь доступ до місця або задай місто вручну.`;
  }
  $$("#theme-seg .seg").forEach((b) => b.addEventListener("click", async () => { S.prefs = await Store.setPrefs({ theme: b.dataset.themeV }); applyTheme(S.prefs.theme); }));
  $$("#loc-seg .seg").forEach((b) => b.addEventListener("click", async () => {
    S.prefs = await Store.setPrefs({ location_mode: b.dataset.loc });
    renderSettings();
    if (b.dataset.loc === "auto" || S.prefs.place) loadEnv(); else { renderLocNow(); $("#city-q").focus(); }
  }));
  let cityT = null;
  $("#city-q").addEventListener("input", (ev) => {
    clearTimeout(cityT);
    const q = ev.target.value.trim(); const box = $("#city-results");
    if (q.length < 2) { box.innerHTML = ""; return; }
    box.innerHTML = '<p class="small muted">Шукаю…</p>';
    cityT = setTimeout(async () => {
      try {
        const res = await Env.searchCity(q); box.innerHTML = "";
        if (!res.length) box.innerHTML = '<p class="small muted">Не знайшов</p>';
        res.forEach((c) => {
          const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.textContent = `${c.name}${c.region ? ", " + c.region : ""}`;
          b.onclick = async () => { S.prefs = await Store.setPrefs({ location_mode: "manual", place: { name: c.name, lat: c.lat, lon: c.lon } }); box.innerHTML = ""; ev.target.value = ""; renderSettings(); toast(`Місце: ${c.name}`); loadEnv(); };
          box.appendChild(b);
        });
      } catch (e) { box.innerHTML = '<p class="small muted">Пошук недоступний</p>'; }
    }, 350);
  });
  $("#acc-btn").addEventListener("click", async () => {
    if (Store.mode === "supabase") {
      const p = Store.pending;
      const text = p ? `${pl(p, "зміна ще не відправлена", "зміни ще не відправлені", "змін ще не відправлено")} — після виходу вони зникнуть.` : "Записи залишаться в акаунті. З цього браузера їх буде прибрано.";
      if (!(await ask("Вийти з акаунта?", text, "Вийти", "Залишитися"))) return;
    }
    await Store.signOut();
    S.episodes = []; S.okDays = [];
    go("auth");
  });

  $("#acc-pass").addEventListener("click", () => { changingPass = true; $("#reset-cancel").hidden = false; $("#reset-msg").hidden = true; go("reset"); $("#reset-pass").focus(); });
  $("#wipe-btn").addEventListener("click", async () => {
    const n = S.episodes.length + S.okDays.length;
    if (!n) return toast("Записів немає");
    if (!(await ask("Видалити всі записи?", `Буде видалено ${pl(S.episodes.length, "запис", "записи", "записів")}${S.okDays.length ? ` і ${pl(S.okDays.length, "відмітку", "відмітки", "відміток")} «без болю»` : ""}. Скасувати не можна. Перед цим збережи «Експорт JSON».`, "Видалити все", "Скасувати"))) return;
    try { await Store.wipe(); await reload(); toast("Усі записи видалено"); } catch (e) { fail(e); }
  });
  $("#delacc-btn").addEventListener("click", async () => {
    if (!(await ask("Видалити акаунт?", `Акаунт ${Store.user.email} і всі його записи буде видалено назавжди. Скасувати не можна.`, "Видалити акаунт", "Скасувати"))) return;
    try { await Store.deleteAccount(); S.episodes = []; S.okDays = []; go("auth"); authMsg("Акаунт видалено.", true); }
    catch (e) {
      // Функції delete_my_account ще немає в базі (міграцію 002 не застосовано) — нічого не видалено.
      if (/delete_my_account|PGRST202|could not find the function/i.test(String((e && (e.message || e.code)) || e))) toast("Видалення акаунта поки недоступне. Нічого не видалено.");
      else fail(e);
    }
  });

  /* ---------- імпорт ---------- */
  $("#import-btn").addEventListener("click", () => $("#import-file").click());
  // Помилка файлу: окремий лист, який не зникає сам.
  async function fileError(text, input) {
    if (await ask("Не вдалося прочитати файл", text, "Вибрати інший файл", "Закрити")) $(input).click();
  }
  let pending = [];
  $("#import-file").addEventListener("change", async (ev) => {
    const f = ev.target.files[0]; ev.target.value = "";
    if (!f) return;
    try {
      const rows = Tags.importNotion(await f.text());
      const skipped = rows.skipped || [];
      if (!rows.length) return fileError(`Не вдалося прочитати дату в жодному рядку (наприклад: «${skipped[0] || "—"}»). Підходять формати: ${Tags.DATE_FORMATS}.`, "#import-file");
      // Дубль — той самий день і той самий текст опису (два болі за день — нормально).
      const firstLine = (t) => String(t || "").split("\n")[0].trim().toLowerCase();
      const have = new Set(S.episodes.map((e) => dayKey(new Date(e.started_at)) + "|" + firstLine(e.note)));
      pending = rows.map((r) => ({ ...r, dup: have.has(dayKey(new Date(r.started_at)) + "|" + firstLine(r.note)) }));
      const fresh = pending.filter((r) => !r.dup).length;
      const dups = pending.length - fresh;
      $("#imp-sum").textContent = `Знайшов ${pl(pending.length, "запис", "записи", "записів")}. Нових: ${fresh}.`
        + (dups ? ` ${pl(dups, "запис уже є", "записи вже є", "записів уже є")} — їх пропущу.` : "")
        + (skipped.length ? ` Не вдалося прочитати дату в ${pl(skipped.length, "рядку", "рядках", "рядках")} (наприклад: «${skipped[0]}») — їх пропущу. Формати: ${Tags.DATE_FORMATS}.` : "");
      const tb = $("#imp-rows"); tb.innerHTML = "";
      pending.slice().reverse().forEach((r) => {
        const tr = document.createElement("tr"); if (r.dup) tr.className = "dup";
        const d = new Date(r.started_at);
        const tags = [...r.sides.map((x) => T.sides[x]), ...r.triggers.map((x) => T.triggers[x]), ...(r.nausea ? ["нудота"] : [])];
        [`${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`, T.onset[r.onset] || "—", r.intensity ?? "—", r.meds.map((m) => m.name).join(", ") || "—", tags.join(", ") || "—", (r.note || "").split("\n")[0]]
          .forEach((v, i) => { const td = document.createElement("td"); td.textContent = v; if (i === 5) td.className = "t"; tr.appendChild(td); });
        tb.appendChild(tr);
      });
      $("#imp-go").disabled = !fresh;
      $("#imp-go").textContent = fresh ? `Імпортувати ${fresh}` : "Немає нових записів";
      $("#imp-sheet").showModal();
    } catch (e) { fileError(e.message || "Файл не схожий на експорт з Notion.", "#import-file"); }
  });

  /* ---------- відновлення з JSON ---------- */
  $("#restore-btn").addEventListener("click", () => $("#restore-file").click());
  $("#restore-file").addEventListener("change", async (ev) => {
    const f = ev.target.files[0]; ev.target.value = "";
    if (!f) return;
    let j;
    try { j = JSON.parse(await f.text()); } catch { return fileError("Це не JSON-файл. Вибери файл nimb-….json з «Експорт JSON».", "#restore-file"); }
    if (!j || !Array.isArray(j.episodes)) return fileError("У файлі немає записів NIMB. Вибери файл nimb-….json з «Експорт JSON».", "#restore-file");
    const key = (e) => e.started_at + "|" + (e.note || "");
    const have = new Set(S.episodes.map(key));
    const eps = j.episodes.filter((e) => e && e.started_at && !have.has(key(e)));
    const oks = (j.ok_days || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !S.okDays.includes(d));
    if (!eps.length && !oks.length) return toast("Усі записи з файлу вже є");
    if (!(await ask("Відновити записи?", `Додам ${pl(eps.length, "запис", "записи", "записів")} і ${pl(oks.length, "день", "дні", "днів")} без болю. Те, що вже є, не зміниться.`, "Відновити", "Скасувати"))) return;
    try {
      if (eps.length) await Store.addMany(eps);
      for (const d of oks) await Store.markOk(d);
      await reload(); loadEnv(); toast("Відновлено");
    } catch (e) { fail(e); }
  });
  $("#imp-go").addEventListener("click", async () => {
    const btn = $("#imp-go"); busy(btn, true);
    try {
      const n = await Store.addMany(pending.filter((r) => !r.dup).map(({ dup, ...r }) => r));
      $("#imp-sheet").close(); await reload(); toast(`Імпортовано: ${pl(n, "запис", "записи", "записів")}`); loadEnv();
    } catch (e) { fail(e); } finally { busy(btn, false); }
  });

  /* ---------- сповіщення ---------- */
  const LS_PUSH = "nimb_push";
  const pushPrefs = () => { try { return { risk: false, hour: 20, relief: false, ...JSON.parse(localStorage.getItem(LS_PUSH) || "{}") }; } catch { return { risk: false, hour: 20, relief: false }; } };
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const pushOk = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  function pushMsg(text, cls) { const m = $("#push-msg"); m.textContent = text || ""; m.className = "note " + (cls || ""); m.hidden = !text; }
  function renderPush() {
    const p = pushPrefs();
    const why = Store.mode !== "supabase" ? "Сповіщення надсилає сервер, тому потрібен акаунт. Питання про таблетку й без нього зʼявиться на головній."
      : isIOS && !pushOk ? "На iPhone спершу додай NIMB на головний екран: «Поділитися» → «На головний екран». Потім відкрий його звідти."
      : !pushOk ? "Цей браузер не підтримує сповіщень."
      : Notification.permission === "denied" ? "Сповіщення заборонено в налаштуваннях браузера. Дозволь їх для цього сайту й онови сторінку." : "";
    const on = !why && Notification.permission === "granted";
    $("#push-risk").checked = on && p.risk; $("#push-relief").checked = on && p.relief;
    $("#push-risk").disabled = $("#push-relief").disabled = !!why;
    $("#push-hour").hidden = !(on && p.risk); $("#push-test").hidden = !(on && (p.risk || p.relief));
    $$("#push-hour .seg").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.h === p.hour));
    pushMsg(why);
  }
  const b64u = (s) => Uint8Array.from(atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  // Надіслати серверу підписку, місце й коефіцієнти прогнозу (без записів).
  async function pushSend(p) {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(await Store.pushKey()) });
    const k = sub.toJSON().keys, m = S.model, row = {
      endpoint: sub.endpoint, p256dh: k.p256dh, auth: k.auth, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Kyiv",
      risk_on: p.risk, risk_hour: p.hour, relief_on: p.relief,
    };
    if (S.place) Object.assign(row, { lat: S.place.lat, lon: S.place.lon });
    if (m) row.model = { enough: m.analyzed, rr: Object.fromEntries(m.factors.map((f) => [f.id, Math.round(f.rr * 1000) / 1000])) };
    await Store.pushSave(row);
  }
  async function pushSet(patch) {
    const p = { ...pushPrefs(), ...patch }, boxes = [$("#push-risk"), $("#push-relief")];
    pushMsg(""); boxes.forEach((b) => (b.disabled = true));
    let err = "";
    try {
      if (p.risk || p.relief) {
        if ((await Notification.requestPermission()) === "granted") { await pushSend(p); localStorage.setItem(LS_PUSH, JSON.stringify(p)); }
      } else { await Store.pushOff(); localStorage.setItem(LS_PUSH, JSON.stringify(p)); }
    } catch (e) { console.error(e); err = /[а-яіїєґ]/i.test(e.message || "") ? e.message : navigator.onLine ? "Не вдалося змінити сповіщення. Спробуй ще раз." : "Немає інтернету. Спробуй пізніше."; }
    renderPush(); if (err) pushMsg(err, "error");
  }
  // Тихо оновити місце й модель на сервері, коли застосунок відкрили.
  function pushSync() {
    const p = pushPrefs();
    if (Store.mode === "supabase" && pushOk && Notification.permission === "granted" && (p.risk || p.relief) && navigator.onLine) pushSend(p).catch((e) => console.warn("push", e));
  }
  $("#push-risk").addEventListener("change", (ev) => pushSet({ risk: ev.target.checked }));
  $("#push-relief").addEventListener("change", (ev) => pushSet({ relief: ev.target.checked }));
  $$("#push-hour .seg").forEach((b) => b.addEventListener("click", () => pushSet({ hour: +b.dataset.h })));
  $("#push-test").addEventListener("click", async () => {
    const b = $("#push-test"); b.disabled = true;
    try { const n = await Store.pushTest(); pushMsg(n ? "Надіслано. Якщо не зʼявилось, перевір дозвіл на сповіщення в системі." : "Не вдалося доставити. Вимкни й увімкни сповіщення ще раз.", n ? "ok" : "error"); }
    catch (e) { pushMsg(e.message, "error"); } finally { b.disabled = false; }
  });

  /* ---------- PDF для лікаря ---------- */
  let repM = 3;
  const repStart = () => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(1); d.setMonth(d.getMonth() - repM + 1); return dayKey(d); };
  function repEps() { const from = repStart(); return S.episodes.filter((e) => dayKey(new Date(e.started_at)) >= from); }
  function repPaint() {
    $$("#rep-range .seg").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.m === repM));
    const n = new Set(repEps().map((e) => dayKey(new Date(e.started_at)))).size, f = $("#rep-few");
    f.hidden = n >= 5; f.textContent = n ? `За цей період лише ${pl(n, "день", "дні", "днів")} болю. У файлі буде позначка, що даних замало.` : "За цей період немає записів болю.";
    $("#rep-save").disabled = $("#rep-share").disabled = !n;
    sheetErr("#rep-err", "");
  }
  function openReport() {
    if (!S.episodes.length) return toast("Ще немає записів");
    $("#rep-share").hidden = !(navigator.canShare && navigator.canShare({ files: [new File(["x"], "x.pdf", { type: "application/pdf" })] }));
    repPaint(); $("#rep-sheet").showModal();
  }
  $("#rep-open").addEventListener("click", openReport); $("#rep-open2").addEventListener("click", openReport);
  $$("#rep-range .seg").forEach((b) => b.addEventListener("click", () => { repM = +b.dataset.m; repPaint(); }));
  function reportData() {
    const eps = repEps(), t = today(), firstAll = dayKey(new Date(S.episodes[S.episodes.length - 1].started_at));
    const from = repStart() > firstAll ? repStart() : firstAll; // до першого запису даних немає — не рахуємо це днями без болю
    const kd = (e) => dayKey(new Date(e.started_at)), uniq = (a) => new Set(a).size;
    const dm = (k) => { const d = new Date(k + "T12:00:00"); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };
    const total = Math.round((new Date(t + "T12:00:00") - new Date(from + "T12:00:00")) / 864e5) + 1;
    const painDays = uniq(eps.map(kd)), withMed = eps.filter((e) => e.meds && e.meds.length), medDays = uniq(withMed.map(kd));
    const ints = eps.filter((e) => e.intensity != null), strong = uniq(eps.filter((e) => e.intensity >= 7).map(kd));
    const avg = (a) => (a.length ? fmtN(a.reduce((s, e) => s + e.intensity, 0) / a.length, 1) : "—");
    const per30 = (n) => (total >= 30 ? `≈ ${fmtN((n / total) * 30, 1)} на 30 днів` : `за ${pl(total, "день", "дні", "днів")}`);
    const rel = withMed.filter((e) => e.relief), relC = (v) => rel.filter((e) => e.relief === v).length;
    const months = [], rows = [];
    for (let i = 0; i < repM; i++) {
      const s = new Date(repStart() + "T12:00:00"); s.setMonth(s.getMonth() + i);
      const key = dayKey(s).slice(0, 7), es = eps.filter((e) => kd(e).startsWith(key));
      const cells = new Map(), rank = { ok: 0, l0: 1, l1: 2, l2: 3, l3: 4 }, days = new Date(s.getFullYear(), s.getMonth() + 1, 0).getDate();
      for (let k = 1; k <= days; k++) { const d = `${key}-${pad(k)}`; if (d >= from && d <= t) cells.set(k, { l: "ok", med: false }); }
      es.forEach((e) => { const c = cells.get(+kd(e).slice(8)); if (!c) return; const l = e.intensity == null ? "l0" : e.intensity <= 3 ? "l1" : e.intensity <= 6 ? "l2" : "l3"; if (rank[l] > rank[c.l]) c.l = l; if (e.meds && e.meds.length) c.med = true; });
      if (!cells.size) continue;
      const label = `${MON_FULL[s.getMonth()]} ${s.getFullYear()}`;
      months.push({ label, first: (s.getDay() + 6) % 7, days, cells });
      rows.push([label + (cells.size < days ? ` (${pl(cells.size, "день", "дні", "днів")})` : ""), uniq(es.map(kd)), uniq(es.filter((e) => e.intensity >= 7).map(kd)), uniq(es.filter((e) => e.meds && e.meds.length).map(kd)), avg(es.filter((e) => e.intensity != null))]);
    }
    const names = {}; withMed.forEach((e) => e.meds.forEach((m) => { (names[m.name] = names[m.name] || { eps: new Set(), n: 0 }).eps.add(e); names[m.name].n++; }));
    const medRows = Object.entries(names).sort((a, b) => b[1].n - a[1].n).slice(0, 5).map(([k, v]) => { const a = [...v.eps], c = (r) => a.filter((e) => (e.relief || "") === r).length; return [T.meds[k] || k, uniq(a.map(kd)), v.n, c("yes"), c("partial"), c("no"), c("")]; });
    const top = (fn, L) => { const m = {}; eps.forEach((e) => [].concat(fn(e) || []).forEach((k) => (m[k] = (m[k] || 0) + 1))); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${(L[k] || k).toLowerCase()} — ${n}`).join(", ") || "не вказано"; };
    const m = S.model, weather = m && m.analyzed ? m.factors.filter((f) => f.strength === "enough" && f.raw >= 1.3).sort((a, b) => b.raw - a.raw).slice(0, 2).map((f) => `${f.label.toLowerCase()}: боліло ${f.ef} з ${f.nf} таких днів`).join("; ") : "";
    return {
      title: "Щоденник головного болю", name: $("#rep-name").value.trim(), period: `${dm(from)} – ${dm(t)}`, made: `Складено ${dm(t)}`,
      few: painDays < 5 || total < 30 ? `Даних замало для висновків: ${pl(total, "день", "дні", "днів")} щоденника, ${pl(painDays, "день", "дні", "днів")} болю.` : "",
      kpis: [
        [`${painDays} з ${total}`, "днів з болем", per30(painDays)],
        [String(medDays), "днів з таблеткою", per30(medDays)],
        [ints.length ? avg(ints) : "—", "середня сила з 10", `оцінено ${ints.length} з ${eps.length}`],
        [String(strong), "днів сильного болю", "сила 7–10"],
        [rel.length ? `${relC("yes")} з ${rel.length}` : "—", "таблетка допомогла", relC("partial") ? `ще ${relC("partial")} — частково` : rel.length ? "за відповідями" : "немає відповідей"],
      ],
      months, rows, meds: medRows,
      facts: [["Тип болю зі слів пацієнта", top((e) => e.type, T.type)], ...(eps.some((e) => e.aura && e.aura.length) ? [["Симптоми аури", top((e) => e.aura, T.aura)]] : []), ["Де болить", top((e) => e.sides, T.sides)], ["Час початку", top((e) => e.onset, T.onset)], ["Тривалість", top((e) => durKey(e), T.duration)], ["Нудота", `${eps.filter((e) => e.nausea).length} з ${pl(eps.length, "запису", "записів", "записів")}`], ["Тригери зі слів пацієнта", top((e) => e.triggers, T.triggers)], ...(weather ? [["Погода, увесь щоденник", weather]] : [])],
      foot: `Складено автоматично із записів пацієнта в застосунку NIMB. День без запису вважається днем без болю. Числа біля ознак — кількість записів (усього ${eps.length}). Це не медичний висновок.`,
    };
  }
  async function makeReport(btn, share) {
    sheetErr("#rep-err", ""); busy(btn, true);
    try {
      const blob = await Report.build(reportData()), name = `nimb-${stamp()}.pdf`;
      if (share) await navigator.share({ files: [new File([blob], name, { type: "application/pdf" })] });
      else { download(name, blob, "application/pdf"); $("#rep-sheet").close(); toast("PDF збережено"); }
    } catch (e) { if (e.name !== "AbortError") { console.error(e); sheetErr("#rep-err", /[а-яіїєґ]/i.test(e.message || "") ? e.message : "Не вдалося створити PDF. Спробуй «Завантажити PDF»."); } }
    finally { busy(btn, false); }
  }
  $("#rep-save").addEventListener("click", () => makeReport($("#rep-save"), false));
  $("#rep-share").addEventListener("click", () => makeReport($("#rep-share"), true));

  /* ---------- експорт ---------- */
  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  const stamp = () => today();
  $("#exp-csv").addEventListener("click", () => {
    if (!S.episodes.length && !S.okDays.length) return toast("Ще немає записів");
    const rows = [["type", "date", "start", "end", "duration_min", "duration", "onset", "intensity", "sides", "meds", "relief", "triggers", "nausea", "pain_type", "aura", "note", "source"]];
    const all = [...S.episodes.map((e) => ({ at: e.started_at, e })), ...S.okDays.map((d) => ({ at: d + "T12:00:00", ok: d }))].sort((a, b) => (a.at < b.at ? -1 : 1));
    all.forEach(({ e, ok }) => {
      if (ok) { rows.push(["без болю", ok, "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""]); return; }
      const s = new Date(e.started_at);
      rows.push(["біль", dayKey(s), hm(e.started_at), e.ended_at ? `${dayKey(new Date(e.ended_at))} ${hm(e.ended_at)}` : "", e.ended_at ? Math.round((new Date(e.ended_at) - s) / 6e4) : "", T.duration[durKey(e)] || "",
        T.onset[e.onset] || "", e.intensity ?? "", (e.sides || []).map((x) => T.sides[x] || x).join("; "),
        (e.meds || []).map((m) => `${m.name}${m.at ? " " + hm(m.at) : ""}`).join("; "), T.relief[e.relief] || "",
        (e.triggers || []).map((x) => T.triggers[x] || x).join("; "), e.nausea ? "так" : "", T.type[e.type] || "", (e.aura || []).map((x) => T.aura[x] || x).join("; "), e.note || "", e.source || ""]);
    });
    download(`nimb-${stamp()}.csv`, Tags.toCSV(rows), "text/csv;charset=utf-8");
  });
  $("#exp-json").addEventListener("click", () => {
    if (!S.episodes.length && !S.okDays.length) return toast("Ще немає записів");
    download(`nimb-${stamp()}.json`, JSON.stringify({ app: "NIMB", version: NIMB_VERSION, exported_at: new Date().toISOString(), episodes: S.episodes.slice().reverse(), ok_days: S.okDays.slice().sort() }, null, 2), "application/json");
  });

  // Тап по дню в календарі.
  $("#heat").addEventListener("click", async (ev) => {
    const day = ev.target.dataset && ev.target.dataset.day; if (!day) return;
    const e = S.episodes.find((x) => dayKey(new Date(x.started_at)) === day);
    const d = new Date(day + "T12:00:00");
    if (e) return openSheet(e);
    if (day > today()) return;
    if (await ask(`${dmy(d)}`, "Цього дня голова не боліла. Записати біль?", "Записати біль", "Скасувати")) openSheet({ started_at: new Date(day + "T12:00:00").toISOString() }, { title: "Минулий епізод" });
  });

  /* ---------- зʼєднання ---------- */
  function renderNet() {
    const bar = $("#net-bar"), p = Store.pending;
    if (Store.mode !== "supabase" || (navigator.onLine && !Store.stale && !p)) { bar.hidden = true; return; }
    bar.textContent = !navigator.onLine
      ? "Немає зʼєднання. Нові записи збережуться тут і відправляться, коли зʼявиться інтернет." + (p ? ` Чекають: ${p}.` : "")
      : p ? `Відправляю зміни: ${p}…` : "Сервер недоступний. Показую збережені записи.";
    bar.hidden = false;
  }
  window.addEventListener("offline", renderNet);
  window.addEventListener("online", async () => { renderNet(); if (Store.mode === "supabase") { await Store.flush().catch(() => {}); await reload(); loadEnv(); } });

  /* ---------- старт ---------- */
  applyTheme(S.prefs.theme);
  window.addEventListener("resize", () => { if ($("#screen-stats").classList.contains("active")) renderStats(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || Store.mode === "none") return;
    renderHome();
    if (Store.pending && navigator.onLine) Store.flush().then(reload, () => {});
  });
  if (Store.recovery) {
    // Відкрито посилання «новий пароль» з листа.
    go("reset");
    Store.recoverySession().then((ok) => { if (!ok) { go("auth"); authMsg("Посилання застаріло або вже використане. Попроси новий лист: «Забув пароль?»."); } });
  } else Store.init().then((mode) => (mode === "none" ? go("auth") : enter()));
})();
