// Match each atlas panel's Lambert azimuthal equal-area origin and metre offsets.
// The field coordinates are independent of the MOREPOC observation rows.
export const FIELD_BASINS = {
  yukon: {
    name: "Yukon", outline: "Yukon River Basin", dataset: "Yukon",
    map: "80176904", origin: [-146.835417, 63.964583], offset: [15747.44, 36974.44],
  },
  amur: {
    name: "Amur", outline: "Heilongjiang-Amur Basin", dataset: "Heilongjiang",
    map: "40017702", origin: [124.325, 48.822917], offset: [-52213.36, 3281.25],
  },
  yellow: {
    name: "Yellow River", outline: "Yellow River Basin", dataset: "Huanghe",
    map: "40417973", origin: [107.54375, 36.997917], offset: [-19074.63, 6834.81],
  },
};

export function basinProjection(basin, scale, geo) {
  const [lon, lat] = basin.origin;
  const [east, north] = basin.offset;
  return geo.geoAzimuthalEqualArea().rotate([-lon, -lat]).scale(6371008.8 / scale)
    .translate([500 - east / scale, 360 + north / scale]);
}

// Atlas rows omit the basin name (the first field), stored on their parent instead.
export function atlasPositions({ fields, basins }) {
  const latIndex = fields.indexOf("lat") - 1;
  const lonIndex = fields.indexOf("lon") - 1;
  const positions = new Map();
  for (const { name, rows } of basins) {
    for (const row of rows) {
      const lat = row[latIndex], lon = row[lonIndex];
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      const key = lat + "," + lon;
      if (!positions.has(key)) positions.set(key, { lat, lon, basins: new Set() });
      positions.get(key).basins.add(name);
    }
  }
  return [...positions.values()];
}

export async function loadBasin(basin, geo) {
  const base = new URL("./morepoc/" + basin.map, import.meta.url);
  const relief = new Image();
  relief.src = base + ".webp";
  const [response] = await Promise.all([fetch(base + ".json"), relief.decode()]);
  if (!response.ok) throw new Error(basin.name);
  const { scale, divide, channels } = await response.json();
  return {
    relief, scale, project: basinProjection(basin, scale, geo),
    divide: new Path2D(divide), channels: channels.map(d => new Path2D(d)),
  };
}

export function drawRelief(ctx, map, size) {
  ctx.save();
  ctx.scale(size / 1000, size / 1000);
  ctx.translate(0, 40);
  ctx.drawImage(map.relief, 0, 0, 1000, 720);
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#fffceb";
  ctx.lineWidth = 5;
  ctx.stroke(map.divide);
  ctx.strokeStyle = "#294f43";
  ctx.lineWidth = 2;
  ctx.stroke(map.divide);
  map.channels.forEach((d, i) => {
    ctx.lineWidth = [1.1, 1.9, 3, 4.8][i];
    ctx.strokeStyle = ["#5190a3", "#237d9b", "#126496", "#064679"][i];
    ctx.stroke(d);
  });
  ctx.restore();

  const length = 500000 / map.scale * size / 1000;
  const y = size * .718;
  ctx.strokeStyle = ctx.fillStyle = "#102f38";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(16, y - 5);
  ctx.lineTo(16, y);
  ctx.lineTo(16 + length, y);
  ctx.lineTo(16 + length, y - 5);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.font = "bold " + (size > 450 ? 12 : 10) + "px sans-serif";
  ctx.fillText("500 km", 16 + length / 2, y - 8);
}

// Label positions are in the 1000 x 800 display frame, never the site coordinates.
export function callout(ctx, size, point, anchor, name, active = false) {
  const font = Math.max(12, Math.min(16, size * .033));
  ctx.font = "600 " + font + "px sans-serif";
  ctx.textAlign = "center";
  const w = ctx.measureText(name).width + 16;
  const h = font + 10;
  const cx = Math.max(w / 2 + 5, Math.min(size - w / 2 - 5, anchor[0] * size / 1000));
  const cy = anchor[1] * size / 1000;
  const left = cx - w / 2, top = cy - h / 2;
  ctx.beginPath();
  ctx.moveTo(...point);
  ctx.lineTo(cx, cy);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255,255,255,.85)";
  ctx.stroke();
  ctx.lineWidth = 1.35;
  ctx.strokeStyle = "#0c333c";
  ctx.stroke();
  ctx.fillStyle = active ? "#f8c47e" : "#0b333d";
  ctx.fillRect(left, top, w, h);
  ctx.strokeStyle = active ? "#7b3920" : "#a2c3c4";
  ctx.lineWidth = 1;
  ctx.strokeRect(left, top, w, h);
  ctx.fillStyle = active ? "#102b30" : "#fffdf5";
  ctx.fillText(name, cx, cy + font * .34);
  return { left, top, w, h };
}
