import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fetchData, latestRequest, RequestError } from "../src/lib/api.js";
import { normalizeBmkg, readBmkgPayload } from "../src/lib/bmkg.js";
import { demoResponse, DEMO_EVENTS } from "../src/lib/demo.js";
import { buildMap, csvForEvents, filteredEvents, localDay, readFilters, summarize } from "../src/lib/gempa.js";
import { EarthquakeDetail, EarthquakePage, Impact, MapResult, Overview, Statistics } from "../src/lib/schema.js";

const demo = { scope: "ntt", from: "2026-02-26", to: "2026-03-27" };
const demoEvent = DEMO_EVENTS[0];
const mockBmkg = {
  DateTime: "2026-03-27T16:30:00+00:00",
  Coordinates: "-8.28,123.10", Magnitude: "4.4", Kedalaman: "9 km",
  Wilayah: "Flores Timur", Potensi: "<b>keterangan tetap teks</b>",
};
const feed = (items = mockBmkg) => ({ Infogempa: { gempa: items } });
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "Content-Type": "application/json", "Last-Modified": "Fri, 27 Mar 2026 17:00:00 GMT" },
});

test("date filters use the scope calendar and default to a 30-day interval", () => {
  const now = new Date("2026-03-27T16:30:00Z");
  assert.equal(localDay(now, "ntt"), "2026-03-28");
  assert.equal(localDay(now, "id"), "2026-03-27");
  assert.deepEqual(readFilters(new URLSearchParams(), false, now), {
    scope: "ntt", from: "2026-02-27", to: "2026-03-28",
  });
  assert.deepEqual(readFilters(new URLSearchParams("scope=id&from=2026-02-31&minMagnitude=&source=other"), true, now), {
    scope: "id", from: "2026-02-26", to: "2026-03-27",
  });
});

test("fixture filtering is consistent across overview, catalogue, statistics, and export", async () => {
  const filters = { ...demo, minMagnitude: 5, source: "BMKG" };
  const events = filteredEvents(DEMO_EVENTS, filters);
  const overview = demoResponse("overview", filters);
  const catalogue = demoResponse("catalog", { ...filters, page: 2, pageSize: 3 });
  const chart = demoResponse("statistics", filters);
  const csv = await demoResponse("export", filters).text();
  assert.equal(overview.summary.eventCount, events.length);
  assert.equal(catalogue.total, events.length);
  assert.deepEqual(catalogue.items, events.slice(3, 6));
  assert.equal(chart.trend.reduce((total, bucket) => total + bucket.count, 0), events.length);
  assert.equal(csv.split("\r\n").length, events.length + 1);
  assert.ok(events.length > 3);
  for (const event of events) assert.ok(csv.includes(`"SIMULASI","${event.id}"`));
  assert.equal(demoResponse("detail", { id: "missing" }), null);
});

test("viewport clustering preserves the recent list and counts original points", () => {
  const events = [demoEvent, { ...demoEvent, id: "neighbor" }, { ...demoEvent, latitude: -4, id: "outside" }];
  const viewport = { bbox: [118, -12, 125, -7], zoom: 6 };
  const grouped = buildMap(events, viewport);
  assert.equal(grouped.total, 2);
  assert.equal(grouped.clusters[0].count, 2);
  assert.equal(grouped.recent.length, 2);
  assert.equal(grouped.points.length, 0);
  assert.equal(buildMap(events, { ...viewport, zoom: 9 }).points.length, 2);
});

test("feed records are validated and empty, degraded, or invalid payloads remain distinct", () => {
  const accepted = normalizeBmkg(mockBmkg);
  assert.equal(accepted.occurredAt, "2026-03-27T16:30:00.000Z");
  assert.equal(accepted.bulletin.statement, "<b>keterangan tetap teks</b>");
  assert.equal(accepted.inNtt, true);
  assert.equal(normalizeBmkg({ ...mockBmkg, Coordinates: ",123.1" }), null);
  assert.equal(normalizeBmkg({ ...mockBmkg, Kedalaman: "" }).depthKm, null);
  assert.deepEqual(readBmkgPayload(feed([])), { events: [], partial: false });
  assert.equal(readBmkgPayload(feed([mockBmkg, {}])).partial, true);
  assert.throws(() => readBmkgPayload(feed([{}])));
  assert.throws(() => readBmkgPayload({ wrong: {} }));
  assert.deepEqual(summarize([]), { eventCount: 0, maxMagnitude: null, averageDepthKm: null });
});

test("CSV preserves numeric coordinates and neutralizes formula prefixes in source text", () => {
  const csv = csvForEvents([{ ...demoEvent, region: '@SUM("a,b")' }], true);
  assert.ok(csv.startsWith("\uFEFFdataset,"));
  assert.ok(csv.includes(`"${demoEvent.latitude}"`));
  assert.ok(csv.includes(`"'@SUM(""a,b"")"`));
});

test("OpenAPI examples match the runtime response schemas and stay marked as simulation", () => {
  const openapi = JSON.parse(readFileSync(new URL("../docs/openapi.json", import.meta.url)));
  const catalog = {
    "/overview": Overview, "/earthquakes": EarthquakePage, "/earthquakes/{id}": EarthquakeDetail,
    "/earthquakes/map": MapResult, "/earthquakes/statistics": Statistics, "/impact": Impact,
  };
  for (const [path, schema] of Object.entries(catalog)) {
    const example = openapi.paths[path].get.responses[200].content["application/json"].examples.simulasi.value;
    assert.ok(schema.safeParse(example).success, path);
    assert.equal(example.meta.dataset, "simulation");
  }
});

test("public requests reject simulation and only monitoring pages can fall back to BMKG", async (testContext) => {
  const fetchMock = testContext.mock.method(globalThis, "fetch", async (url) => {
    if (url.startsWith("/api/v1/")) {
      return url.includes("/impact")
        ? json(demoResponse("impact", demo))
        : json({ malformed: true });
    }
    if (url.includes("gempadirasakan")) return json({}, 503);
    return json(feed());
  });

  const overview = await fetchData("overview", { ...demo, to: "2026-03-28" }, undefined, false);
  assert.equal(overview.meta.coverage, "recent");
  assert.equal(overview.meta.dataset, "verified");
  assert.equal(overview.meta.partial, true);
  assert.equal(overview.recent.length, 1);
  await assert.rejects(() => fetchData("impact", demo, undefined, false), RequestError);
  assert.equal(fetchMock.mock.calls.filter(({ arguments: [url] }) => url.includes("/api/bmkg/")).length, 3);
});

test("a valid empty main response is not replaced by live fallback", async (testContext) => {
  const empty = demoResponse("overview", { ...demo, q: "unmatched" });
  empty.meta.dataset = "verified";
  const fetchMock = testContext.mock.method(globalThis, "fetch", async () => json(empty));
  const result = await fetchData("overview", demo, undefined, false);
  assert.equal(result.summary.eventCount, 0);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("request cancellation ignores older responses and keeps the current request active", async () => {
  const request = latestRequest();
  const rendered = [];
  let resolvePrevious;
  const previous = new Promise((resolve) => { resolvePrevious = resolve; });
  const handlers = {
    success: (value) => rendered.push(value),
    failure: (error) => assert.fail(error),
  };
  const previousWork = request.run(() => previous, handlers);
  await Promise.resolve();
  await request.run(() => "current", handlers);
  resolvePrevious("previous");
  await previousWork;
  assert.deepEqual(rendered, ["current"]);
});
