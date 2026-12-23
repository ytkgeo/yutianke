const root = document.querySelector("#morepoc");
const $ = selector => root.querySelector(selector);
const asset = file => new URL("./morepoc/" + file, import.meta.url).href;
async function read(file) {
  const response = await fetch(asset(file));
  if (!response.ok) throw new Error(file);
  return response.json();
}
const metrics = {
  perc_poc: ["POC content", "wt %", [0.5, 1, 2, 5]],
  conc_poc: ["POC concentration", "mg/L", [0.5, 1, 3, 10]],
  conc_spm: ["Suspended matter", "mg/L", [10, 50, 200, 1000]],
  d13C_poc: ["δ¹³C of POC", "‰", [-30, -27, -25, -23]],
  D14C_poc: ["Δ¹⁴C of POC", "‰", [-700, -400, -200, 0]],
  F14C: ["Fraction modern", "Fm", [0.3, 0.6, 0.8, 1]],
  cn_ratio: ["C / N", "mass ratio", [5, 8, 12, 20]],
  age_14C: ["Radiocarbon age", "yr BP", [500, 2000, 5000, 10000]],
  perc_tn: ["Nitrogen content", "wt %", [0.05, 0.1, 0.25, 0.5]],
  alsi_ratio: ["Al / Si", "mass ratio", [0.1, 0.2, 0.3, 0.4]]
};
const fieldRivers = {Yukon: "", Changjiang: "Yangtze", Huanghe: "Yellow", Zhujiang: "Pearl", Heilongjiang: "Amur"};
const colours = ["#fff1ab", "#ffc445", "#f47932", "#c33746", "#782753", "#86959d"];
const metric = $(".atlas-metric");
const stage = $(".atlas-stage");
const plane = $(".atlas-plane");
const terrain = $(".atlas-terrain");
const pins = $(".atlas-pins");
const hint = $(".atlas-hint");
const choices = $(".atlas-choices");
const mapStatus = $(".atlas-map-status");
const river = $(".atlas-river");
const locationMenu = $(".atlas-position");
const find = $("#atlas-search");
const table = $(".atlas-table");
const zoomButtons = $(".atlas-zoom").children;
const switches = $(".atlas-switch").children;
const count = n => n.toLocaleString("en-US");
const records = n => count(n) + (n === 1 ? " record" : " records");
const unique = values => [...new Set(values.filter(Boolean))];
const normalized = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const coord = r => r.lat + "°, " + r.lon + "°";
const intervals = breaks => ["< " + breaks[0], ...breaks.slice(1).map((b,i) => breaks[i] + " to <" + b), "≥ " + breaks.at(-1)];
const inFrame = ({point:p}) => p && p[0] >= 0 && p[0] <= 1000 && p[1] >= 0 && p[1] <= 720;
const element = (type, cls, text) => {
  const el = document.createElement(type);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
};
const button = (text, action, cls) => {
  const el = element("button", cls, text);
  el.type = "button";
  el.onclick = action;
  return el;
};

let db, basin, rows, geometry, fieldsOnly = false, page = 0;
let zoom = 1, tx = 0, ty = 0, drag;
let markers = [];
let regions = new Map();
let results = [];
function stats(data) {
  const numbers = data.map(r => r[metric.value]).filter(Number.isFinite).sort((a, b) => a - b);
  const n = numbers.length;
  const median = n ? (numbers[(n - 1) >> 1] + numbers[n >> 1]) / 2 : null;
  const limits = metrics[metric.value][2];
  const bin = value => limits.filter(t => value >= t).length;
  const bins = [0, 0, 0, 0, 0];
  for (const number of numbers) bins[bin(number)]++;
  const value = n ? Number(median.toPrecision(4)).toString() : "No numeric data";
  return { n, bins, value, colour: colours[n ? bin(median) : 5] };
}
function legend() {
  const [label, unit, breaks] = metrics[metric.value];
  const key = $(".atlas-key");
  const title = element("strong", "", "Median " + label + " (" + unit + ")");
  const scale = element("div", "atlas-bins");
  const names = [...intervals(breaks), "No value"];
  names.forEach((name, i) => {
    const tick = element("span", "", name);
    tick.style.setProperty("--colour", colours[i]);
    scale.append(tick);
  });
  const description = basin
    ? "One dot per reported position. Blue lines show modelled drainage. Select a dot to filter records."
    : "Dots locate river systems, not samples. Larger dots indicate more records. Select a dot to open the drainage map.";
  key.replaceChildren(title, scale, element("p", "", description));
}

// The image and vector layers use the same projection and extent. Keep pins at
// screen size when zooming so close positions can be separated.
function drawBase(geo) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  regions.clear();
  svg.setAttribute("viewBox", geo ? "0 0 1000 720" : "0 0 2000 " + db.height);
  svg.setAttribute("aria-hidden", "true");
  const path = (d, stroke, width, opacity) => {
    const p = document.createElementNS(ns, "path");
    for (const [key, value] of Object.entries({d, stroke, "stroke-width":width, opacity})) p.setAttribute(key, value);
    svg.append(p);
  };
  if (geo) {
    path(geo.divide, "#fffceb", 4, .92);
    path(geo.divide, "#294f43", 1.6, .96);
    geo.channels.forEach((d,i) => path(d, ["#397d92","#1c7497","#126496","#064679"][i], [.82,1.35,2.1,3.4][i], [.67,.84,.95,1][i]));
  } else {
    path(db.grid, "#d3e8ee", 1.25, .24);
    for (const [key,[divide, channels]] of Object.entries(db.overview)) {
      const group = document.createElementNS(ns, "g");
      for (const d of [divide, channels]) {
        const layer = document.createElementNS(ns, "path");
        layer.setAttribute("d",d);
        group.append(layer);
      }
      regions.set(key,group);
      svg.append(group);
    }
    showRegions();
  }
  terrain.append(svg);
}

function showRegions() {
  if (basin) return;
  const active = new Set(results.map(b => b.map));
  for (const [key,group] of regions) {
    group.style.display = active.has(key) ? "" : "none";
    group.classList.toggle("highlight", results.length <= 5);
  }
}

async function loadMap() {
  const target = basin;
  geometry = null;
  terrain.replaceChildren();
  stage.classList.toggle("is-local", !!target);
  plane.style.aspectRatio = target ? "1000/720" : "2000/" + db.height;
  $(".atlas-compass").hidden = !target;
  mapStatus.hidden = false;
  mapStatus.textContent = "Loading relief…";
  const image = new Image();
  image.alt = target ? "Shaded relief and modelled drainage: " + (target.context || target.name) : "World relief, Equal Earth projection";
  image.src = asset((target?.map || "earth") + ".webp");
  try {
    const [geo] = await Promise.all([target ? read(target.map + ".json") : null, image.decode()]);
    if (basin !== target) return;
    geometry = geo;
    terrain.replaceChildren(image);
    drawBase(geo);
    mapStatus.hidden = true;
    positionMap();
  } catch {
    if (basin !== target) return;
    mapStatus.replaceChildren("Map unavailable. ", button("Retry", loadMap));
  }
}

function positionMap() {
  const w = plane.clientWidth, h = plane.clientHeight;
  if (!w || !h) return;
  const clamp = (delta, bound) => Math.min(bound, Math.max(-bound, delta));
  tx = clamp(tx, Math.max(0, (w * zoom - stage.clientWidth) / 2));
  ty = clamp(ty, Math.max(0, (h * zoom - stage.clientHeight) / 2));
  terrain.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + zoom + ")";
  stage.classList.toggle("is-zoomed", zoom > 1);
  zoomButtons[0].disabled = zoom >= 16;
  zoomButtons[1].disabled = zoom <= 1;
  const scale = $(".atlas-scale");
  scale.hidden = !geometry;
  if (geometry) {
    const km = geometry.scale / zoom / w;
    const max = Math.min(108, w * .24) * km;
    const base = 10 ** Math.floor(Math.log10(max));
    const length = [5, 2, 1].find(x => x * base <= max) * base;
    scale.style.width = length / km + "px";
    scale.textContent = length < 1 ? Math.round(length * 1000) + " m" : length + " km";
  }
  const boxes = [];
  for (const m of markers) {
    m.left = ((m.x - .5) * zoom + .5) * w + tx;
    m.top = ((m.y - .5) * zoom + .5) * h + ty;
    m.el.style.left = m.left + "px";
    m.el.style.top = m.top + "px";
    m.caption.hidden = true;
    boxes.push([m.left-8, m.top-8, m.left+8, m.top+8]);
  }
  // Annotate a few rivers only where text won't obscure another sampling point.
  const named = new Set();
  for (const m of markers) {
    if (!m.label || named.has(m.label) || w * zoom < 470 && !basin) continue;
    const length = m.label.length * 7.1 + 7;
    for (const dx of [13, -13-length]) {
      const x = m.left + dx, y = m.top - 9;
      if (x < 6 || x + length > w-6 || y < 4 || y + 18 > h-8) continue;
      if (boxes.some(([l,t,r,b]) => x < r && x + length > l && y < b && y + 18 > t)) continue;
      boxes.push([x, y, x + length, y + 18]);
      named.add(m.label);
      m.caption.style.left = "calc(50% + " + dx + "px)";
      m.caption.hidden = false;
      break;
    }
  }
}
function reset() {
  zoom = 1;
  tx = ty = 0;
  hint.hidden = true;
  positionMap();
}
function zoomBy(factor) {
  const next = Math.min(16, Math.max(1, zoom * factor));
  tx *= next / zoom;
  ty *= next / zoom;
  zoom = next;
  hint.hidden = true;
  positionMap();
}
zoomButtons[0].onclick = () => zoomBy(2);
zoomButtons[1].onclick = () => zoomBy(.5);
zoomButtons[2].onclick = reset;
stage.onpointerdown = e => {
  if (zoom === 1 || e.target.closest("button")) return;
  stage.setPointerCapture(e.pointerId);
  drag = [e.clientX - tx, e.clientY - ty];
};
stage.onpointermove = e => {
  if (!drag) return;
  tx = e.clientX - drag[0];
  ty = e.clientY - drag[1];
  positionMap();
};
stage.onlostpointercapture = () => drag = null;
stage.onkeydown = e => {
  if (zoom <= 1 || !e.key.startsWith("Arrow")) return;
  e.preventDefault();
  tx += ({ArrowRight:-70, ArrowLeft:70})[e.key] || 0;
  ty += ({ArrowDown:-70, ArrowUp:70})[e.key] || 0;
  positionMap();
};
new ResizeObserver(positionMap).observe(plane);

// Let visitors disambiguate close points without displacing any coordinates.
function choose(marker) {
  const nearby = markers.filter(m => Math.hypot(marker.left - m.left, marker.top - m.top) < 14);
  if (nearby.length < 2) return marker.action();
  choices.querySelector("h4").textContent = basin ? "Nearby sampling positions" : "Nearby river systems";
  const items = nearby.map(m => {
    const option = button(m.title, () => {
      choices.close();
      m.action();
    });
    option.style.setProperty("--colour", m.colour);
    return option;
  });
  choices.querySelector("div").replaceChildren(...items);
  hint.hidden = true;
  choices.showModal();
  choices.scrollTop = 0;
}

function mark(x, y, data, name, label, action, active) {
  const {n, value, colour} = stats(data);
  const title = name + " · " + records(data.length) + " · " + value + (n ? " " + metrics[metric.value][1] + " (n=" + n + ")" : "");
  const el = button(null, () => choose(marker), "atlas-dot");
  el.setAttribute("aria-label", title);
  el.tabIndex = -1; // The parallel list and position select include even obscured dots.
  el.classList.toggle("selected", !!active);
  el.style.setProperty("--colour", colour);
  el.style.setProperty("--size", (basin ? 10 : 7) + Math.min(13, 1.9 * Math.log2(data.length)) + "px");
  const caption = element("span", "", label);
  el.append(caption);
  el.onpointerenter = () => {
    hint.textContent = title;
    hint.hidden = false;
  };
  el.onpointerleave = showSelection;
  const marker = {x, y, el, caption, label, title, colour, active, action};
  markers.push(marker);
  return el;
}
function showSelection() {
  const selected = markers.find(m => m.active);
  hint.hidden = !selected;
  if (selected) hint.textContent = selected.title;
}
function plot() {
  showSelection();
  pins.replaceChildren(...markers.map(m => m.el));
  positionMap();
  legend();
  page = 0;
  table.querySelector("summary").textContent = "Browse " + records(rows.length);
  if (table.open) renderPage();
}

// Search returns whole river systems; narrow the sample selection inside a map.
function world() {
  const q = normalized(find.value);
  const list = $(".atlas-list");
  results = db.basins.filter(b => (!fieldsOnly || b.name in fieldRivers) && b.search.includes(q));
  showRegions();
  rows = results.flatMap(b => b.rows);
  $(".atlas-matches").textContent = results.length + " systems · " + records(rows.length);
  list.replaceChildren();
  markers = [];
  for (const b of results) {
    const open = () => selectBasin(b);
    const name = fieldRivers[b.name] ? b.name + " (" + fieldRivers[b.name] + ")" : b.name;
    const [x,y] = b.center;
    const label = results.length <= 8 || ["Amazon","Yukon","Congo","Mississippi","Lena","Changjiang","Zambezi","Paraná","Mekong","Ganges"].includes(b.name);
    const dot = mark(x/2000, y/db.height, b.rows, name, label ? b.name : "", open);
    const item = button(null, open);
    item.style.setProperty("--colour", dot.style.getPropertyValue("--colour"));
    item.append(element("span","",name), element("small","",count(b.rows.length)));
    const highlight = on => {
      dot.classList.toggle("selected",on);
      regions.get(b.map)?.classList.toggle("highlight", on || results.length <= 5);
    };
    dot.addEventListener("pointerenter", () => highlight(true));
    dot.addEventListener("pointerleave", () => highlight(false));
    item.onfocus = item.onpointerenter = () => highlight(true);
    item.onblur = item.onpointerleave = () => highlight(false);
    list.append(item);
  }
  if (!results.length) list.append(element("p", "", "No matching river systems. Try another name or clear the search."));
  plot();
}

function locatorMap(target) {
  const locator = element("div","atlas-locator");
  locator.style.backgroundImage = "url(" + asset("earth.webp") + ")";
  const pin = element("span");
  pin.style.left = target[0] / 20 + "%";
  pin.style.top = target[1] / db.height * 100 + "%";
  locator.append(pin);
  return locator;
}

function selectBasin(next) {
  const previous = basin;
  basin = next;
  $(".atlas-index").hidden = !!basin;
  $(".atlas-detail").hidden = !basin;
  $(".atlas-back").hidden = !basin;
  const heading = $(".atlas-bar h3");
  heading.textContent = basin?.name || "World";
  loadMap();
  reset();
  if (basin) {
    const context = $(".atlas-context");
    const locator = locatorMap(basin.center);
    const text = element("div");
    const places = unique(basin.rows.map(r => r.country));
    const countries = places.filter(place => !places.some(other => other.startsWith(place + ", ")));
    text.append(element("strong","",basin.context || "Modelled drainage"),
      element("span","",countries.join(" · ")));
    context.replaceChildren(locator, text);
    const names = unique(basin.rows.map(r => r.riv_id)).sort();
    river.replaceChildren(new Option("All sampled rivers", ""), ...names.map(n => new Option(n, n)));
    river.disabled = names.length <= 1;
    updatePositions();
  } else {
    world();
    if (previous) {
      const row = [...$(".atlas-list").children].find(el => el.firstChild.textContent.startsWith(previous.name));
      if (row) $(".atlas-list").scrollTop = row.offsetTop - $(".atlas-list").offsetTop;
    }
  }
  if (next || previous) {
    heading.focus({preventScroll:true});
    $(".atlas-frame").scrollIntoView({block:"start", behavior:"instant"});
  }
}
function selectedRiver() {
  return basin.rows.filter(r => !river.value || river.value === r.riv_id);
}

function updatePositions() {
  const data = selectedRiver();
  const positions = new Map();
  for (const row of data) {
    const key = row.point ? coord(row) : "No coordinates";
    if (!positions.has(key)) positions.set(key, []);
    positions.get(key).push(row);
  }
  locationMenu.replaceChildren(new Option("All positions (" + data.length + ")", ""));
  for (const [key, group] of positions) {
    const r = group[0];
    const note = !r.point ? "" : !inFrame(r) ? " · off map" : !r.point[4] ? " · outside divide" : "";
    locationMenu.add(new Option(key + " (" + group.length + ")" + note, key));
  }
  detail();
}

function detail() {
  const data = selectedRiver();
  const positions = new Map();
  const selected = locationMenu.value;
  rows = [];
  markers = [];
  for (const r of data) {
    const key = r.point ? coord(r) : "No coordinates";
    if (!selected || selected === key) rows.push(r);
    if (!inFrame(r)) continue;
    if (!positions.has(key)) positions.set(key, []);
    positions.get(key).push(r);
  }
  for (const [key, group] of positions) {
    const [x,y] = group[0].point;
    const name = unique(group.map(r => r.riv_id)).join(" / ");
    const dot = mark(x/1000, y/720, group, name + " · " + key, name, () => {
      locationMenu.value = selected === key ? "" : key;
      detail();
    }, selected === key);
    dot.classList.toggle("dim", !!selected && selected !== key);
  }
  const summary = $(".atlas-summary");
  const stat = stats(rows);
  const [label,unit] = metrics[metric.value];
  const caption = element("span","",records(rows.length) + " · " + stat.n + " numeric");
  const value = element("strong","",stat.value);
  if (stat.n) value.append(element("small","", " " + unit));
  summary.replaceChildren(caption, value, element("span","", "Median " + label));
  if (stat.n) {
    const bars = element("div","atlas-bars");
    const names = intervals(metrics[metric.value][2]);
    stat.bins.forEach((n,i) => {
      const bar = element("span", "", n || "");
      bar.title = names[i] + " " + unit + " in this bin: " + n;
      bar.style.setProperty("--colour", colours[i]);
      bar.style.setProperty("--height", 34 * n / Math.max(...stat.bins) + "px");
      bars.append(bar);
    });
    summary.append(bars, element("small","", "Records by colour interval"));
  }
  if (selected) summary.append(button("Clear position", () => { locationMenu.value = ""; detail(); }));
  const absent = rows.filter(r => !r.point).length;
  const outside = rows.filter(r => r.point && !inFrame(r)).length;
  const beyond = rows.filter(r => inFrame(r) && !r.point[4]).length;
  const notes = $(".atlas-notes");
  const counts = [positions.size + " mapped position" + (positions.size === 1 ? "" : "s") + " for this river selection."];
  if (absent) counts.push(records(absent) + " without coordinates.");
  if (outside) counts.push(records(outside) + " outside the local map.");
  if (beyond) counts.push(records(beyond) + " outside the modelled divide.");
  notes.replaceChildren(element("p","",counts.join(" ")));
  if (basin.note) notes.append(element("p","",basin.note));
  if (outside) {
    const r = rows.find(r => r.point && !inFrame(r));
    const inset = locatorMap(r.point.slice(2,4));
    inset.classList.add("atlas-reported");
    notes.append(element("p", "", "As published: " + coord(r)), inset);
  }
  plot();
}

const tableFields = ["riv_id","time_y","lat","lon","perc_poc","conc_poc","d13C_poc","D14C_poc","ref"];
const columnNames = {
  riv_id:"Sampled river", time_y:"Year", lat:"Lat °", lon:"Lon °", perc_poc:"POC wt %", conc_poc:"POC mg/L",
  d13C_poc:"δ¹³C ‰", D14C_poc:"Δ¹⁴C ‰", ref:"Reference", bas_id:"System", conc_spm:"SPM mg/L", age_14C:"Age yr BP"
};
const [csv, previous, next] = $(".atlas-paging").querySelectorAll("button");
const pageSize = 10;
function renderPage() {
  const start = page * pageSize;
  const end = Math.min(start + pageSize, rows.length);
  $(".atlas-paging span").textContent = (rows.length ? count(start+1) + "–" + count(end) : 0) + " of " + count(rows.length);
  previous.disabled = !page;
  next.disabled = end >= rows.length;
  csv.disabled = !rows.length;
  const fields = [...tableFields, ...db.fields.filter(f => !tableFields.includes(f))];
  const header = element("tr");
  for (const f of fields) {
    const th = element("th", "", columnNames[f] || f);
    th.title = f;
    header.append(th);
  }
  const body = element("tbody");
  for (const r of rows.slice(start,end)) {
    const tr = element("tr");
    for (const f of fields) tr.append(element("td","",r[f] ?? "—"));
    body.append(tr);
  }
  const head = element("thead");
  head.append(header);
  $(".atlas-scroll table").replaceChildren(head,body);
}
function exportData() {
  const quote = v => {
    if (typeof v !== "string") return v ?? "";
    // Guard spreadsheet applications against formula-like text fields.
    return '"' + v.replace(/^[=+@-]/, "'$&").replaceAll('"','""') + '"';
  };
  const lines = rows.map(r => db.fields.map(f => quote(r[f])).join(","));
  const blob = new Blob([[db.fields.join(","), ...lines].join("\r\n")], {type:"text/csv;charset=utf-8"});
  const link = element("a");
  link.href = URL.createObjectURL(blob);
  link.download = "MOREPOC-v1.1-" + (basin?.name || "world") + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function start(data) {
  db = data;
  for (const b of db.basins) {
    b.rows = b.rows.map(row => {
      const record = {point:row.at(-1), bas_id:b.name};
      for (let i = 1; i < db.fields.length; i++) record[db.fields[i]] = row[i-1];
      return record;
    });
    b.search = normalized([b.name, fieldRivers[b.name], ...unique(b.rows.flatMap(r => [r.riv_id, r.country, r.cont]))].join(" "));
  }
  db.basins.sort((a,b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name));
  for (const [id,[name,unit]] of Object.entries(metrics)) metric.add(new Option(name + " (" + unit + ")", id));
  $(".atlas-status").hidden = true;
  $(".atlas-app").hidden = false;
  $(".atlas-back").onclick = () => selectBasin(null);
  metric.onchange = () => basin ? detail() : world();
  river.onchange = () => {reset(); updatePositions();};
  locationMenu.onchange = () => {reset(); detail();};
  find.oninput = () => {reset(); world();};
  Array.from(switches).forEach((el,i) => el.onclick = () => {
    fieldsOnly = i === 1;
    for (const item of switches) item.setAttribute("aria-pressed", item === el);
    find.value = "";
    reset();
    world();
  });
  table.ontoggle = () => {if (table.open) renderPage();};
  previous.onclick = () => {page--; renderPage();};
  next.onclick = () => {page++; renderPage();};
  csv.onclick = exportData;
  selectBasin(null);
}

async function init() {
  try {
    start(await read("observations.json"));
  } catch (error) {
    console.error(error);
    $(".atlas-status").replaceChildren("The atlas could not load. ", button("Retry", init));
  }
}
const observer = new IntersectionObserver(entries => {
  if (!entries.some(entry => entry.isIntersecting)) return;
  observer.disconnect();
  init();
}, {rootMargin:"600px"});
observer.observe(root);
