import { Earthquake } from "./schema.js";
import { inBox, NTT_BOUNDS } from "./gempa.js";

const TEWS = ["gempaterkini", "gempadirasakan", "autogempa"];
const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const decimal = /^[+-]?\d+(?:\.\d+)?$/;

function cleanNumber(value) {
  const text = String(value ?? "").trim();
  return decimal.test(text) ? Number(text) : NaN;
}

export function normalizeBmkg(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.DateTime !== "string" || !isoTime.test(raw.DateTime)) return null;
  const coordinates = typeof raw.Coordinates === "string" ? raw.Coordinates.split(",") : [];
  if (coordinates.length !== 2) return null;
  const [latitude, longitude] = coordinates.map(cleanNumber);
  const timestamp = Date.parse(raw.DateTime);
  if (!Number.isFinite(timestamp) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const occurredAt = new Date(timestamp).toISOString();
  const statement = [raw.Potensi, raw.Dirasakan]
    .filter((text) => typeof text === "string" && text.trim() && text.trim() !== "-")
    .map((text) => text.trim()).join(" · ");
  const depthKm = cleanNumber(String(raw.Kedalaman ?? "").replace(/\s*km$/i, ""));
  const record = Earthquake.safeParse({
    id: `bmkg-feed-${timestamp}-${Math.round(latitude * 10000)}-${Math.round(longitude * 10000)}`,
    occurredAt, latitude, longitude, source: "BMKG",
    inNtt: inBox(latitude, longitude, NTT_BOUNDS),
    magnitude: cleanNumber(raw.Magnitude),
    depthKm: Number.isFinite(depthKm) && depthKm >= 0 ? depthKm : null,
    region: typeof raw.Wilayah === "string" ? raw.Wilayah.trim() : "",
    ...(statement ? { bulletin: { statement } } : {}),
  });
  return record.success ? record.data : null;
}

export function readBmkgPayload(payload) {
  const raw = payload?.Infogempa?.gempa;
  if (!raw || typeof raw !== "object") throw new Error("Format feed BMKG tidak valid.");
  const items = Array.isArray(raw) ? raw : [raw];
  const events = items.map(normalizeBmkg).filter(Boolean);
  if (items.length && !events.length) throw new Error("Feed BMKG tidak memuat rekaman valid.");
  return { events, partial: events.length !== items.length };
}

export async function getBmkg(requestJson, signal) {
  const feeds = await Promise.allSettled(TEWS.map(async (name) => {
    const { body, response } = await requestJson(`api/bmkg/${name}.json`, signal);
    return { ...readBmkgPayload(body), modified: Date.parse(response.headers.get("last-modified")) };
  }));
  if (signal?.aborted) throw signal.reason;
  const successful = feeds.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  if (!successful.length) throw new Error("Feed BMKG sementara tidak dapat dimuat.");

  const saved = new Map();
  for (const { events } of successful) {
    for (const event of events) {
      const previous = saved.get(event.id);
      saved.set(event.id, { ...previous, ...event });
    }
  }
  const latest = Math.max(-Infinity, ...successful.map(({ modified }) => modified).filter(Number.isFinite));
  return {
    events: [...saved.values()].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    meta: {
      dataset: "verified", coverage: "recent", sourceLabel: "Feed terbuka BMKG",
      updatedAt: Number.isFinite(latest) ? new Date(latest).toISOString() : null,
      period: null,
      partial: successful.length < TEWS.length || successful.some((feed) => feed.partial),
    },
  };
}
