import { fmtDepth, fmtMagnitude, fmtTime, isDemo, localDay, magColor, portalUrl } from "./gempa.js";
import { element, link, timeNode } from "./ui.js";

const coordinates = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 4 });

export const INATEWS = "https://inatews.bmkg.go.id/";

function officialBmkg(url) {
  if (!url) return INATEWS;
  const domain = new URL(url).hostname;
  return domain === "bmkg.go.id" || domain.endsWith(".bmkg.go.id") ? url : INATEWS;
}

export function showDetail(container, event, scope) {
  const magnitude = element("strong", "detail-mag", fmtMagnitude(event.magnitude));
  magnitude.style.color = magColor(event.magnitude);
  const title = element("h2", "", event.region);
  const fields = element("dl", "detail-grid");
  for (const [label, value] of [
    ["Waktu kejadian", timeNode(event.occurredAt, scope)],
    ["Kedalaman", fmtDepth(event.depthKm)],
    ["Sumber", event.source],
    ["Lintang", `${coordinates.format(event.latitude)}°`],
    ["Bujur", `${coordinates.format(event.longitude)}°`],
    ["Cakupan", event.inNtt ? "Nusa Tenggara Timur" : "Indonesia"],
  ]) {
    const field = element("div");
    const content = element("dd");
    content.append(value);
    field.append(element("dt", "", label), content);
    fields.append(field);
  }
  const bulletin = event.source === "BMKG" ? event.bulletin : undefined;
  const note = element("div", "detail-note");
  note.append(
    element("strong", "", isDemo() ? "Keterangan sumber · Simulasi" : "Keterangan BMKG"),
    element("p", "", bulletin?.statement ?? "Keterangan BMKG belum tersedia untuk kejadian ini."),
  );
  const actions = element("div", "detail-links");
  const day = localDay(event.occurredAt, scope);
  actions.append(
    link("Lihat kejadian pada tanggal ini di peta", portalUrl("peta/", { scope, from: day, to: day, source: event.source }), "button button-muted"),
    link("Buka kanal resmi BMKG", officialBmkg(bulletin?.url), "button button-muted"),
  );
  container.replaceChildren(magnitude, title, fields, note, actions);
  container.hidden = false;
}
