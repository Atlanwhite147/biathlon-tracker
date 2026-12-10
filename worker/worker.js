/**
 * biathlon-proxy : proxy CORS + cache edge pour les API publiques de l'IBU.
 * - /api/<endpoint>  -> https://bw.biathlonresults.com/modules/sportapi/api/<endpoint>
 * - /status          -> https://live.biathlonresults.com/liveworkera/api/SessionRest/GetStatus
 * Donnees publiques, lecture seule, origine ouverte.
 */

var SPORTAPI = 'https://bw.biathlonresults.com/modules/sportapi/api';
var LIVE = 'https://live.biathlonresults.com/liveworkera/api/SessionRest/GetStatus';

var ALLOWED = {
  Events: 120,
  Competitions: 120,
  Results: 10,
  StartList: 10,
  CupResults: 300,
  Athletes: 300,
  Statistic: 300,
  MedalTable: 300,
};

var CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function withCors(res) {
  var h = new Headers(res.headers);
  for (var k in CORS) h.set(k, CORS[k]);
  h.set('X-Proxy', 'biathlon-proxy');
  return new Response(res.body, { status: res.status, headers: h });
}

function fail(status, message) {
  return withCors(
    new Response(JSON.stringify({ error: message }), {
      status: status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  );
}

function jsonResponse(status, payload, extra) {
  var headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (extra) for (var k in extra) headers[k] = extra[k];
  return withCors(new Response(JSON.stringify(payload), { status: status, headers: headers }));
}

export default {
  async fetch(request) {
    var url = new URL(request.url);
    if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }));

    if (url.pathname === '/' || url.pathname === '/health') {
      return jsonResponse(200, {
        ok: true,
        service: 'biathlon-proxy',
        routes: ['/api/<endpoint>?<params>', '/status'],
        endpoints: Object.keys(ALLOWED),
        upstream: SPORTAPI,
      });
    }

    var isStatus = url.pathname === '/status';
    var rest = url.pathname.replace(/^\/api\/?/, '');
    var endpoint = rest.split('/')[0];

    if (!isStatus && !Object.prototype.hasOwnProperty.call(ALLOWED, endpoint)) {
      return fail(404, 'endpoint inconnu: ' + (endpoint || '(vide)'));
    }

    var ttl = isStatus ? 10 : ALLOWED[endpoint];
    var sMaxAge = Math.max(2, Math.floor(ttl / 3));
    var target = isStatus ? LIVE : SPORTAPI + '/' + rest.replace(/^\//, '') + url.search;
    var cache = caches.default;
    var cacheKey = new Request(target, { method: 'GET' });
    var cached = await cache.match(cacheKey);

    if (cached) {
      return withCors(
        new Response(cached.body, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=' + sMaxAge + ', s-maxage=' + ttl,
            'X-Cache': 'hit',
          },
        })
      );
    }

    var ctrl = new AbortController();
    var timer = setTimeout(function () {
      ctrl.abort();
    }, 15000);
    var upstream;
    try {
      upstream = await fetch(target, {
        signal: ctrl.signal,
        headers: {
          Accept: 'application/json, text/plain, */*',
          'User-Agent': 'biathlon-tracker/1.0 (+github pages)',
        },
      });
    } catch (err) {
      clearTimeout(timer);
      return fail(502, 'amont injoignable: ' + String(err));
    }
    clearTimeout(timer);

    if (!upstream.ok) {
      return fail(upstream.status === 404 ? 404 : 502, 'amont ' + upstream.status);
    }

    var body = await upstream.arrayBuffer();
    await cache.put(
      cacheKey,
      new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=' + ttl,
        },
      })
    );

    return withCors(
      new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=' + sMaxAge + ', s-maxage=' + ttl,
          'X-Cache': 'miss',
        },
      })
    );
  },
};
