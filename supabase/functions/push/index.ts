// push — сповіщення NIMB.
// GET  /push            → публічний ключ VAPID для підписки браузера.
// POST {job:"test"}     → пробне сповіщення на свої пристрої (потрібен вхід).
// POST {job:"tick"}     → розсилка; її кожні 10 хв будить pg_cron (заголовок x-cron-secret).
// Тихі години 22:00–07:00 за місцевим часом людини: нічого не надсилаємо, крім пробного на вимогу.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const HOUR = 36e5;
// Лише справжні сервіси сповіщень: адресу підписки присилає клієнт.
const HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
const okHost = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && HOSTS.some((h) => h.test(x.hostname)); } catch { return false; } };

type Day = Record<string, number | null>;
// Ті самі пороги, що FACTORS в env.js. Змінюєш там — зміни й тут.
const FACTORS: [string, string, number, (d: Day) => boolean][] = [
  ["pdrop", "тиск падає", 1.5, (d) => d.pressure_delta != null && d.pressure_delta <= -4],
  ["prise", "тиск росте", 1.2, (d) => d.pressure_delta != null && d.pressure_delta >= 4],
  ["tjump", "різка зміна температури", 1.3, (d) => d.temp_delta != null && Math.abs(d.temp_delta) >= 6],
  ["heat", "спека", 1.3, (d) => d.temp_max != null && d.temp_max >= 29],
  ["rain", "дощ", 1.15, (d) => d.precip_sum != null && d.precip_sum >= 2],
  ["wind", "сильний вітер", 1.15, (d) => d.wind_max != null && d.wind_max >= 30],
  ["humid", "висока вологість", 1.1, (d) => d.humidity_mean != null && d.humidity_mean >= 85],
  ["kp", "магнітна буря", 1.2, (d) => d.kp_max != null && d.kp_max >= 5],
  ["pm", "брудне повітря", 1.2, (d) => d.pm25_mean != null && d.pm25_mean >= 25],
];

async function config() {
  const { data, error } = await db.from("push_config").select("*").single();
  if (error) throw error;
  if (!data.vapid_public) {
    const k = webpush.generateVAPIDKeys();
    await db.from("push_config").update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq("id", true).is("vapid_public", null);
    return (await db.from("push_config").select("*").single()).data!;
  }
  return data;
}

function localNow(tz: string) {
  const get = (z: string) => new Intl.DateTimeFormat("en-CA", { timeZone: z, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  let p; try { p = get(tz); } catch { p = get("Europe/Kyiv"); }
  const v = (t: string) => p.find((x) => x.type === t)!.value;
  return { day: `${v("year")}-${v("month")}-${v("day")}`, hour: +v("hour") };
}
const nextDay = (d: string) => new Date(Date.parse(d + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);

// deno-lint-ignore no-explicit-any
async function send(sub: any, payload: unknown, ttl: number) {
  if (!okHost(sub.endpoint)) return false;
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: ttl, urgency: "normal", timeout: 10000 });
    return true;
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", sub.id); // браузер відписався
    else console.error("push", code, String(e).slice(0, 200));
    return false;
  }
}
// Спершу займаємо ключ, потім надсилаємо: два паралельні запуски не надішлють двічі.
// deno-lint-ignore no-explicit-any
async function once(sub: any, key: string, payload: unknown, ttl: number) {
  const { error } = await db.from("push_log").insert({ sub_id: sub.id, key });
  if (error) return 0;
  if (await send(sub, payload, ttl)) return 1;
  await db.from("push_log").delete().eq("sub_id", sub.id).eq("key", key);
  return 0;
}

async function tick() {
  const { data: subs, error } = await db.from("push_subscriptions").select("*").or("risk_on.eq.true,relief_on.eq.true").limit(5000);
  if (error) throw error;
  const env = new Map<string, Promise<Day | null>>();
  const getEnv = (lat: number, lon: number, day: string) => {
    const k = `${lat},${lon},${day}`;
    if (!env.has(k)) env.set(k, fetch(`${URL_}/functions/v1/env?lat=${lat}&lon=${lon}&start=${day}&end=${day}`, { signal: AbortSignal.timeout(20000) })
      .then((r) => (r.ok ? r.json() : null)).then((j) => j?.days?.[0] ?? null).catch(() => null));
    return env.get(k)!;
  };
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      const { day, hour } = localNow(s.tz);
      if (hour >= 22 || hour < 7) continue; // тихі години
      if (s.risk_on && hour === s.risk_hour && s.lat != null && s.lon != null) {
        const tomorrow = nextDay(day);
        const e = await getEnv(s.lat, s.lon, tomorrow);
        if (e) {
          const rr = s.model?.rr ?? {};
          const up = FACTORS.filter((f) => f[3](e)).map((f) => ({ label: f[1], rr: Number(rr[f[0]] ?? f[2]) })).filter((f) => f.rr > 1.05).sort((a, b) => b.rr - a.rr);
          const mult = Math.min(up.reduce((m, f) => m * f.rr, 1), 4);
          if (mult >= 2) {
            const why = up.slice(0, 3).map((f) => f.label).join(", ");
            sent += await once(s, "risk:" + tomorrow, {
              type: "risk", tag: "risk", title: "Завтра високий ризик головного болю",
              body: why[0].toUpperCase() + why.slice(1) + "." + (s.model?.enough ? "" : " Твоїх записів ще замало, тому оцінка загальна."),
              url: "./#risk=1",
            }, 2 * 3600);
          }
        }
      }
      if (s.relief_on) {
        const { data: eps } = await db.from("episodes").select("id,meds").eq("user_id", s.user_id).is("relief", null).neq("meds", "[]")
          .gte("started_at", new Date(Date.now() - 3 * 24 * HOUR).toISOString()).limit(20);
        for (const ep of eps ?? []) {
          // deno-lint-ignore no-explicit-any
          const last = Math.max(...(ep.meds as any[]).map((m) => (m.at ? Date.parse(m.at) : 0)));
          const age = Date.now() - last;
          // 2 години після останньої таблетки. Якщо це припало на ніч — після 07:00.
          if (!(age >= 2 * HOUR && age < 13 * HOUR)) continue;
          sent += await once(s, `relief:${ep.id}:${last}`, {
            type: "relief", tag: "relief-" + ep.id, id: ep.id, title: "Чи допомогла таблетка?",
            body: "Одна відповідь — і буде видно, що справді діє.", url: `./#relief=${ep.id}`,
          }, 6 * 3600);
        }
      }
    } catch (e) { console.error("sub", s.id, String(e).slice(0, 200)); }
  }
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const cfg = await config();
    if (req.method === "GET") return json({ key: cfg.vapid_public });
    webpush.setVapidDetails("https://nose6557.github.io/nimb/", cfg.vapid_public, cfg.vapid_private);
    const { job } = await req.json().catch(() => ({}));
    if (job === "tick") {
      if (req.headers.get("x-cron-secret") !== cfg.cron_secret) return json({ error: "forbidden" }, 403);
      return json({ sent: await tick() });
    }
    if (job === "test") {
      const { data } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer /i, ""));
      if (!data?.user) return json({ error: "unauthorized" }, 401);
      const { data: subs } = await db.from("push_subscriptions").select("*").eq("user_id", data.user.id).limit(10);
      let sent = 0;
      for (const s of subs ?? []) if (await send(s, { type: "test", tag: "test", title: "NIMB", body: "Сповіщення працюють.", url: "./" }, 300)) sent++;
      return json({ sent });
    }
    return json({ error: "job" }, 400);
  } catch (e) { console.error(e); return json({ error: "server" }, 500); }
});
