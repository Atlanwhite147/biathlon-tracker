// biathlon-proxy : proxy CORS + cache edge devant les API publiques IBU (lecture seule)
const SPORTAPI = "https://bw.biathlonresults.com/modules/sportapi/api";
const LIVE = "https://live.biathlonresults.com/liveworkera/api/SessionRest/GetStatus";
const TTL = { Events: 120, Competitions: 120, Results: 10, StartList: 10, CupResults: 300, Athletes: 300, Statistic: 300 };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400"
};

function reply(body, status, ttl, state) {
  return new Response(body, {
    status: status,
    headers: Object.assign({}, CORS, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=" + Math.max(2, Math.floor(ttl / 3)) + ", s-maxage=" + ttl,
      "X-Proxy": "biathlon-proxy",
      "X-Cache": state
    })
  });
}

export default {
  async fetch(req) {
    const u = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (u.pathname === "/" || u.pathname === "/health") {
      return reply(JSON.stringify({ ok: true, service: "biathlon-proxy", routes: ["/api/<endpoint>?<params>", "/status"], endpoints: Object.keys(TTL) }), 200, 0, "bypass");
    }
    const isStatus = u.pathname === "/status";
    let rest = u.pathname;
    if (rest.indexOf("/api/") === 0) rest = rest.slice(5);
    else if (rest === "/api") rest = "";
    const ep = rest.split("/")[0];
    if (!isStatus && !(ep in TTL)) {
      return reply(JSON.stringify({ error: "endpoint inconnu", endpoint: ep }), 404, 0, "bypass");
    }
    const ttl = isStatus ? 10 : TTL[ep];
    const target = isStatus ? LIVE : SPORTAPI + "/" + rest + u.search;
    const cache = caches.default;
    const key = new Request(target, { method: "GET" });
    const hit = await cache.match(key);
    if (hit) return reply(hit.body, 200, ttl, "hit");

    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, 15000);
    let up;
    try {
      up = await fetch(target, { signal: ctrl.signal, headers: { Accept: "application/json, */*", "User-Agent": "biathlon-tracker/1.0" } });
    } catch (e) {
      clearTimeout(timer);
      return reply(JSON.stringify({ error: "amont injoignable", detail: String(e) }), 502, 0, "error");
    }
    clearTimeout(timer);
    if (!up.ok) return reply(JSON.stringify({ error: "amont", status: up.status }), up.status === 404 ? 404 : 502, 0, "error");
    const body = await up.arrayBuffer();
    await cache.put(key, new Response(body, { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=" + ttl } }));
    return reply(body, 200, ttl, "miss");
  }
};
