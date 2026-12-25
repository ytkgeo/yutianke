import { pathsToGeoJSON, BASIN_SOURCE_FRAME } from "./map-geometry.js";
import { FIELD_BASINS, atlasPositions, callout, drawRelief, loadBasin } from "./field-basins.js";
export { pathsToGeoJSON, BASIN_SOURCE_FRAME } from "./map-geometry.js";

export const FIELD_SITES = [
  { id: "huslia", label: "Huslia, Alaska", latitude: 65.7, longitude: -156.4, years: "2022, 2023, 2024, 2026", basin: "yukon", anchor: [210, 155], campaigns: "Yukon River (2022, 2023) · Koyukuk River (2024, 2026)" },
  { id: "beaver", label: "Beaver, Alaska", latitude: 66.4, longitude: -147.4, years: "2022, 2023", basin: "yukon", anchor: [580, 165], setting: "Yukon River" },
  { id: "alakanuk", label: "Alakanuk, Alaska", latitude: 62.7, longitude: -164.6, years: "2023", basin: "yukon", anchor: [180, 545], campaigns: "Yukon River (May 2023) · Yukon Delta (September 2023)" },
  { id: "fuyuan", label: "Fuyuan, China", latitude: 48.4, longitude: 134.3, years: "2018", basin: "amur", anchor: [825, 215], setting: "Heilongjiang River" },
  { id: "pingliang", label: "Pingliang, China", latitude: 35.5, longitude: 106.7, years: "2014, 2016", basin: "yellow", anchor: [705, 618], campaigns: "Loess Plateau (2014) · Kongtong Mountain (2016)" },
  { id: "baiyin-jingtai", label: "Baiyin / Jingtai, China", latitude: 37.2, longitude: 104.1, years: "2015", basin: "yellow", anchor: [325, 205], setting: "Jingtai Stone Forest" },
  { id: "linxia", label: "Linxia, China", latitude: 35.6, longitude: 103.2, years: "2015", basin: "yellow", anchor: [185, 550], setting: "Loess Plateau" },
];

export const DEFAULT_ROTATION = [-173, -60, 0];
export const FIELD_VIEWS = {
  pacific: { rotation: DEFAULT_ROTATION, label: "North Pacific", detail: "Select a river or a field site to see the basin map.",
    labels: { yukon: [838, 188], amur: [325, 610], yellow: [145, 206] } },
  alaska: { rotation: [156, -61, 0], label: "Alaska", detail: "Koyukuk River, Yukon River and Yukon Delta",
    labels: { yukon: [780, 240], amur: [270, 535], yellow: [163, 100] } },
  china: { rotation: [-113, -42, 0], label: "China", detail: "Heilongjiang River and the Yellow River basin",
    labels: { yukon: [844, 128], amur: [755, 415], yellow: [236, 553] } },
};

const RAD = Math.PI / 180;
const SPHERE = { type: "Sphere" };

export function normalizeAngle(angle) {
  return ((angle + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
}

export function projectFieldSite(site, rotation, radius, geo = globalThis.d3) {
  const angles = Array.isArray(rotation) ? rotation : [rotation / RAD, 0, 0];
  const coordinates = [site.longitude, site.latitude];
  const rotated = geo.geoRotation(angles)(coordinates);
  const depth = Math.cos(rotated[0] * RAD) * Math.cos(rotated[1] * RAD);
  const point = geo.geoOrthographic().rotate(angles).scale(radius).translate([radius, radius])(coordinates);
  return { x: point[0], y: point[1], depth, visible: depth > 0.02 };
}

export function shouldAnimate(state) {
  return !state.manualPause && !state.hovering && !state.focused && !state.dragging
    && state.inView && !state.documentHidden;
}

export function createFieldGlobe(root) {
  const canvas = root.querySelector("[data-field-globe-canvas]");
  const toggle = root.querySelector("[data-field-globe-toggle]");
  const status = root.querySelector("[data-field-globe-status]");
  const label = root.querySelector("[data-field-globe-label]");
  const detail = root.querySelector("[data-field-globe-detail]");
  const loading = root.querySelector("[data-field-globe-loading]");
  const siteButtons = [...root.querySelectorAll("[data-field-site]")];
  const photoLinks = [...root.querySelectorAll("[data-field-photos]")];
  const viewButtons = [...root.querySelectorAll("[data-field-view]")];
  const dataToggle = root.querySelector("[data-field-morepoc]");
  const dataCount = root.querySelector("[data-field-morepoc-count]");
  const dataKey = root.querySelector("[data-field-morepoc-key]");
  const basinKey = root.querySelector("[data-field-basin-key]");
  const basinTitle = root.querySelector("[data-field-basin-title]");
  const stage = root.querySelector(".field-globe-stage");
  const globeDescription = canvas.getAttribute("aria-label");
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const geo = win.d3;
  const context = canvas.getContext("2d");
  if (!context || !geo?.geoOrthographic || !win.WORLD_LAND) {
    canvas.hidden = true;
    toggle.hidden = true;
    loading.hidden = true;
    [...siteButtons, ...viewButtons].forEach((button) => { button.disabled = true; });
    if (dataToggle) dataToggle.disabled = true;
    label.textContent = "Field locations";
    detail.textContent = "The seven sites and campaign years are listed alongside.";
    return { destroy() {} };
  }

  const land = pathsToGeoJSON(win.WORLD_LAND, geo);
  const basins = pathsToGeoJSON(win.HYDROBASINS_MAP?.background || [], geo, BASIN_SOURCE_FRAME);
  const outlines = new Map();
  for (const [id, basin] of Object.entries(FIELD_BASINS)) {
    const feature = win.HYDROBASINS_MAP?.visited?.find(entry => entry.name === basin.outline);
    if (feature) outlines.set(id, pathsToGeoJSON(feature.paths, geo, BASIN_SOURCE_FRAME));
  }
  const graticule = geo.geoGraticule().step([30, 30])();
  let locations;
  const projection = geo.geoOrthographic().clipAngle(90).precision(0.4);
  const path = geo.geoPath(projection, context);
  const motion = win.matchMedia("(prefers-reduced-motion: reduce)");
  const state = {
    rotation: [...DEFAULT_ROTATION], manualPause: true, hovering: false,
    focused: false, dragging: false, inView: true, documentHidden: doc.hidden,
    activeId: "", view: "pacific", basin: "", map: null, markers: [], labels: [], dataMarkers: [], showMorepoc: false, tween: null,
  };
  const maps = new Map();
  let pending = null;
  let mapError = false;
  let dataError = false;
  let plotLocations = [];
  let size = 0;
  let radius = 0;
  let frame = 0;
  let lastTime = 0;
  let destroyed = false;
  let drag = null;
  let dragged = false;
  let ocean;
  let shade;
  const listeners = [];
  const listen = (target, event, handler, options) => {
    target.addEventListener(event, handler, options);
    listeners.push(() => target.removeEventListener(event, handler, options));
  };
  const invalidate = () => {
    if (!frame && !destroyed) frame = win.requestAnimationFrame(render);
  };

  const syncControls = () => {
    const basin = FIELD_BASINS[state.basin];
    if (basin) canvas.dataset.basin = state.basin;
    else delete canvas.dataset.basin;
    canvas.setAttribute("aria-label", basin ? basin.name + " basin. Select a site from the list, or press Escape for the globe." : globeDescription);
    if (basinKey) {
      basinKey.textContent = basin ? "Modelled drainage" : "River basin";
      basinKey.classList.toggle("drainage", Boolean(basin));
    }
    if (basinTitle) {
      basinTitle.hidden = !basin;
      basinTitle.textContent = basin?.outline || "";
    }
    toggle.hidden = Boolean(basin);
    if (locations) plotLocations = basin ? locations.filter(row => row.basins.has(basin.dataset)) : locations;
    toggle.textContent = state.manualPause ? "Rotate" : "Pause";
    toggle.setAttribute("aria-label", state.manualPause ? "Start globe rotation" : "Pause globe rotation");
    root.dataset.globeState = shouldAnimate(state) ? "rotating" : "paused";
    siteButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.fieldSite === state.activeId)));
    photoLinks.forEach((link) => { link.hidden = link.dataset.fieldPhotos !== state.activeId; });
    viewButtons.forEach((button) => {
      button.hidden = Boolean(basin) && button.dataset.fieldView !== "pacific";
      button.setAttribute("aria-pressed", String(button.dataset.fieldView === state.view));
    });
    if (dataToggle) {
      dataToggle.setAttribute("aria-pressed", String(state.showMorepoc));
      if (!dataToggle.disabled) dataToggle.textContent = state.showMorepoc ? "Hide MOREPOC locations" : "Show MOREPOC locations";
    }
    if (dataCount) {
      dataCount.hidden = !state.showMorepoc && !dataError;
      dataCount.textContent = dataError ? "MOREPOC unavailable. Please try again." :
        plotLocations.length + " reported positions" + (basin ? " in this river system" : " worldwide") + ". Points can overlap.";
    }
    if (dataKey) dataKey.hidden = !state.showMorepoc;
    const site = FIELD_SITES.find((entry) => entry.id === state.activeId);
    const view = FIELD_VIEWS[state.view];
    label.textContent = site?.label || (basin ? (state.basin === "yukon" ? "Alaska" : "China") : view?.label || "Field locations");
    detail.textContent = site ? site.campaigns || site.setting + " · " + site.years
      : basin ? "Select a labelled site to see its field campaigns." : view?.detail || "Choose a site, or drag the globe to explore.";
    if (mapError) detail.textContent += " Basin map unavailable. Showing the globe.";
    const message = label.textContent + ". " + detail.textContent
      + (state.showMorepoc || dataError ? " " + dataCount.textContent : "");
    if (status.textContent !== message) status.textContent = message;
    invalidate();
  };

  const flyTo = (rotation) => {
    const target = [...rotation];
    target[0] = state.rotation[0] + normalizeAngle((target[0] - state.rotation[0]) * RAD) / RAD;
    state.manualPause = true;
    const instant = motion.matches || !state.inView || state.documentHidden;
    state.tween = instant ? null : { from: [...state.rotation], to: target, start: win.performance.now() };
    if (instant) state.rotation = target;
    syncControls();
  };
  const leaveBasin = () => {
    pending = null;
    loading.hidden = true;
    state.basin = "";
    state.map = null;
    state.activeId = "";
    mapError = false;
  };
  const selectBasin = async (id, site = null) => {
    const basin = FIELD_BASINS[id];
    state.manualPause = true;
    state.tween = null;
    mapError = false;
    const selection = { id, site };
    pending = selection;
    if (!maps.has(id)) {
      maps.set(id, loadBasin(basin, geo));
    }
    loading.hidden = false;
    loading.textContent = "Loading " + basin.name + " basin...";
    try {
      const map = await maps.get(id);
      if (pending !== selection || destroyed) return;
      state.map = map;
    } catch {
      maps.delete(id);
      if (pending !== selection || destroyed) return;
      leaveBasin();
      mapError = true;
      state.activeId = site?.id || "";
      state.view = id === "yukon" ? "alaska" : "china";
      flyTo(FIELD_VIEWS[state.view].rotation);
      return;
    }
    pending = null;
    loading.hidden = true;
    state.basin = id;
    state.activeId = site?.id || "";
    state.view = "";
    syncControls();
  };

  const resize = () => {
    const nextSize = Math.max(1, Math.round(canvas.getBoundingClientRect().width));
    const ratio = Math.min(win.devicePixelRatio || 1, 2);
    const pixels = Math.round(nextSize * ratio);
    if (canvas.width === pixels && size === nextSize) return;
    size = nextSize;
    radius = size * 0.37;
    canvas.width = pixels;
    canvas.height = Math.round(pixels * .8);
    context.setTransform(pixels / size, 0, 0, pixels / size, 0, 0);
    projection.scale(radius).translate([size / 2, size * .4]);
    ocean = context.createRadialGradient(size * 0.35, size * 0.3, 0, size / 2, size * .4, radius);
    ocean.addColorStop(0, "#205e69");
    ocean.addColorStop(1, "#12333c");
    shade = context.createLinearGradient(size * 0.2, size * 0.3, size * 0.9, size * 0.65);
    shade.addColorStop(0, "rgba(255,255,255,.04)");
    shade.addColorStop(0.5, "rgba(4,19,25,0)");
    shade.addColorStop(1, "rgba(4,19,25,.6)");
    invalidate();
  };

  function render(time) {
    frame = 0;
    if (destroyed || !size) return;
    const delta = lastTime ? Math.min(64, time - lastTime) : 0;
    lastTime = time;
    if (state.tween && state.inView && !state.documentHidden) {
      const progress = Math.min(1, (time - state.tween.start) / 1000);
      const eased = progress * progress * (3 - 2 * progress);
      state.rotation = state.tween.from.map((angle, i) => angle + (state.tween.to[i] - angle) * eased);
      if (progress === 1) state.tween = null;
    } else if (shouldAnimate(state)) {
      state.rotation[0] = normalizeAngle((state.rotation[0] + delta * 0.0018) * RAD) / RAD;
    }
    context.clearRect(0, 0, size, size);
    const map = state.map;
    if (map) drawRelief(context, map, size);
    else drawGlobe();
    const rotate = geo.geoRotation(state.rotation);
    const position = (lon, lat) => {
      if (map) {
        const [x, y] = map.project([lon, lat]);
        if (x < 0 || x > 1000 || y < 0 || y > 720) return null;
        return [x * size / 1000, (y + 40) * size / 1000];
      }
      const rotated = rotate([lon, lat]);
      if (Math.cos(rotated[0] * RAD) * Math.cos(rotated[1] * RAD) <= 0.02) return null;
      return projection([lon, lat]);
    };
    state.dataMarkers = state.showMorepoc ? plotLocations.flatMap((location) => {
      const point = position(location.lon, location.lat);
      if (!point) return [];
      const [x, y] = point;
      return [{ label: "MOREPOC: " + [...location.basins].join(", ") + " (" + location.lat + "°, " + location.lon + "°)", x, y }];
    }) : [];
    if (!map) drawObservations(2.4);
    state.labels = [];
    const view = FIELD_VIEWS[state.view];
    if (view && !state.tween) {
      for (const [id, shape] of outlines) {
        const basin = FIELD_BASINS[id];
        const center = position(...geo.geoCentroid(shape));
        if (!center) continue;
        const rect = callout(context, size, center, view.labels[id], basin.name);
        state.labels.push({ ...rect, basin: id, label: basin.name });
      }
    }
    state.markers = FIELD_SITES.flatMap((site) => {
      if (map && site.basin !== state.basin) return [];
      const point = position(site.longitude, site.latitude);
      if (!point) return [];
      const [x, y] = point;
      const active = state.activeId === site.id;
      if (map) {
        const rect = callout(context, size, point, site.anchor, site.label.split(",")[0], active);
        state.labels.push({ ...rect, site, label: site.label });
      }
      context.beginPath();
      context.arc(x, y, active ? 10 : map ? 6 : 4, 0, 2 * Math.PI);
      context.fillStyle = active ? "#f8c47e" : "#ce5027";
      context.fill();
      context.strokeStyle = active ? "#763619" : "#fffdf5";
      context.lineWidth = active ? 2.5 : 1.4;
      context.stroke();
      if (active) {
        context.beginPath();
        context.arc(x, y, 3.5, 0, 2 * Math.PI);
        context.fillStyle = "#763619";
        context.fill();
      }
      return [{ site, x, y }];
    });
    if (map) drawObservations(3.2);
    if (!pending) loading.hidden = true;
    root.dataset.globeReady = "true";
    if ((state.tween || shouldAnimate(state)) && state.inView && !state.documentHidden) invalidate();
  }

  function drawObservations(r) {
    context.fillStyle = "#83e3eb";
    context.strokeStyle = "#14333d";
    context.lineWidth = .95;
    for (const { x, y } of state.dataMarkers) {
      context.beginPath();
      context.arc(x, y, r, 0, 2 * Math.PI);
      context.fill();
      context.stroke();
    }
  }

  function drawGlobe() {
    projection.rotate(state.rotation);
    context.beginPath();
    path(SPHERE);
    context.fillStyle = ocean;
    context.fill();
    context.beginPath();
    path(land);
    context.fillStyle = "#c8d2c3";
    context.fill();
    context.strokeStyle = "rgba(227,239,226,.5)";
    context.lineWidth = 0.6;
    context.stroke();
    for (const [geometry, color, width] of [
      [graticule, "rgba(225,239,238,.13)", 0.6],
      [basins, "rgba(23,66,60,.16)", 0.5],
    ]) {
      context.beginPath();
      path(geometry);
      context.strokeStyle = color;
      context.lineWidth = width;
      context.stroke();
    }
    context.beginPath();
    path(SPHERE);
    context.fillStyle = shade;
    context.fill();
    context.strokeStyle = "rgba(208,233,231,.4)";
    context.lineWidth = 1;
    context.stroke();
    for (const shape of outlines.values()) {
      context.beginPath();
      path(shape);
      context.fillStyle = "#ffe0a5";
      context.fill();
      context.strokeStyle = "#994420";
      context.lineWidth = 1.1;
      context.stroke();
    }
  }

  const hitTest = (event) => {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * size / rect.width;
    const y = (event.clientY - rect.top) * size / rect.width;
    const box = state.labels.find(b => x >= b.left && x <= b.left + b.w && y >= b.top && y <= b.top + b.h);
    if (box) return box;
    const nearest = (markers, max) => {
      let hit;
      for (const marker of markers) {
        const d = Math.hypot(marker.x - x, marker.y - y);
        if (d < max) { hit = marker; max = d; }
      }
      return hit;
    };
    const marker = nearest(state.markers, 14);
    const data = nearest(state.dataMarkers, 5);
    return { site: marker?.site, label: data?.label || marker?.site.label };
  };
  if (dataToggle) listen(dataToggle, "click", async () => {
    if (!locations) {
      dataToggle.disabled = true;
      dataToggle.textContent = "Loading MOREPOC...";
      try {
        const response = await win.fetch(new URL("./morepoc/observations.json", import.meta.url));
        if (!response.ok) throw new Error("MOREPOC");
        locations = atlasPositions(await response.json());
        dataError = false;
      } catch {
        dataError = true;
      }
      if (destroyed) return;
      dataToggle.disabled = false;
      if (dataError) { syncControls(); return; }
    }
    state.showMorepoc = !state.showMorepoc;
    syncControls();
  });
  siteButtons.forEach((button) => listen(button, "click", () => {
    const site = FIELD_SITES.find((entry) => entry.id === button.dataset.fieldSite);
    if (!site) return;
    selectBasin(site.basin, site);
    if (stage && win.innerWidth <= 800) stage.scrollIntoView({ block: "nearest" });
  }));
  const showView = (id) => {
    leaveBasin();
    state.view = id;
    flyTo(FIELD_VIEWS[state.view].rotation);
  };
  viewButtons.forEach((button) => listen(button, "click", () => showView(button.dataset.fieldView)));
  listen(toggle, "click", () => {
    state.manualPause = !state.manualPause;
    if (!state.manualPause) {
      leaveBasin();
      state.view = "";
      state.tween = null;
    }
    lastTime = 0;
    syncControls();
  });
  listen(canvas, "pointerenter", () => { state.hovering = true; syncControls(); });
  listen(canvas, "pointerleave", () => { state.hovering = false; canvas.title = ""; syncControls(); });
  listen(canvas, "focus", () => { state.focused = true; syncControls(); });
  listen(canvas, "blur", () => { state.focused = false; syncControls(); });
  listen(canvas, "pointerdown", (event) => {
    if (event.button !== 0) return;
    dragged = false;
    if (state.basin) return;
    leaveBasin();
    drag = { x: event.clientX, yaw: state.rotation[0] };
    state.dragging = true;
    state.manualPause = true;
    if (state.tween) state.view = "";
    state.tween = null;
    canvas.setPointerCapture(event.pointerId);
    syncControls();
  });
  listen(canvas, "pointermove", (event) => {
    if (!drag) {
      const target = hitTest(event);
      canvas.title = target.label || "";
      canvas.style.cursor = target.site || target.basin ? "pointer" : "";
      return;
    }
    const movement = event.clientX - drag.x;
    if (Math.abs(movement) > 4) {
      dragged = true;
      state.activeId = "";
      state.view = "";
      state.rotation[0] = drag.yaw + movement / radius * 50;
      syncControls();
    }
  });
  const endDrag = () => { drag = null; state.dragging = false; syncControls(); };
  listen(canvas, "pointerup", endDrag);
  listen(canvas, "pointercancel", endDrag);
  listen(canvas, "click", (event) => {
    if (dragged) { dragged = false; return; }
    const target = hitTest(event);
    if (target.site) selectBasin(target.site.basin, target.site);
    else if (target.basin) selectBasin(target.basin);
  });
  listen(canvas, "keydown", (event) => {
    if (event.key === "Escape") { showView("pacific"); return; }
    const adjustments = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] };
    if (!adjustments[event.key]) return;
    event.preventDefault();
    leaveBasin();
    state.manualPause = true;
    state.tween = null;
    state.view = "";
    state.rotation[0] += adjustments[event.key][0];
    state.rotation[1] = Math.max(-75, Math.min(75, state.rotation[1] + adjustments[event.key][1]));
    syncControls();
  });
  listen(doc, "visibilitychange", () => { state.documentHidden = doc.hidden; lastTime = 0; syncControls(); });
  listen(motion, "change", () => {
    if (motion.matches) state.manualPause = true;
    if (motion.matches && state.tween) {
      state.rotation = state.tween.to;
      state.tween = null;
    }
    syncControls();
  });
  const resizeObserver = new win.ResizeObserver(resize);
  resizeObserver.observe(canvas);
  const visibilityObserver = new win.IntersectionObserver(([entry]) => {
    state.inView = entry.isIntersecting;
    lastTime = 0;
    syncControls();
  }, { threshold: 0.05 });
  visibilityObserver.observe(canvas);
  resize();
  syncControls();
  return {
    destroy() {
      destroyed = true;
      win.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      listeners.forEach((remove) => remove());
    },
  };
}

if (typeof document === "object") {
  const initialize = () => document.querySelectorAll("[data-field-globe]").forEach(createFieldGlobe);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true });
  else initialize();
}
