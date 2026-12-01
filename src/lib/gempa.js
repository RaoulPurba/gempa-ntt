export const BASE_PATH = import.meta.env?.BASE_URL ?? "/";
export const NTT_BOUNDS = [[-11.2, 118.9], [-8, 125.3]];
export const INDONESIA_BOUNDS = [[-11.5, 94.5], [6.5, 141.5]];
export const DEMO_DATE = "2026-03-27";
export const MIN_DAY = "1900-01-01";
export const MAX_DAY = "2100-12-31";
export const SCOPE_LABEL = { ntt: "Nusa Tenggara Timur", id: "Indonesia" };
export const MAG_BANDS = [
  { upper: 4, label: "Di bawah M4", color: "--magnitude-low" },
  { upper: 5, label: "M4–<5", color: "--magnitude-moderate" },
  { upper: 6, label: "M5–<6", color: "--magnitude-high" },
  { upper: Infinity, label: "M6 ke atas", color: "--magnitude-severe" },
];
const TIME_ZONE = { ntt: "Asia/Makassar", id: "Asia/Jakarta" };
const DAY_FORMAT = new Map();
const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "UTC" });
const TIME_FORMAT = new Map();
const numberFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const magnitudeFormat = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 1, maximumFractionDigits: 1,
});

export const isDemo = () => typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("mode") === "demo";

export function portalUrl(path = "", params = {}, demo = isDemo()) {
  const query = new URLSearchParams(params);
  if (demo) query.set("mode", "demo");
  const suffix = query.size ? `?${query}` : "";
  return `${BASE_PATH.replace(/\/?$/, "/")}${path.replace(/^\//, "")}${suffix}`;
}

export function inBox(latitude, longitude, [[south, west], [north, east]]) {
  return latitude >= south && latitude <= north && longitude >= west && longitude <= east;
}

export function localDay(time, scope) {
  if (!DAY_FORMAT.has(scope)) {
    DAY_FORMAT.set(scope, new Intl.DateTimeFormat("en-CA", {
      timeZone: TIME_ZONE[scope], year: "numeric", month: "2-digit", day: "2-digit",
    }));
  }
  return DAY_FORMAT.get(scope).format(new Date(time));
}

export function addDays(day, amount) {
  const result = new Date(`${day}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + amount);
  return result.toISOString().slice(0, 10);
}

export function validDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") && value >= MIN_DAY && value <= MAX_DAY &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function readFilters(params, demo = isDemo(), now = new Date()) {
  const scope = params.get("scope") === "id" ? "id" : "ntt";
  const today = demo ? DEMO_DATE : localDay(now, scope);
  const to = validDay(params.get("to")) ? params.get("to") : today;
  const start = params.get("from");
  const defaultStart = addDays(to, -29);
  const fallbackStart = defaultStart >= MIN_DAY ? defaultStart : MIN_DAY;
  const from = validDay(start) && start <= to ? start : fallbackStart;
  const minimum = params.get("minMagnitude");
  const minMagnitude = minimum === null || minimum.trim() === "" ? NaN : Number(minimum);
  const source = params.get("source");
  const query = params.get("q")?.trim().slice(0, 100);
  return {
    scope, from, to,
    ...(Number.isFinite(minMagnitude) && minMagnitude >= 0 && minMagnitude <= 10 ? { minMagnitude } : {}),
    ...(source === "BMKG" || source === "USGS" ? { source } : {}),
    ...(query ? { q: query } : {}),
  };
}

export function filteredEvents(events, options) {
  const { scope, from, to, minMagnitude, source, q } = options;
  return events.filter((event) => {
    if (scope === "ntt" && !event.inNtt) return false;
    if (minMagnitude != null && event.magnitude < minMagnitude) return false;
    if (source && event.source !== source) return false;
    if (q && !event.region.toLocaleLowerCase("id").includes(q.toLocaleLowerCase("id"))) return false;
    const day = localDay(event.occurredAt, scope);
    return (!from || day >= from) && (!to || day <= to);
  });
}

export function summarize(events) {
  const depths = events.flatMap(({ depthKm }) => depthKm == null ? [] : [depthKm]);
  return {
    eventCount: events.length,
    maxMagnitude: events.length ? events.reduce((max, { magnitude }) => Math.max(max, magnitude), -Infinity) : null,
    averageDepthKm: depths.length ? depths.reduce((sum, depth) => sum + depth, 0) / depths.length : null,
  };
}

export function fmtTime(time, scope) {
  if (!time) return "—";
  if (!TIME_FORMAT.has(scope)) {
    TIME_FORMAT.set(scope, new Intl.DateTimeFormat("id-ID", {
      timeZone: TIME_ZONE[scope], dateStyle: "medium", timeStyle: "short",
    }));
  }
  return `${TIME_FORMAT.get(scope).format(new Date(time))} ${scope === "ntt" ? "WITA" : "WIB"}`;
}
export function fmtPeriod({ from, to }) {
  return dateFormat.formatRange(new Date(from), new Date(to));
}
export const fmtNumber = (number) => number == null ? "—" : numberFormat.format(number);
export const fmtMagnitude = (number) => number == null ? "—" : `M ${magnitudeFormat.format(number)}`;
export const fmtDepth = (number) => number == null ? "—" : `${fmtNumber(number)} km`;
export const magColorToken = (magnitude) => MAG_BANDS.find(({ upper }) => magnitude < upper).color;
export const magColor = (magnitude) => `var(${magColorToken(magnitude)})`;

export function buildMap(events, { bbox, zoom = 9 }) {
  const visible = bbox?.length === 4
    ? events.filter(({ latitude, longitude }) => inBox(latitude, longitude, [[bbox[1], bbox[0]], [bbox[3], bbox[2]]]))
    : events;
  const recent = visible.slice(0, 50);
  if (zoom >= 8) return { points: visible.slice(0, 500), clusters: [], recent, total: visible.length };
  const resolution = 360 / 2 ** (zoom + 3);
  const grid = new Map();
  for (const event of visible) {
    const cell = `${Math.floor(event.latitude / resolution)}_${Math.floor(event.longitude / resolution)}`;
    const group = grid.get(cell) ?? [];
    group.push(event);
    grid.set(cell, group);
  }

  const points = [];
  const clusters = [];
  for (const [cell, group] of grid) {
    if (group.length === 1) {
      points.push(group[0]);
    } else {
      const lat = group.reduce((sum, event) => sum + event.latitude, 0) / group.length;
      const lon = group.reduce((sum, event) => sum + event.longitude, 0) / group.length;
      clusters.push({ id: `cell-${cell}`, center: [lat, lon], count: group.length });
    }
  }
  return { points: points.slice(0, 500), clusters: clusters.slice(0, 500), recent, total: visible.length };
}

export function csvForEvents(events, demo) {
  const formula = /^[\s\u0000-\u001f]*[=+\-@]/u;
  const quote = (value) => {
    const text = String(value ?? "");
    return `"${(typeof value === "string" && formula.test(text) ? "'" + text : text).replaceAll('"', '""')}"`;
  };
  const columns = ["dataset", "id", "waktu_utc", "lintang", "bujur", "magnitudo", "kedalaman_km", "wilayah", "sumber"];
  const rows = events.map((event) => [
    demo ? "SIMULASI" : "TERVERIFIKASI", event.id, event.occurredAt,
    event.latitude, event.longitude, event.magnitude, event.depthKm, event.region, event.source,
  ].map(quote).join(","));
  return "\uFEFF" + [columns.join(","), ...rows].join("\r\n");
}
