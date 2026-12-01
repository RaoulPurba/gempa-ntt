import { z } from "zod";

const Timestamp = z.iso.datetime();
const Count = z.number().int().nonnegative();
const Coord = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
const StableId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/);
const OfficialUrl = z.url({ protocol: /^https$/ });
export const Scope = z.enum(["ntt", "id"]);
export const Source = z.enum(["BMKG", "USGS"]);
const rangeDates = { from: z.iso.date(), to: z.iso.date() };
const ordered = ({ from, to }) => from <= to;
export const Period = z.object(rangeDates).refine(ordered);

export const FilterQuery = z.object({
  scope: Scope.default("ntt"),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  minMagnitude: z.number().min(0).max(10).optional(),
  source: Source.optional(),
  q: z.string().max(100).optional(),
});

export const Meta = z.object({
  dataset: z.enum(["verified", "simulation"]),
  coverage: z.enum(["historical", "recent"]),
  sourceLabel: z.string().min(1),
  updatedAt: Timestamp.nullable(),
  partial: z.boolean(),
  period: Period.nullable(),
});

export const Earthquake = z.object({
  id: StableId,
  occurredAt: Timestamp,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  magnitude: z.number().min(-2).max(10),
  depthKm: z.number().nonnegative().nullable(),
  region: z.string().min(1),
  source: Source,
  inNtt: z.boolean(),
  bulletin: z.object({
    statement: z.string().min(1),
    url: OfficialUrl.optional(),
  }).optional(),
});

export const Cluster = z.object({ id: StableId, center: Coord, count: z.number().int().min(2) });
const Counts = z.object({
  eventCount: Count,
  maxMagnitude: z.number().nullable(),
  averageDepthKm: z.number().nonnegative().nullable(),
});
export const Overview = z.object({
  meta: Meta,
  summary: Counts,
  recent: z.array(Earthquake).max(10),
});

export const EarthquakePage = z.object({
  meta: Meta,
  items: z.array(Earthquake),
  total: Count,
  page: z.number().int().positive(),
  pageSize: z.number().int().positive().max(100),
});

export const EarthquakeDetail = z.object({ meta: Meta, item: Earthquake });

export const MapResult = z.object({
  meta: Meta,
  points: z.array(Earthquake).max(500),
  clusters: z.array(Cluster).max(500),
  recent: z.array(Earthquake).max(50),
  total: Count,
});

export const Statistics = z.object({
  meta: Meta,
  bucket: z.enum(["day", "week", "month"]),
  trend: z.array(z.object({ ...rangeDates, count: Count }).refine(ordered)),
  samples: z.array(Earthquake).max(250),
});

const Priority = z.object({
  regionId: StableId,
  region: z.string().min(1),
  eventCount: Count,
  population: Count.nullable(),
  priorityScore: z.number().nonnegative().nullable(),
});

const Facility = z.object({
  regionId: StableId,
  region: z.string().min(1),
  facilityType: z.string().min(1),
  blocked: Count,
  limited: Count,
  accessible: Count,
});

const Need = z.object({
  regionId: StableId,
  region: z.string().min(1),
  need: z.string().min(1),
  reportCount: Count,
  peopleAffected: Count.nullable(),
});

export const Impact = z.object({
  meta: Meta,
  reports: z.object({
    status: z.enum(["verified", "simulation", "none", "unavailable"]),
    count: Count.nullable(),
  }),
  regions: z.array(z.object({ id: StableId, name: z.string().min(1) })),
  priorities: z.array(Priority),
  facilities: z.array(Facility),
  needs: z.array(Need),
});

export const ApiError = z.object({ code: z.string(), message: z.string() });
