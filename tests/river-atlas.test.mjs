import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const dir = new URL("../assets/morepoc/", import.meta.url);
const read = name => readFileSync(new URL(name, dir));
const { fields, basins, height, overview } = JSON.parse(read("observations.json"));
const rows = basins.flatMap(b => b.rows);

test("Home hosts the atlas between publications and field photos, with links from other pages", () => {
  const page = name => readFileSync(new URL("../" + name + ".html", import.meta.url), "utf8");
  const home = page("index");
  const sections = home.match(/<section\b[^>]*>/g);
  const atlas = sections.findIndex(tag => tag.includes('id="morepoc"'));
  assert.equal(sections.filter(tag => tag.includes('id="morepoc"')).length, 1);
  assert.match(sections[atlas - 1], /publications-preview/);
  assert.match(sections[atlas + 1], /field-film-section/);
  assert.match(home, /src="assets\/river-atlas\.js/);
  assert.match(home, /href="assets\/river-atlas\.css/);
  assert.doesNotMatch(page("about"), /id="morepoc"|assets\/river-atlas\./);
  for (const name of ["about", "publications", "latest-updates"]) {
    assert.match(page(name), /href="index\.html#morepoc"/);
  }
});

test("MOREPOC v1.1 observation fields and numeric coverage match the published release", () => {
  assert.equal(fields.length, 26);
  assert.equal(fields[0], "bas_id");
  assert.equal(new Set(basins.map(b => b.name)).size, 121);
  assert.equal(rows.length, 3546);
  for (const [key,n] of Object.entries({perc_poc:3053,d13C_poc:3402,D14C_poc:2283,perc_tn:1936,alsi_ratio:299})) {
    assert.equal(rows.filter(r => Number.isFinite(r[fields.indexOf(key)-1])).length,n,key);
  }
  assert.ok(rows.some(r => r[fields.indexOf("conc_spm")-1] === "< 3"));
});

test("positions preserve unlocated, repeated and off-map samples", () => {
  const located = new Set();
  let absent = 0;
  let offMap = 0;
  for (const row of rows) {
    // bas_id is stored on the parent and the final column contains map coordinates.
    assert.equal(row.length,fields.length);
    const lat = row[fields.indexOf("lat")-1], lon = row[fields.indexOf("lon")-1];
    const pos = row.at(-1);
    if (lat == null || lon == null) {
      assert.equal(pos,null);
      absent++;
      continue;
    }
    located.add([lat,lon].join(","));
    assert.ok(pos.length === 5 && pos.every(Number.isFinite));
    assert.ok(pos[2] >= 0 && pos[2] <= 2000 && pos[3] >= 0 && pos[3] <= height);
    assert.ok([0,1].includes(pos[4]));
    if (pos[0] < 0 || pos[0] > 1000 || pos[1] < 0 || pos[1] > 720) offMap++;
  }
  assert.equal(absent,207);
  assert.equal(located.size,852);
  assert.equal(offMap,3);
  const tay = basins.find(b => b.name === "Tay");
  assert.match(tay.note,/reversed/);
  assert.ok(tay.rows[0].at(-1)[1] > 720);
});

test("every system resolves to relief, divide, drainage and an overview", () => {
  const maps = new Set(basins.map(b => b.map));
  assert.deepEqual(new Set(Object.keys(overview)),maps);
  assert.equal(readdirSync(dir).length,3+2*maps.size);
  for (const key of maps) {
    assert.match(key,/^\d+(-\d+)*$/);
    const g = JSON.parse(read(key+".json"));
    assert.ok(g.scale > 0 && Number.isFinite(g.scale));
    assert.match(g.divide,/^M[\d,M Z-]+Z$/);
    assert.equal(g.channels.length,4);
    assert.match(g.channels.join(""),/^M[\d,M -]+$/);
    assert.equal(read(key+".webp").toString("ascii",8,12),"WEBP");
  }
  assert.equal(read("earth.webp").toString("ascii",8,12),"WEBP");
  assert.equal(basins.find(b => b.name === "Tombigbee").map, "70781306");
});

test("every extent has precipitation and temperature maps alongside the default relief", () => {
  const keys = ["earth", ...Object.keys(overview)];
  for (const key of keys) {
    for (const layer of ["precipitation","temperature"]) {
      const path = "layers/" + key + "-" + layer + ".webp";
      assert.equal(read(path).toString("ascii",8,12),"WEBP",path);
    }
  }
});

test("permafrost coverage distinguishes 0% from no data and only lists available map images", () => {
  const {maps,classes} = JSON.parse(read("layers/permafrost.json"));
  const home = readFileSync(new URL("../index.html",import.meta.url),"utf8");
  assert.match(home, /<option value="relief" selected>/);
  assert.match(home, /<option value="permafrost">Permafrost coverage<\/option>/);
  assert.match(home, /10\.5285\/d235665772ec4b558e9a89ac85595e71/);
  assert.deepEqual(classes.map(([name]) => name), ["0%", "Isolated", "Sporadic", "Discontinuous", "Continuous", "No data"]);
  assert.deepEqual(classes.map(([, ,range]) => range), ["", ">0 to <10%", "10 to <50%", "50 to <90%", "90–100%", ""]);
  assert.equal(new Set(classes.map(([,colour]) => colour)).size,classes.length);
  const keys = ["earth", ...Object.keys(overview)];
  assert.ok(maps.includes("earth"));
  assert.equal(maps.length,47);
  assert.equal(basins.filter(b => maps.includes(b.map)).length,48);
  assert.ok(maps.includes(basins.find(b => b.name === "Yukon").map));
  assert.ok(!maps.includes(basins.find(b => b.name === "Amazon").map));
  assert.equal(readdirSync(new URL("layers/",dir)).length,2 + keys.length*2 + maps.length);
  for (const key of maps) {
    assert.ok(keys.includes(key));
    assert.equal(read("layers/"+key+"-permafrost.webp").toString("ascii",8,12),"WEBP");
  }
});

test("MOSAIC v2.0 archive positions preserve distinct coordinates, core counts and bulk TOC ranges", () => {
  const {sites,maps} = JSON.parse(read("layers/mosaic.json"));
  assert.equal(sites.length,20290);
  assert.equal(new Set(sites.map(([lat,lon]) => lat+","+lon)).size,sites.length);
  const sum = i => sites.reduce((n,site) => n+site[i],0);
  assert.equal(sum(2),20851);
  assert.equal(sum(3),39487);
  assert.equal(sum(4),31232);
  for (const [lat,lon,cores,samples,n,min,max,x,y] of sites) {
    assert.ok(Math.abs(lat)<=90 && Math.abs(lon)<=180 && cores>0 && samples>=0);
    assert.ok(n ? Number.isFinite(min) && min>=0 && max>=min && max<=100 : min===null && max===null);
    assert.ok(x>=0 && x<=2000 && y>=0 && y<=height);
  }
  assert.deepEqual(Object.keys(maps).sort(),Object.keys(overview).sort());
  for (const positions of Object.values(maps)) {
    for (const [i,x,y] of positions) assert.ok(sites[i] && x>=0 && x<=1000 && y>=0 && y<=720);
  }
});

test("MOSAIC sediment TOC Δ¹⁴C uses measured samples only, grouped by position", () => {
  const {sites,radiocarbon} = JSON.parse(read("layers/mosaic.json"));
  const bins = [0,0,0,0,0];
  let samples = 0;
  for (const [index,{median,n}] of Object.entries(radiocarbon)) {
    assert.ok(Number.isFinite(median));
    assert.ok(Number.isInteger(n) && n > 0 && n <= sites[index][3]);
    samples += n;
    bins[[-700,-400,-200,0].filter(t => median >= t).length]++;
  }
  assert.equal(samples,2344);
  assert.equal(Object.keys(radiocarbon).length,1518);
  assert.deepEqual(bins,[58,292,741,415,12]);
  const at = (a,b) => radiocarbon[sites.findIndex(([lat,lon]) => lat === a && lon === b)];
  assert.deepEqual(at(74.67,172.39),{median:-512.93,n:9});
  assert.equal(at(2,-140),undefined);
});
