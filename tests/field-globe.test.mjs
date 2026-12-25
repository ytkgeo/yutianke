import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { FIELD_SITES, BASIN_SOURCE_FRAME, pathsToGeoJSON, projectFieldSite, createFieldGlobe } from "../assets/field-globe.js";
import { createFlatProjection, morepocLocations } from "../assets/map-geometry.js";
import { FIELD_BASINS, atlasPositions, basinProjection } from "../assets/field-basins.js";

const sandbox = { window: {} };
vm.createContext(sandbox);
for (const file of ["vendor/d3-array-3.2.4.min.js", "vendor/d3-geo-3.1.1.min.js", "world-land.js", "hydrobasins-map.js", "morepoc-sites.js"]) {
  vm.runInContext(readFileSync(new URL("../assets/" + file, import.meta.url), "utf8"), sandbox);
}
const geo = sandbox.d3;
const atlas = JSON.parse(readFileSync(new URL("../assets/morepoc/observations.json", import.meta.url)));

test("field sites match the campaign index and map to just three study basins", () => {
  const page = readFileSync(new URL("../latest-updates.html", import.meta.url), "utf8");
  const campaigns = page.split('id="field-work-list"')[1].split('</section>')[0];
  assert.equal(FIELD_SITES.length, 7);
  assert.deepEqual(new Set(FIELD_SITES.map(site => site.basin)), new Set(Object.keys(FIELD_BASINS)));
  for (const site of FIELD_SITES) {
    const town = site.label.split(/[, ]/)[0];
    const dates = [...campaigns.matchAll(/<small>([^<]+)<\/small>/g)]
      .filter(([, text]) => text.includes(town)).map(([, text]) => text.match(/20\d\d/)[0]);
    assert.equal([...new Set(dates)].sort().join(", "), site.years, town);
    assert.ok(page.split('data-field-site="' + site.id + '"')[1].split('</button>')[0].includes(site.years));
  }
});

test("map photo links lead to captioned site photos or the general field gallery", () => {
  const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const page = read("latest-updates.html").split('id="field-sites"')[1].split("</section>")[0];
  const about = read("about.html");
  assert.match(page, /href="about\.html#field-me"/);
  assert.ok(about.includes('id="field-me"'));
  const links = [...page.matchAll(/href="([^"#]+)#([^"]+)" data-field-photos="([^"]+)"/g)];
  assert.deepEqual(links.map(match => match[3]).sort(), ["alakanuk", "beaver", "huslia"]);
  for (const [, file, anchor, id] of links) {
    assert.ok(FIELD_SITES.some(site => site.id === id));
    const target = read(file).split('id="' + anchor + '"')[1];
    assert.ok(target, anchor);
    if (file === "field-atlas.html") {
      assert.equal(anchor, id);
      assert.ok(target.split("</section>")[0].includes("<img "));
    } else {
      assert.ok(target.split(">")[0].includes('data-photo-site="' + id + '"'));
      const photos = about.split('data-photo-site="' + id + '"').slice(1);
      for (const photo of photos) {
        const caption = photo.split("<figcaption>")[1].split("</figcaption>")[0];
        assert.ok(caption.toLowerCase().includes(id), caption);
      }
    }
  }
});

test("relief panels align with the atlas and retain distinct reported positions", () => {
  const positions = atlasPositions(atlas);
  assert.equal(positions.length, 852);
  for (const [id, basin] of Object.entries(FIELD_BASINS)) {
    const source = atlas.basins.find(b => b.name === basin.dataset);
    assert.equal(source.map, basin.map);
    const local = positions.filter(point => point.basins.has(basin.dataset));
    assert.equal(local.length, { yukon: 4, amur: 18, yellow: 12 }[id]);
    const { scale } = JSON.parse(readFileSync(new URL("../assets/morepoc/" + basin.map + ".json", import.meta.url)));
    const project = basinProjection(basin, scale, geo);
    for (const row of source.rows) {
      const point = row.at(-1);
      if (!point) continue;
      const [x, y] = project([row[atlas.fields.indexOf("lon") - 1], row[atlas.fields.indexOf("lat") - 1]]);
      assert.ok(Math.hypot(point[0] - x, point[1] - y) < .01, id);
    }
    for (const site of FIELD_SITES.filter(s => s.basin === id)) {
      const [x, y] = project([site.longitude, site.latitude]);
      assert.ok(x >= 0 && x <= 1000 && y >= 0 && y <= 720, site.id);
    }
  }
});

test("the flat map splits dateline polygons and retains northern land", () => {
  const projection = createFlatProjection(geo);
  const point = projection([-144, 60]);
  assert.ok(Math.abs(point[0] - 100) < 1e-8);
  assert.ok(Math.abs(point[1] - 103.3333333333) < 1e-8);
  const geometry = pathsToGeoJSON(["M995 210L5 210L5 270L995 270Z"], geo);
  const flatPath = geo.geoPath(projection)(geometry);
  assert.equal((flatPath.match(/M/g) || []).length, 2);
  const land = pathsToGeoJSON(sandbox.window.WORLD_LAND, geo);
  for (const location of [[-42, 75], [-150, 65], [-110, 65], [100, 70]]) {
    assert.ok(geo.geoContains(land, location));
  }
  assert.equal(geo.geoContains(land, [-135, 80]), false);
});

test("MOREPOC uses the existing geocoded groups without inventing coordinates", () => {
  const sites = morepocLocations(sandbox.window.MOREPOC_FIELDS, sandbox.window.MOREPOC_SITES);
  assert.equal(sites.length, sandbox.window.MOREPOC_META.siteSummaries);
  assert.equal(sites.reduce((sum, site) => sum + site.n, 0), sandbox.window.MOREPOC_META.coordinateEntries);
  assert.equal(morepocLocations([], [{ lat: null, lon: 0 }, { lat: 100, lon: 0 }]).length, 0);
});

test("the padded basin frame and full-height coastline frame decode to the same location", () => {
  // The same 60 N, 144 W point in the two existing source coordinate systems.
  const land = pathsToGeoJSON(["M100 90L110 90L110 100Z"], geo);
  const basin = pathsToGeoJSON(["M100 103.33333333333333L110 103.33333333333333L110 112.5925925925926Z"], geo, BASIN_SOURCE_FRAME);
  const findPoint = (geometry) => geometry.geometries[0].coordinates[0].find(([lon]) => Math.abs(lon + 144) < 1e-10);
  const landPoint = findPoint(land);
  const basinPoint = findPoint(basin);
  assert.ok(Math.abs(landPoint[1] - 60) < 1e-10);
  assert.ok(Math.abs(basinPoint[1] - landPoint[1]) < 1e-10);
  for (const rotation of [[155, -38, 0], [-113, -42, 0]]) {
    const project = geo.geoOrthographic().rotate(rotation);
    const a = project(landPoint);
    const b = project(basinPoint);
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-8);
  }
});

test("coastline polygons cover land, rather than their spherical complements", () => {
  const land = pathsToGeoJSON(sandbox.window.WORLD_LAND, geo);
  assert.equal(land.geometries.length, 126);
  assert.ok(geo.geoArea(land) > 3 && geo.geoArea(land) < 4);
  for (const polygon of land.geometries) assert.ok(geo.geoArea(polygon) < 2 * Math.PI);
});

test("interior field sites align with the decoded Yukon, Amur, and Yellow River catchments", () => {
  const associations = [
    ["Yukon River Basin", ["huslia", "beaver"]],
    ["Heilongjiang-Amur Basin", ["fuyuan"]],
    ["Yellow River Basin", ["pingliang", "baiyin-jingtai", "linxia"]],
  ];
  // Coastal delta markers need not lie inside the simplified display polygons.
  for (const [name, ids] of associations) {
    const basin = sandbox.window.HYDROBASINS_MAP.visited.find((entry) => entry.name === name);
    const geometry = pathsToGeoJSON(basin.paths, geo, BASIN_SOURCE_FRAME);
    for (const id of ids) {
      const site = FIELD_SITES.find((entry) => entry.id === id);
      assert.ok(geo.geoContains(geometry, [site.longitude, site.latitude]), id + " must lie in " + name);
    }
  }
});

test("a dateline-crossing polygon stays small and disappears on the far side", () => {
  const polygon = pathsToGeoJSON(["M995 210L5 210L5 270L995 270Z"], geo);
  assert.ok(geo.geoArea(polygon) < 0.03);
  const projection = geo.geoOrthographic().scale(200).rotate([180, -10, 0]);
  const path = geo.geoPath(projection);
  assert.ok(path.area(polygon) > 100 && path.area(polygon) < 2000);
  projection.rotate([0, 0, 0]);
  assert.equal(path.area(polygon), 0);
});

test("each site can be centered on the tilted globe and its antipode is hidden", () => {
  for (const site of FIELD_SITES) {
    const rotation = [-site.longitude, -site.latitude, 0];
    const point = projectFieldSite(site, rotation, 200, geo);
    assert.ok(point.visible);
    assert.ok(Math.abs(point.x - 200) < 1e-8 && Math.abs(point.y - 200) < 1e-8);
    const opposite = { longitude: site.longitude + 180, latitude: -site.latitude };
    assert.equal(projectFieldSite(opposite, rotation, 200, geo).visible, false);
  }
});

test("paused and hidden globes stop scheduling frames; rotation does not resize the canvas", async () => {
  const element = () => ({
    dataset: {}, hidden: false, listeners: new Map(),
    addEventListener(event, handler) { this.listeners.set(event, handler); },
    removeEventListener(event) { this.listeners.delete(event); },
    attributes: {},
    getAttribute(name) { return this.attributes[name]; },
    setAttribute(name, value) { this.attributes[name] = value; },
  });
  let dataDots = 0;
  const context = new Proxy({}, { get(target, name) {
    if (name === "arc") return (...args) => { if (args[2] === 2.4) dataDots++; };
    if (name.startsWith("create")) return () => ({ addColorStop() {} });
    return target[name] ?? (() => {});
  } });
  let width = 400;
  let backingWrites = 0;
  const canvas = Object.assign(element(), {
    getContext: () => context,
    getBoundingClientRect: () => ({ width, height: width, left: 0, top: 0 }),
  });
  for (const name of ["width", "height"]) {
    let value = 0;
    Object.defineProperty(canvas, name, { get: () => value, set(next) { value = next; backingWrites++; } });
  }
  const frames = new Map();
  let nextFrame = 0;
  let time = 0;
  let resize;
  let visibilityTarget;
  const motion = Object.assign(element(), { matches: true });
  const doc = Object.assign(element(), { hidden: false });
  const win = {
    d3: geo, WORLD_LAND: sandbox.window.WORLD_LAND, devicePixelRatio: 3,
    fetch: async () => ({ ok: true, json: async () => atlas }),
    matchMedia: () => motion, performance: { now: () => time },
    requestAnimationFrame(callback) { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); },
    ResizeObserver: class { constructor(callback) { resize = callback; } observe() {} disconnect() {} },
    IntersectionObserver: class { observe(target) { visibilityTarget = target; } disconnect() {} },
  };
  doc.defaultView = win;
  const toggle = element();
  const dataToggle = element();
  const nodes = {
    "[data-field-globe-canvas]": canvas, "[data-field-globe-toggle]": toggle,
    "[data-field-globe-status]": element(), "[data-field-globe-label]": element(),
    "[data-field-globe-detail]": element(), "[data-field-globe-loading]": element(),
    "[data-field-morepoc]": dataToggle, "[data-field-morepoc-count]": element(), "[data-field-morepoc-key]": element(),
  };
  const root = Object.assign(element(), { ownerDocument: doc, querySelector: (key) => nodes[key], querySelectorAll: () => [] });
  const globe = createFieldGlobe(root);
  assert.equal(visibilityTarget, canvas);
  const advance = () => {
    time += 16;
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach((callback) => callback(time));
  };
  advance();
  assert.equal(frames.size, 0);
  assert.equal(backingWrites, 2);
  assert.equal(dataToggle.attributes["aria-pressed"], "false");
  assert.equal(dataDots, 0);
  await dataToggle.listeners.get("click")();
  advance();
  assert.equal(dataToggle.attributes["aria-pressed"], "true");
  assert.ok(dataDots > 0);
  assert.equal(frames.size, 0);
  await dataToggle.listeners.get("click")();
  dataDots = 0;
  advance();
  assert.equal(dataDots, 0);
  toggle.listeners.get("click")();
  for (let i = 0; i < 5; i++) advance();
  assert.equal(frames.size, 1);
  assert.equal(backingWrites, 2);
  width = 450;
  resize();
  advance();
  assert.equal(backingWrites, 4);
  doc.hidden = true;
  doc.listeners.get("visibilitychange")();
  advance();
  assert.equal(frames.size, 0);
  toggle.listeners.get("click")();
  motion.matches = false;
  motion.listeners.get("change")();
  assert.equal(toggle.textContent, "Rotate");
  doc.hidden = false;
  doc.listeners.get("visibilitychange")();
  advance();
  assert.equal(frames.size, 0);
  globe.destroy();
  assert.equal(toggle.listeners.size, 0);
});
