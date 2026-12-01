import { EarthquakeDetail, EarthquakePage, Impact, MapResult, Overview, Statistics } from "./schema.js";
import { buildMap, filteredEvents, isDemo, portalUrl, summarize } from "./gempa.js";

const TIMEOUT_MS = 8_000;
const RESOURCES = {
  overview: ["overview", Overview],
  catalog: ["earthquakes", EarthquakePage],
  detail: ["earthquakes", EarthquakeDetail],
  map: ["earthquakes/map", MapResult],
  statistics: ["earthquakes/statistics", Statistics],
  export: ["earthquakes/export", null],
  impact: ["impact", Impact],
};

export class RequestError extends Error {
  constructor(message, status, options) {
    super(message, options);
    this.status = status;
  }
}

async function request(path, accept, signal, decode) {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const activeSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await fetch(portalUrl(path, {}, false), {
      headers: { Accept: accept },
      signal: activeSignal,
    });
    if (!response.ok) throw new RequestError("Layanan data sementara tidak tersedia.", response.status);
    if (!response.headers.get("content-type")?.toLowerCase().includes(accept)) {
      throw new RequestError("Format respons layanan tidak sesuai.");
    }
    return { body: await decode(response), response };
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (timeout.aborted) throw new RequestError("Waktu tunggu habis. Coba muat ulang data.", undefined, { cause: error });
    if (error instanceof RequestError) throw error;
    throw new RequestError("Layanan data sementara tidak dapat diakses.", undefined, { cause: error });
  }
}

const requestJson = (path, signal) => request(path, "application/json", signal, (response) => response.json());

function queryFor(path, options) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(options)) {
    if (key !== "id" && value !== undefined) search.set(key, String(value));
  }
  return search.size ? `${path}?${search}` : path;
}

function parseResponse(schema, body, demo) {
  const result = schema.safeParse(body);
  if (!result.success || result.data.meta.dataset !== (demo ? "simulation" : "verified")) {
    throw new RequestError("Format atau asal data dari layanan tidak sesuai.");
  }
  return result.data;
}

async function loadFallback(resource, options, signal) {
  const { getBmkg } = await import("./bmkg.js");
  const { events, meta } = await getBmkg(requestJson, signal);
  if (resource === "detail") {
    const item = events.find(({ id }) => id === options.id);
    if (!item) throw new RequestError("Kejadian ini sudah di luar cakupan feed terbaru BMKG.", 404);
    return { meta, item };
  }
  const filtered = filteredEvents(events, options);
  meta.period = { from: options.from, to: options.to };
  return resource === "map" ? { meta, ...buildMap(filtered, options) }
    : { meta, summary: summarize(filtered), recent: filtered.slice(0, 8) };
}

export async function fetchData(resource, options, signal, demo = isDemo()) {
  const [endpoint, schema] = RESOURCES[resource];
  if (demo) {
    const { demoResponse } = await import("./demo.js");
    if (signal?.aborted) throw signal.reason;
    const body = demoResponse(resource, options);
    if (!body) throw new RequestError("Kejadian simulasi tidak ditemukan.", 404);
    return schema ? parseResponse(schema, body, true) : body;
  }

  const fallbackId = resource === "detail" && options.id.startsWith("bmkg-feed-");
  if (fallbackId) {
    try {
      return await loadFallback(resource, options, signal);
    } catch (error) {
      if (signal?.aborted || error instanceof RequestError) throw error;
      throw new RequestError(error.message, undefined, { cause: error });
    }
  }

  const path = resource === "detail" ? `api/v1/${endpoint}/${encodeURIComponent(options.id)}` : `api/v1/${endpoint}`;
  const url = queryFor(path, options);
  try {
    if (resource === "export") {
      return (await request(url, "text/csv", signal, (response) => response.blob())).body;
    }
    return parseResponse(schema, (await requestJson(url, signal)).body, false);
  } catch (error) {
    if (signal?.aborted || !["overview", "map"].includes(resource)) throw error;
    try {
      return await loadFallback(resource, options, signal);
    } catch (fallbackError) {
      if (signal?.aborted) throw signal.reason;
      throw new RequestError("Layanan utama dan feed BMKG sementara tidak tersedia.", undefined, { cause: fallbackError });
    }
  }
}

export function latestRequest() {
  let controller;
  return {
    run(work, { success, failure, finally: completed }) {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const { signal } = current;
      return Promise.resolve().then(() => work(signal)).then(
        (result) => { if (!signal.aborted) success(result); },
        (error) => { if (!signal.aborted) failure(error); },
      ).finally(() => { if (!signal.aborted) completed?.(); });
    },
    cancel() { controller?.abort(); },
  };
}
