import { raster } from "./raster.mjs";
import { texture } from "./texture.mjs";
import { exporter } from "./files.mjs";
import { applyDetails } from "./detail.mjs";

export function prepare(source, plan) {
  const { lookup, report } = texture(source, plan);
  return { read: raster(source, plan, lookup), report };
}
export async function printImage(source, plan, profile, progress = () => {}, patches = []) {
  progress({ phase: "prepare", fraction: 0 });
  const { read, report } = prepare(source, plan);
  const [w, h] = plan.pixels;
  const output = await exporter(plan, profile);
  const measured = new Map();
  const lines = Math.max(32, Math.floor((36 * 1024 * 1024) / (w * 3)));
  for (let j = 0; j < plan.rows; j++) {
    const end = plan.ys[j + 1];
    for (let y = plan.ys[j]; y < end; y += lines) {
      const y2 = Math.min(end, y + lines),
        data = new Uint8Array((y2 - y) * w * 3);
      for (let c = 0; c < plan.cols; c++) {
        const index = j * plan.cols + c,
          tile = plan.tiles[index];
        const [x, , r] = tile.core,
          [x0, t, x1, b] = tile.region;
        const region = [x0, Math.max(t, y - 24), x1, Math.min(b, y2 + 24)];
        const box = [x, y, r, y2];
        const chunk = await applyDetails(read(box, region), box, patches, measured);
        const width = (r - x) * 3;
        for (let row = 0; row < y2 - y; row++)
          data.set(chunk.subarray(row * width, (row + 1) * width), (row * w + x) * 3);
        progress({
          phase: "sample",
          tile: index + 1,
          total: plan.count,
          fraction: (y + (0.72 * (y2 - y) * (c + 1)) / plan.cols) / h,
        });
      }
      const rows = Math.min(96, Math.ceil(2e6 / (w * 3)));
      progress({ phase: "pack", fraction: (y + (y2 - y) * 0.72) / h });
      for (let s = 0; s < y2 - y; s += rows)
        await output.push(data.subarray(s * w * 3, Math.min(s + rows, y2 - y) * w * 3));
      progress({ phase: "pack", fraction: y2 / h });
    }
  }
  return { files: await output.close(), report, measured };
}
