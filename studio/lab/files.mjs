// Streaming RGB export. PNG and PDF share an identical lossless filtered pixel stream.
import { check } from "./layout.mjs";
const utf8 = new TextEncoder();
const encode = (s) => utf8.encode(s);
const n32 = (v) => Uint8Array.of(v >>> 24, v >>> 16, v >>> 8, v);
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
  return i >>> 0;
});
function pngChunk(name, payload = new Uint8Array(0)) {
  const type = encode(name);
  let crc = -1;
  for (const data of [type, payload])
    for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 255] ^ (crc >>> 8);
  return [n32(payload.length), type, payload, n32((crc ^ -1) >>> 0)];
}
const concat = (parts) => {
  const result = new Uint8Array(parts.reduce((n, t) => n + t.byteLength, 0));
  let i = 0;
  for (const p of parts) {
    result.set(p, i);
    i += p.length;
  }
  return result;
};
function asPDF(p, profile, compressed) {
  const [w, h] = p.pixels;
  const mm = (n) => ((n * 72) / 25.4).toFixed(7);
  const [pw, ph] = p.page.map(mm),
    [iw, ih] = p.image.map(mm),
    [x, y] = p.margin.map(mm);
  const pieces = [],
    offsets = [0];
  let pos = 0;
  function append(block) {
    if (typeof block === "string") block = encode(block);
    pieces.push(block);
    pos += block.size ?? block.byteLength;
  }
  function object(...items) {
    offsets.push(pos);
    append(offsets.length - 1 + " 0 obj\n");
    for (const item of items) append(item);
    append("\nendobj\n");
  }
  append("%PDF-1.7\n%");
  append(new Uint8Array([226, 227, 207, 211, 10]));
  object("<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>");
  object("<< /Type /Pages /Count 1 /Kids [3 0 R] >>");
  object(
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " +
      pw +
      " " +
      ph +
      "] /Resources << /XObject << /Art 6 0 R >> >> /Contents 4 0 R >>",
  );
  const matrix = "q\n" + [iw, 0, 0, ih, x, y].join(" ") + " cm\n/Art Do\nQ\n";
  object("<< /Length " + matrix.length + " >>\nstream\n" + matrix + "endstream");
  object(
    "<< /N 3 /Alternate /DeviceRGB /Length " + profile.length + " >>\nstream\n",
    profile,
    "\nendstream",
  );
  object(
    "<< /Type /XObject /Subtype /Image /Width " +
      w +
      " /Height " +
      h +
      " /BitsPerComponent 8 /ColorSpace [/ICCBased 5 0 R] /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /Columns " +
      w +
      " /BitsPerComponent 8 >> /Length " +
      compressed.size +
      " >>\nstream\n",
    compressed,
    "\nendstream",
  );
  const start = pos;
  append("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
  offsets.slice(1).forEach((val) => append(String(val).padStart(10, "0") + " 00000 n \n"));
  append("trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF\n");
  return new Blob(pieces, { type: "application/pdf" });
}
function tiffHeader(p, profile) {
  const [w, h] = p.pixels;
  // Classic uncompressed TIFF. This application's maximum image is below the 4 GiB limit.
  const tags = [
    [256, 4, w],
    [257, 4, h],
    [258, 3, [8, 8, 8]],
    [259, 3, 1],
    [262, 3, 2],
    [273, 4, 0],
    [274, 3, 1],
    [277, 3, 3],
    [278, 4, h],
    [279, 4, w * h * 3],
    [282, 5, p.ppi],
    [283, 5, p.ppi],
    [284, 3, 1],
    [296, 3, 2],
    [34675, 7, profile],
  ];
  let extra = 10 + tags.length * 12 + 4;
  const out = new Uint8Array(extra + 6 + 16 + profile.length),
    v = new DataView(out.buffer);
  const short = (pos, val) => v.setUint16(pos, val, true),
    word = (pos, val) => v.setUint32(pos, val, true);
  out.set([73, 73, 42, 0, 8, 0, 0, 0]);
  short(8, tags.length);
  tags.forEach(([tag, t, value], i) => {
    const a = 10 + i * 12;
    short(a, tag);
    short(a + 2, t);
    word(a + 4, value.length ?? 1);
    if (tag === 273) word(a + 8, out.length);
    else if (t === 7) {
      word(a + 8, extra);
      out.set(value, extra);
      extra += value.length;
    } else if (t === 5) {
      word(a + 8, extra);
      word(extra, value);
      word(extra + 4, 1);
      extra += 8;
    } else if (Array.isArray(value)) {
      word(a + 8, extra);
      for (const n of value) {
        short(extra, n);
        extra += 2;
      }
    } else word(a + 8, value);
  });
  return out;
}
export async function exporter(plan, profile) {
  const [w, h] = plan.pixels,
    ppm = Math.round(plan.ppi / 0.0254);
  const icc = new Uint8Array(
    await new Response(
      new Blob([profile]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  );
  const pkg = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    ...pngChunk("IHDR", concat([n32(w), n32(h), Uint8Array.of(8, 2, 0, 0, 0)])),
    ...pngChunk("iCCP", concat([encode("sRGB\0\0"), icc])),
    ...pngChunk("pHYs", concat([n32(ppm), n32(ppm), Uint8Array.of(1)])),
  ];
  const tiff = plan.tiff ? [tiffHeader(plan, profile)] : null;
  const compressed = new CompressionStream("deflate");
  const writer = compressed.writable.getWriter(),
    reader = compressed.readable.getReader();
  const chunks = [];
  let count = 0,
    pack = [],
    bytes = 0;
  function flush() {
    if (!bytes) return;
    const data = concat(pack);
    // Blobs can be file-backed by the browser. Retain only headers and blob handles.
    const [size, key, payload, crc] = pngChunk("IDAT", data);
    const blob = new Blob([payload]);
    pkg.push(size, key, blob, crc);
    if (plan.pdf) chunks.push(blob);
    pack = [];
    bytes = 0;
  }
  const consume = (async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pack.push(value);
      bytes += value.length;
      if (bytes >= 1024 * 1024) flush();
    }
    flush();
  })();
  return {
    async push(rgb) {
      const stride = w * 3,
        lines = rgb.length / stride;
      check(Number.isInteger(lines) && count + lines <= h, "출력 행을 확인하세요.");
      count += lines;
      if (tiff) tiff.push(new Blob([rgb]));
      const raw = new Uint8Array(rgb.length + lines);
      let d = 0,
        i = 0;
      for (let y = 0; y < lines; y++) {
        raw[d++] = 1;
        for (let j = 0; j < 3; j++) raw[d++] = rgb[i++];
        const stop = (y + 1) * stride;
        for (; i < stop; i++) raw[d++] = rgb[i] - rgb[i - 3];
      }
      await writer.write(raw);
    },
    async close() {
      check(count === h, "출력 행이 부족합니다.");
      await writer.close();
      await consume;
      pkg.push(...pngChunk("IEND"));
      const files = { png: new Blob(pkg, { type: "image/png" }) };
      if (plan.pdf) files.pdf = asPDF(plan, profile, new Blob(chunks));
      if (tiff) files.tif = new Blob(tiff, { type: "image/tiff" });
      return files;
    },
  };
}
