import { writeFileSync } from "node:fs";
import { z } from "zod";
import {
  ApiError, Earthquake, EarthquakeDetail, EarthquakePage, FilterQuery, Impact,
  MapResult, Meta, Overview, Statistics,
} from "../src/lib/schema.js";
import { demoResponse } from "../src/lib/demo.js";

const filterDescriptions = {
  scope: "NTT memakai kalender WITA (UTC+08:00). Indonesia memakai WIB (UTC+07:00).",
  from: "Tanggal awal inklusif menurut cakupan. Default 29 hari sebelum tanggal akhir.",
  to: "Tanggal akhir inklusif menurut cakupan. Default hari ini.",
  minMagnitude: "Batas bawah magnitudo inklusif.",
  source: "Sumber kejadian.",
  q: "Cari potongan nama wilayah tanpa membedakan kapital.",
};

function asSchema(schema) {
  const { $schema, ...definition } = z.toJSONSchema(schema, { target: "draft-2020-12" });
  return definition;
}

const queryParam = (name, schema, description, required = false) => ({
  name, in: "query", description, required, schema,
});
const filterParams = Object.entries(asSchema(FilterQuery).properties)
  .map(([name, schema]) => queryParam(name, schema, filterDescriptions[name]));
const dateParams = filterParams.filter(({ name }) => name === "from" || name === "to");
const period = { from: "2026-02-26", to: "2026-03-27" };
const defaults = { scope: "ntt", ...period };

function example(resource, params = {}) {
  return demoResponse(resource, { ...defaults, ...params });
}

function json(schema, value) {
  return {
    description: "Respons sukses",
    content: {
      "application/json": {
        schema: { $ref: `#/components/schemas/${schema}` },
        examples: { simulasi: { summary: "Data sintetis untuk contoh kontrak", value } },
      },
    },
  };
}

const error = (description) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } },
});

function read(operationId, summary, description, parameters, success, failures = {}) {
  return {
    get: {
      operationId, summary, description, parameters,
      responses: {
        200: success, 400: error("Filter tidak valid."),
        503: error("Sumber data sementara tidak tersedia."),
        ...failures,
      },
    },
  };
}

const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Gempa NTT Public Data API",
    version: "1.0.0",
    description: [
      "Kontrak frontend untuk data publik baca-saja. Katalog utama dan rekap Gold memakai meta.dataset=verified.",
      "Seluruh contoh dokumen merupakan simulasi. Respons sukses dengan hasil kosong dibedakan dari data parsial dan HTTP 503.",
      "Waktu kejadian dan waktu pembaruan selalu RFC 3339 dalam UTC dengan akhiran Z. Kedalaman tanpa data memakai null.",
      "ID kejadian stabil lintas endpoint. Prefix bmkg-feed- dicadangkan untuk feed cadangan frontend.",
    ].join(" "),
  },
  servers: [{ url: "/api/v1" }],
  paths: {
    "/overview": read(
      "getOverview", "Ringkasan kejadian",
      "Metrik meliputi seluruh hasil filter. recent diurutkan terbaru dahulu, maksimum 10.",
      filterParams, json("Overview", example("overview")),
    ),
    "/earthquakes": read(
      "listEarthquakes", "Katalog historis",
      "Urutkan occurredAt menurun dan id menaik sebagai penentu jika tanggal sama. total adalah hitungan tanpa paginasi. Halaman di luar hasil mengembalikan items kosong dan nomor halaman yang diminta.",
      [
        ...filterParams,
        queryParam("page", { type: "integer", minimum: 1, default: 1 }, "Nomor halaman."),
        queryParam("pageSize", { type: "integer", minimum: 1, maximum: 100, default: 12 }, "Jumlah rekaman dalam halaman."),
      ],
      json("EarthquakePage", example("catalog", { page: 1, pageSize: 3 })),
    ),
    "/earthquakes/{id}": read(
      "getEarthquake", "Detail kejadian",
      "Keterangan resmi BMKG hanya diberikan bila sumber kejadian adalah BMKG dan keterangannya tersedia.",
      [{ name: "id", in: "path", required: true, schema: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$" } }],
      json("EarthquakeDetail", example("detail", { id: "demo-001" })),
      { 404: error("Kejadian tidak ditemukan.") },
    ),
    "/earthquakes/map": read(
      "getEarthquakeMap", "Episentrum dan kelompok kejadian",
      "Data dibatasi viewport dan cakupan. Pada zoom di bawah 8, kelompokkan titik yang berdekatan. recent berisi maksimal 50 kejadian terbaru di viewport, termasuk kejadian di dalam kelompok. total meliputi seluruh titik asli di viewport.",
      [
        ...filterParams,
        queryParam("bbox", { type: "string", example: "118.9,-11.2,125.3,-8" }, "West,south,east,north dalam WGS84, dipisahkan koma.", true),
        queryParam("zoom", { type: "integer", minimum: 3, maximum: 12 }, "Tingkat zoom peta.", true),
      ],
      json("MapResult", example("map", { bbox: [122.9, -8.4, 123.31, -8], zoom: 9 })),
    ),
    "/earthquakes/statistics": read(
      "getEarthquakeStatistics", "Tren dan sampel magnitudo/kedalaman",
      "Gunakan interval harian hingga 31 hari, mingguan hingga 180 hari, dan bulanan untuk rentang berikutnya. Sertakan interval tanpa kejadian. samples berisi maksimal 250 kejadian terbaru, tanpa mengubah hitungan tren.",
      filterParams, json("Statistics", example("statistics", { from: "2026-03-25" })),
    ),
    "/earthquakes/export": read(
      "exportEarthquakes", "Unduh seluruh hasil filter",
      "Ekspor UTF-8 berformat CSV, dengan pelolosan pemisah, tanda kutip, baris baru, dan awalan formula pada bidang teks. Gunakan UTC dan titik desimal. Header: dataset,id,waktu_utc,lintang,bujur,magnitudo,kedalaman_km,wilayah,sumber. Ekspor publik memakai dataset TERVERIFIKASI.",
      filterParams, {
        description: "Seluruh hasil sesuai filter dan pengurutan katalog, tanpa paginasi.",
        content: { "text/csv": { schema: { type: "string" } } },
      },
    ),
    "/impact": read(
      "getImpact", "Prioritas wilayah dan laporan lapangan",
      "Khusus NTT. regions adalah daftar kabupaten/kota yang tersedia untuk filter. Gunakan verified untuk agregat laporan terverifikasi, none dengan hitungan 0 untuk hasil kosong yang dikonfirmasi, dan unavailable dengan hitungan null bila sumber laporan belum dapat diperiksa. Gunakan simulation hanya pada skenario uji. Skor prioritas adalah hasil Gold, sedangkan jumlah penduduk merupakan konteks. Akses dan kebutuhan adalah agregat, tanpa identitas pelapor.",
      [
        ...dateParams,
        queryParam("regionId", { type: "string", maxLength: 128 }, "ID kabupaten/kota opsional dari daftar regions."),
      ],
      json("Impact", example("impact", { regionId: "5371" })),
    ),
  },
  components: {
    schemas: Object.fromEntries(Object.entries({
      ApiError, Meta, Earthquake, EarthquakePage, EarthquakeDetail, MapResult, Impact, Overview, Statistics,
    }).map(([name, schema]) => [name, asSchema(schema)])),
  },
};

writeFileSync(new URL("openapi.json", import.meta.url), JSON.stringify(openapi, null, 2) + "\n");
