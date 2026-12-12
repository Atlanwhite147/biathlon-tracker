// biathlon-proxy : proxy CORS + cache edge devant les API publiques IBU (lecture seule)
const SPORTAPI = "https://bw.biathlonresults.com/modules/sportapi/api";
const LIVE = "https://live.biathlonresults.com/liveworkera/api/SessionRest/GetStatus";
const LIVEWORKERA = "https://live.biathlonresults.com/liveworkera/api/SessionRest";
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

/** GET en amont avec cache edge, ou POST pour les changesets incrementaux. */
async function upstream(cacheKey, target, ttl, init) {
  const cache = caches.default;
  const key = new Request(cacheKey, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return reply(hit.body, 200, ttl, "hit");

  const ctrl = new AbortController();
  const timer = setTimeout(function () { ctrl.abort(); }, 15000);
  let up;
  try {
    up = await fetch(target, Object.assign({
      signal: ctrl.signal,
      headers: { Accept: "application/json, */*", "User-Agent": "biathlon-tracker/1.0" }
    }, init || {}));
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

/**
 * Donnees live de la session siwidata (tirs balle par balle).
 * /live/<session>                -> changeset initial (Connect), 20 s de cache
 * /live/<session>/<since>/<guid> -> nouveaux changesets (GetNewChangeSets), 8 s
 * L'API d'origine refuse le CORS : c'est le seul role de ces deux routes.
 */
async function liveChanges(path) {
  const parts = path.filter(Boolean);
  const session = parts[0] || "";
  if (!/^[a-z0-9_-]{4,64}$/i.test(session)) {
    return reply(JSON.stringify({ error: "session invalide" }), 400, 0, "bypass");
  }
  const base = LIVEWORKERA + "/Connect/" + session;
  if (parts.length === 1) {
    return upstream(base, base, 20);
  }
  const since = Number(parts[1]);
  const guid = parts[2] || "";
  if (!Number.isFinite(since) || since < 0) {
    return reply(JSON.stringify({ error: "changeset invalide" }), 400, 0, "bypass");
  }
  const body = JSON.stringify({ LastChangeSetId: Math.floor(since), Guid: guid });
  const target = LIVEWORKERA + "/GetNewChangeSets/" + session;
  // Cle de cache GET : l'amont, lui, attend un POST.
  const key = target + "/" + Math.floor(since) + "/" + encodeURIComponent(guid);
  return upstream(key, target, 8, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8", Accept: "*/*", "User-Agent": "biathlon-tracker/1.0" },
    body: body
  });
}

export default {
  async fetch(req) {
    const u = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (u.pathname === "/" || u.pathname === "/health") {
      return reply(JSON.stringify({ ok: true, service: "biathlon-proxy", routes: ["/api/<endpoint>?<params>", "/status", "/live/<session>"], endpoints: Object.keys(TTL) }), 200, 0, "bypass");
    }
    if (u.pathname.indexOf("/live/") === 0) return liveChanges(u.pathname.slice(6).split("/"));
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
    return upstream(target, target, ttl);
  }
};
