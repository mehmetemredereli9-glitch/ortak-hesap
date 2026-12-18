// Geliştirmede /api/* isteklerini yerel API'ye (localhost:5200) aktarır. Web uygulaması API'ye kendi
// adresinden ulaşır: ayrı port, CORS ve https sayfadan http API'ye istek (karışık içerik) sorunu kalmaz,
// https tünelinde (npx expo start --tunnel) iPhone kamerası da çalışır. Yayında aynı işi ters proxy yapar.
// shortcut: API tüm istekleri 127.0.0.1'den görür, IP başına deneme sınırı herkese ortak işler (yalnız geliştirme).
const http = require('http');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const API_PORT = Number(process.env.API_PORT ?? 5200);

const previous = config.server?.enhanceMiddleware;

config.server = {
  ...config.server,
  enhanceMiddleware: (middleware, server) => {
    const next = previous ? previous(middleware, server) : middleware;
    return (req, res, fallthrough) => {
      if (!req.url.startsWith('/api/')) return next(req, res, fallthrough);
      const upstream = http.request(
        { host: '127.0.0.1', port: API_PORT, path: req.url.slice('/api'.length), method: req.method, headers: { ...req.headers, host: `127.0.0.1:${API_PORT}` } },
        (r) => {
          res.writeHead(r.statusCode ?? 502, r.headers);
          r.pipe(res);
        },
      );
      upstream.on('error', () => {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'API çalışmıyor (localhost:5200)' }));
      });
      req.pipe(upstream);
    };
  },
};

module.exports = config;
