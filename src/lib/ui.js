import {
  fmtDepth, fmtMagnitude, fmtNumber, fmtTime, isDemo, magColor, portalUrl, readFilters,
} from "./gempa.js";

export const select = (selector, root = document) => root.querySelector(selector);
export const selectAll = (selector, root = document) => [...root.querySelectorAll(selector)];

export function element(tag, className = "", content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

export function link(title, href, className) {
  const anchor = element("a", className, title);
  anchor.href = href;
  return anchor;
}

export function eventUrl(event, scope) {
  return portalUrl("kejadian/", { id: event.id, scope });
}

export function magnitudeBadge(magnitude) {
  const badge = element("span", "mag", fmtMagnitude(magnitude));
  badge.style.setProperty("--mag", magColor(magnitude));
  return badge;
}

export function timeNode(time, scope) {
  const node = element("time", "", fmtTime(time, scope));
  node.dateTime = time;
  return node;
}

export function status(name = "main") {
  const root = select(`[data-status="${name}"]`);
  const message = select("[data-message]", root);
  const retry = select("[data-retry]", root);
  const loading = message.textContent;
  return {
    set(state, text = loading, retryAction) {
      root.dataset.state = state;
      message.textContent = text;
      retry.hidden = !retryAction;
      retry.onclick = retryAction || null;
    },
    data(meta, scope, emptyMessage) {
      const source = [meta.sourceLabel, meta.updatedAt ? `Diperbarui ${fmtTime(meta.updatedAt, scope)}` : "Waktu pembaruan tidak tersedia"];
      if (meta.coverage === "recent") source.push("Cakupan terbatas pada kejadian terbaru BMKG");
      if (meta.partial) source.push("Data parsial");
      if (emptyMessage) source.push(emptyMessage);
      this.set(meta.partial || meta.coverage === "recent" ? "partial" : emptyMessage ? "empty" : "ready", source.join(" · "));
    },
  };
}

function pushParams(params) {
  const query = new URLSearchParams(params);
  if (isDemo()) query.set("mode", "demo");
  const target = location.pathname + (query.size ? `?${query}` : "") + location.hash;
  if (target !== location.pathname + location.search + location.hash) history.pushState(null, "", target);
}

export function bindFilters(form, change, { impact = false } = {}) {
  const from = form.elements.from;
  const to = form.elements.to;
  let selected;

  function update() {
    const raw = new URLSearchParams(location.search);
    if (impact) raw.set("scope", "ntt");
    const active = readFilters(raw);
    selected = impact ? { from: active.from, to: active.to, ...(raw.get("regionId") ? { regionId: raw.get("regionId") } : {}) } : active;
    for (const control of form.elements) {
      if (typeof control?.name !== "string" || !control.name) continue;
      const key = control.name;
      const value = selected[key] ?? "";
      if (key === "minMagnitude") {
        select("[data-custom-mag]", control)?.remove();
        if (value !== "" && ![...control.options].some((option) => Number(option.value) === value && option.value)) {
          const option = new Option(fmtMagnitude(value) + " ke atas", value);
          option.dataset.customMag = "";
          control.add(option);
        }
      }
      if (key !== "regionId" || [...control.options].some((option) => option.value === value)) control.value = value;
    }
    from.setCustomValidity("");
    const page = Number(raw.get("page"));
    change(selected, Number.isSafeInteger(page) && page > 0 ? page : 1);
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    from.setCustomValidity(from.value > to.value ? "Tanggal awal harus sebelum atau sama dengan tanggal akhir." : "");
    if (!form.reportValidity()) return;
    const params = Object.fromEntries([...new FormData(form)].filter(([, value]) => value !== ""));
    pushParams(params);
    update();
  });
  from.addEventListener("input", () => from.setCustomValidity(""));
  to.addEventListener("input", () => from.setCustomValidity(""));
  select("[data-reset]", form).addEventListener("click", () => {
    pushParams({});
    update();
  });
  addEventListener("popstate", update);
  update();
  return {
    setPage(page) {
      pushParams({ ...selected, ...(page > 1 ? { page } : {}) });
      update();
    },
  };
}

export function bindScope(change) {
  const root = select("[data-scope]");
  function update() {
    const filters = readFilters(new URLSearchParams(location.search));
    for (const button of selectAll("button", root)) button.setAttribute("aria-pressed", String(button.value === filters.scope));
    change(filters);
  }
  root.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (button && button.getAttribute("aria-pressed") !== "true") {
      pushParams({ scope: button.value });
      update();
    }
  });
  addEventListener("popstate", update);
  update();
}

export function tableRows(container, rows, emptyText, columns) {
  if (!rows.length) {
    const row = element("tr");
    const cell = element("td", "table-empty", emptyText);
    cell.colSpan = columns;
    row.append(cell);
    container.replaceChildren(row);
    return;
  }
  container.replaceChildren(...rows.map((values) => {
    const row = element("tr");
    for (const value of values) {
      const cell = element("td");
      cell.append(value ?? "—");
      row.append(cell);
    }
    return row;
  }));
}

export function renderEvents(events, scope, { focus, emptyText = "Tidak ada kejadian yang cocok dengan filter." } = {}) {
  const body = select("[data-event-rows]");
  const values = events.map((event) => {
    const row = [
      link(event.region, eventUrl(event, scope)), timeNode(event.occurredAt, scope),
      magnitudeBadge(event.magnitude), fmtDepth(event.depthKm), element("span", "source-name", event.source),
    ];
    if (focus) {
      const button = element("button", "button button-muted button-small", "Fokus");
      button.type = "button";
      button.setAttribute("aria-label", `Fokuskan peta ke ${event.region}`);
      button.addEventListener("click", () => focus(event));
      row.push(button);
    }
    return row;
  });
  tableRows(body, values, emptyText, focus ? 6 : 5);
}

export function downloadFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = link("Unduh", url);
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
