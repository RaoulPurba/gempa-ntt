import {
  addDays, buildMap, csvForEvents, DEMO_DATE, filteredEvents, localDay, summarize,
} from "./gempa.js";

const places = [
  ["Timur laut Larantuka, Flores Timur", -8.18, 123.09, true],
  ["Selatan Kota Kupang", -10.32, 123.68, true],
  ["Barat daya Waingapu, Sumba Timur", -9.99, 119.94, true],
  ["Utara Labuan Bajo, Manggarai Barat", -8.23, 119.84, true],
  ["Laut Sawu, Nusa Tenggara Timur", -9.57, 122.35, true],
  ["Tenggara Ende, Pulau Flores", -9.19, 121.98, true],
  ["Perairan Alor, Nusa Tenggara Timur", -8.41, 124.91, true],
  ["Timur Maumere, Kabupaten Sikka", -8.54, 122.47, true],
  ["Barat daya Sukabumi, Jawa Barat", -7.82, 106.32, false],
  ["Selatan Lombok, Nusa Tenggara Barat", -9.23, 116.27, false],
  ["Perairan Kepulauan Mentawai", -2.52, 98.76, false],
  ["Utara Ternate, Maluku Utara", 1.04, 126.75, false],
  ["Tenggara Nabire, Papua Tengah", -4.12, 135.77, false],
  ["Perairan Sangihe, Sulawesi Utara", 3.52, 125.32, false],
];

export const DEMO_EVENTS = Array.from({ length: 78 }, (_, index) => {
  const [region, latitude, longitude, inNtt] = places[index % places.length];
  const occurredAt = `${addDays(DEMO_DATE, -Math.floor(index / 3))}T${["05:42", "03:18", "01:07"][index % 3]}:00.000Z`;
  return {
    id: `demo-${String(index + 1).padStart(3, "0")}`,
    occurredAt, region, inNtt,
    latitude: Number((latitude + ((index * 7) % 17) / 100 - 0.08).toFixed(3)),
    longitude: Number((longitude + ((index * 11) % 17) / 100 - 0.08).toFixed(3)),
    magnitude: index === 0 ? 5.3 : (24 + (index * 17) % 41) / 10,
    depthKm: index === 0 ? 29 : 7 + (index * 19) % 145,
    source: index % 3 === 1 ? "USGS" : "BMKG",
    ...(index === 0 ? { bulletin: { statement: "Contoh keterangan sumber untuk menguji tampilan portal." } } : {}),
  };
});

const regions = [
  { id: "5371", name: "Kota Kupang" },
  { id: "5306", name: "Flores Timur" },
  { id: "5315", name: "Manggarai Barat" },
  { id: "5302", name: "Sumba Timur" },
];

const FACILITY_TYPES = ["Puskesmas", "Sekolah", "Jembatan", "Puskesmas"];
const NEED_TYPES = ["Air bersih", "Logistik", "Layanan medis", "Tempat tinggal sementara"];

function metadata({ from, to }) {
  return {
    dataset: "simulation", coverage: "historical", sourceLabel: "Skenario demo Gempa NTT",
    updatedAt: `${DEMO_DATE}T06:00:00.000Z`, partial: false,
    period: from && to ? { from, to } : null,
  };
}

function trendFor(events, { from, to, scope }) {
  const days = 1 + (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const bucket = days <= 31 ? "day" : days <= 180 ? "week" : "month";
  const perDay = new Map();
  for (const event of events) {
    const day = localDay(event.occurredAt, scope);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  const trend = [];
  let start = from;
  while (start <= to) {
    const date = new Date(`${start}T00:00:00Z`);
    const nextMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
    const end = bucket === "month" ? addDays(nextMonth.toISOString().slice(0, 10), -1)
      : addDays(start, bucket === "week" ? 6 : 0);
    const until = end < to ? end : to;
    const count = [...perDay].reduce((sum, [day, total]) => day >= start && day <= until ? sum + total : sum, 0);
    trend.push({ from: start, to: until, count });
    start = addDays(until, 1);
  }
  return { trend, bucket };
}

function demoImpact(options, meta) {
  const selected = options.regionId ? regions.filter(({ id }) => id === options.regionId) : regions;
  const withinScenario = options.from <= DEMO_DATE && options.to >= addDays(DEMO_DATE, -5);
  const rows = withinScenario ? selected : [];
  const count = rows.reduce((sum, { id }) => sum + (regions.findIndex((region) => region.id === id) + 1) * 2, 0);
  return {
    meta, regions,
    reports: { status: count ? "simulation" : "none", count },
    priorities: rows.map(({ id, name }) => {
      const index = regions.findIndex((region) => region.id === id);
      return {
        regionId: id, region: name, eventCount: 7 + index * 2,
        population: 71_800 + index * 19_320, priorityScore: 79 - index * 9,
      };
    }),
    facilities: rows.map(({ id, name }) => {
      const index = regions.findIndex((region) => region.id === id);
      return {
        regionId: id, region: name, facilityType: FACILITY_TYPES[index],
        blocked: index % 2, limited: index + 1, accessible: 5 + index,
      };
    }),
    needs: rows.map(({ id, name }) => {
      const index = regions.findIndex((region) => region.id === id);
      return {
        regionId: id, region: name, need: NEED_TYPES[index],
        reportCount: (index + 1) * 2, peopleAffected: (index + 1) * 21,
      };
    }),
  };
}

export function demoResponse(resource, options) {
  const meta = metadata(options);
  const events = filteredEvents(DEMO_EVENTS, options);
  switch (resource) {
    case "overview":
      return { meta, summary: summarize(events), recent: events.slice(0, 8) };
    case "catalog": {
      const { page, pageSize } = options;
      return { meta, items: events.slice((page - 1) * pageSize, page * pageSize), total: events.length, page, pageSize };
    }
    case "detail": {
      const item = DEMO_EVENTS.find(({ id }) => id === options.id);
      return item ? { meta, item } : null;
    }
    case "map":
      return { meta, ...buildMap(events, options) };
    case "statistics":
      return { meta, ...trendFor(events, options), samples: events.slice(0, 250) };
    case "export":
      return new Blob([csvForEvents(events, true)], { type: "text/csv;charset=utf-8" });
    case "impact":
      return demoImpact(options, meta);
  }
}
