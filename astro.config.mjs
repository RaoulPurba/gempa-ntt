import { defineConfig } from "astro/config";

const sitePrefix = process.env.SITE_PREFIX ?? "";
const apiUpstream = process.env.API_UPSTREAM ?? "";
if (sitePrefix && !/^\/[a-zA-Z0-9_-]+$/.test(sitePrefix)) {
  throw new Error("SITE_PREFIX harus kosong atau berupa satu segmen seperti /pabd-kel2.");
}
if (apiUpstream && !/^https?:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?(?:\/[a-zA-Z0-9_~-]+)*$/.test(apiUpstream)) {
  throw new Error("API_UPSTREAM harus berupa URL HTTP(S) tanpa garis miring penutup.");
}

const apiPrefix = "/api/v1/";
const bmkgPrefix = "/api/bmkg/";
const proxyRoute = (prefix) => sitePrefix ? `^(?:${sitePrefix})?${prefix}` : prefix;
const stripBase = (url) => sitePrefix && url.startsWith(sitePrefix + "/") ? url.slice(sitePrefix.length) : url;
const upstream = apiUpstream ? new URL(apiUpstream) : null;
const upstreamPath = upstream ? upstream.pathname.replace(/\/$/, "") : "";

export default defineConfig({
  base: sitePrefix || "/",
  build: { format: "directory" },
  vite: {
    plugins: [{
      name: "gempa-api-unconfigured",
      enforce: "pre",
      configureServer(server) {
        if (upstream) return;
        server.middlewares.use((request, response, next) => {
          if (!request.url || !stripBase(request.url).startsWith(apiPrefix)) return next();
          response.writeHead(503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
          response.end(JSON.stringify({ code: "api_unconfigured", message: "API utama belum dikonfigurasi." }));
        });
      },
    }],
    server: {
      proxy: {
        ...(upstream ? {
          [proxyRoute(apiPrefix)]: {
            target: upstream.origin, changeOrigin: true, proxyTimeout: 8000, timeout: 9000,
            rewrite: (url) => upstreamPath + stripBase(url),
          },
        } : {}),
        [proxyRoute(bmkgPrefix)]: {
          target: "https://data.bmkg.go.id", changeOrigin: true, proxyTimeout: 8000, timeout: 9000,
          rewrite: (url) => stripBase(url).replace(bmkgPrefix, "/DataMKG/TEWS/"),
        },
      },
    },
  },
});
