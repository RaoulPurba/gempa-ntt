import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { fmtDepth, fmtMagnitude, fmtTime, INDONESIA_BOUNDS, magColor, NTT_BOUNDS, SCOPE_LABEL } from "./gempa.js";
import { element, eventUrl, link, select } from "./ui.js";

const COARSE_POINTER = matchMedia("(pointer: coarse)");
const TILE_PROVIDER = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

function popup(event, scope) {
  const content = element("div", "map-popup");
  content.append(
    element("strong", "", event.region),
    element("p", "", `${fmtMagnitude(event.magnitude)} · ${fmtDepth(event.depthKm)} · ${event.source}`),
    element("p", "", fmtTime(event.occurredAt, scope)),
    link("Detail kejadian", eventUrl(event, scope)),
  );
  return content;
}

export function createMap({ onViewportChange, compact = false } = {}) {
  const root = select("[data-map]");
  const map = L.map(root, {
    attributionControl: false,
    minZoom: 3, maxZoom: 12, zoomSnap: 1, scrollWheelZoom: false,
    doubleClickZoom: !compact, dragging: !compact || !COARSE_POINTER.matches,
  });
  L.control.attribution({ prefix: false }).addTo(map);
  const tiles = L.tileLayer(TILE_PROVIDER, {
    className: "base-map-tiles",
    maxZoom: 12,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  const warning = select("[data-tile-warning]");
  let tileFailed = false;
  tiles.on("loading", () => { tileFailed = false; });
  tiles.on("tileerror", () => {
    tileFailed = true;
    warning.hidden = false;
  });
  tiles.on("load", () => { warning.hidden = !tileFailed; });

  const layer = L.layerGroup().addTo(map);
  const caption = select("[data-map-caption]");
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  let scope;
  let visiblePopup;
  let pending;
  const observer = new ResizeObserver(() => map.invalidateSize({ pan: false, debounceMoveend: true }));
  observer.observe(root);
  function viewport() {
    const bounds = map.getBounds();
    return {
      bbox: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
        .map((value, index) => Number(Math.max(index % 2 ? -90 : -180, Math.min(index % 2 ? 90 : 180, value)).toFixed(5))),
      zoom: map.getZoom(),
    };
  }
  if (onViewportChange) {
    map.on("moveend", () => {
      clearTimeout(pending);
      pending = setTimeout(() => onViewportChange(viewport()), 150);
    });
  }

  return {
    viewport,
    setScope(next) {
      if (scope === next) return;
      scope = next;
      caption.textContent = `Wilayah ${SCOPE_LABEL[scope]}`;
      visiblePopup?.remove();
      map.fitBounds(next === "ntt" ? NTT_BOUNDS : INDONESIA_BOUNDS, {
        animate: false,
        padding: [18, 18],
      });
      clearTimeout(pending);
    },
    render(points, clusters) {
      layer.clearLayers();
      for (const event of points) {
        const icon = element("span", "map-dot");
        icon.style.setProperty("--dot", magColor(event.magnitude));
        const size = Math.max(11, Math.min(23, 7 + event.magnitude * 2.4));
        const marker = L.marker([event.latitude, event.longitude], {
          icon: L.divIcon({ className: "quake-marker", html: icon, iconSize: [size, size] }),
          title: `${fmtMagnitude(event.magnitude)} · ${event.region}`, keyboard: true,
        }).bindPopup(popup(event, scope)).addTo(layer);
        marker.getElement().setAttribute("aria-label", `${fmtMagnitude(event.magnitude)} · ${event.region}`);
      }
      for (const cluster of clusters) {
        const size = 30 + Math.min(26, Math.sqrt(cluster.count) * 2);
        const title = `${cluster.count} kejadian. Perbesar area`;
        const marker = L.marker(cluster.center, {
          icon: L.divIcon({ className: "map-cluster", html: element("span", "", cluster.count), iconSize: [size, size] }),
          title,
        }).on("click", () => map.setView(cluster.center, Math.min(map.getZoom() + 2, 12))).addTo(layer);
        marker.getElement().setAttribute("aria-label", title);
      }
    },
    focus(event) {
      root.scrollIntoView({ block: "center", behavior: media.matches ? "instant" : "smooth" });
      root.focus({ preventScroll: true });
      map.setView([event.latitude, event.longitude], Math.max(8, map.getZoom()), { animate: false });
      visiblePopup = L.popup().setLatLng([event.latitude, event.longitude]).setContent(popup(event, scope)).openOn(map);
    },
  };
}
