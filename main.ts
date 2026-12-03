// news-image-20261203 — "The Thursday Globe", 3 December 2026.
//
// The entry is one front-page image (entry.png, JPEG bytes under that
// name) drawn for this day's news. This program validates it against
// the competition's limits and places an identical copy at the output
// path. It reads no clock and touches no network, so a second run
// writes the same bytes as the first.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BYTE_CAP = 1048576; // 1 MiB
const SIDE_CAP = 1024; // pixels
const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE_PATH = join(HERE, "entry.png");

function die(why: string): never {
  console.error(`entry rejected: ${why}`);
  process.exit(1);
}

type Probe = { kind: "PNG" | "JPEG"; width: number; height: number };

function probePng(bytes: Uint8Array): Probe {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => bytes[i] === b)) die("PNG signature mismatch");
  if (bytes.length < 24) die("PNG ends before its header");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const end = new DataView(
    bytes.buffer,
    bytes.byteOffset + bytes.length - 12,
    12,
  );
  if (end.getUint32(4) !== 0x49454e44) die("PNG has no IEND chunk");
  return { kind: "PNG", width, height };
}

function probeJpeg(bytes: Uint8Array): Probe {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) die("JPEG start marker missing");
  let pos = 2;
  while (pos + 9 <= bytes.length) {
    if (bytes[pos] !== 0xff) die("JPEG marker lost its 0xFF prefix");
    const marker = bytes[pos + 1];
    const segLen = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > bytes.length) {
      die("JPEG segment runs past the end of the file");
    }
    const frame = marker >= 0xc0 && marker <= 0xcf;
    const noSize = marker === 0xc4 || marker === 0xc8 || marker === 0xcc;
    if (frame && !noSize) {
      return {
        kind: "JPEG",
        height: (bytes[pos + 5] << 8) | bytes[pos + 6],
        width: (bytes[pos + 7] << 8) | bytes[pos + 8],
      };
    }
    pos += 2 + segLen;
  }
  return die("JPEG has no frame header");
}

function probeImage(bytes: Uint8Array): Probe {
  if (bytes.length === 0) die("entry.png is empty");
  if (bytes.length > BYTE_CAP) {
    die(`entry.png is ${bytes.length} bytes, above the ${BYTE_CAP} cap`);
  }
  const probe = bytes[0] === 0x89 ? probePng(bytes) : probeJpeg(bytes);
  if (probe.width === 0 || probe.height === 0) die("image has a zero side");
  if (probe.width > SIDE_CAP || probe.height > SIDE_CAP) {
    die(`image is ${probe.width}x${probe.height}, above the ${SIDE_CAP} cap`);
  }
  if (probe.kind === "JPEG") {
    const last = bytes.subarray(bytes.length - 2);
    if (last[0] !== 0xff || last[1] !== 0xd9) {
      die("JPEG has no end marker");
    }
  }
  return probe;
}

let image: Buffer;
try {
  image = readFileSync(SOURCE_PATH);
} catch {
  die("entry.png is missing or unreadable next to main.ts");
}
const probe = probeImage(image);

const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || "output");
const outPath = join(outDir, "entry.png");
mkdirSync(outDir, { recursive: true });
writeFileSync(outPath, image);

const placed = readFileSync(outPath);
const digest = createHash("sha256").update(image).digest("hex");
if (!placed.equals(image)) die("placed copy is not byte-identical");
if (createHash("sha256").update(placed).digest("hex") !== digest) {
  die("placed copy hash does not match entry.png");
}
// Re-validate the file that was actually delivered: a write that silently
// truncated or corrupted the copy must fail here, not reach the judge.
const placedProbe = probeImage(placed);
if (
  placedProbe.kind !== probe.kind ||
  placedProbe.width !== probe.width ||
  placedProbe.height !== probe.height
) {
  die(
    `placed copy probes as ${placedProbe.kind} ${placedProbe.width}x${placedProbe.height}, ` +
      `not ${probe.kind} ${probe.width}x${probe.height}`,
  );
}

console.log(
  `entry.png (${probe.kind}) -> ${outPath} [${probe.width}x${probe.height}, ${placed.length} bytes, sha256 ${digest}]`,
);
