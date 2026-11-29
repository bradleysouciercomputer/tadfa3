// A small ZIP writer. Files are stored without compression, and ZIP64 is not supported.

export interface ZipItem {
  path: string; // folders end with "/"
  modified: number;
  blob?: Blob;
}

const MAX_BYTES = 0xffffffff;
const MAX_ITEMS = 0xffff;

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** Reads in chunks so a large file is never held in memory all at once. */
async function crc32(blob: Blob): Promise<number> {
  let crc = 0xffffffff;
  const CHUNK = 4 * 1024 * 1024;
  for (let at = 0; at < blob.size; at += CHUNK) {
    const bytes = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
    for (let i = 0; i < bytes.length; i++) crc = TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Little-endian record from [byteWidth, value] pairs. */
function record(...fields: [2 | 4, number][]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(fields.reduce((n, [width]) => n + width, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [width, value] of fields) {
    if (width === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += width;
  }
  return out;
}

export async function createZip(items: ZipItem[]): Promise<Blob> {
  const tooBig = () => new Error('Too large for one ZIP. Download fewer items at a time.');
  const total = items.reduce((n, item) => n + (item.blob?.size ?? 0), 0);
  if (items.length >= MAX_ITEMS || total >= MAX_BYTES) throw tooBig();

  const parts: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const item of items) {
    const name = new TextEncoder().encode(item.path);
    const size = item.blob?.size ?? 0;
    const crc = item.blob ? await crc32(item.blob) : 0;
    const d = new Date(item.modified);
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = (Math.max(d.getFullYear() - 1980, 0) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    // Shared by both headers: version, UTF-8 flag, method, time, date, CRC, sizes, name length.
    const shared: [2 | 4, number][] = [
      [2, 20], [2, 0x0800], [2, 0], [2, time], [2, date],
      [4, crc], [4, size], [4, size], [2, name.length], [2, 0],
    ];
    const local = record([4, 0x04034b50], ...shared);
    const central = record(
      [4, 0x02014b50], [2, 20], ...shared,
      [2, 0], [2, 0], [2, 0], [4, item.path.endsWith('/') ? 0x10 : 0], [4, offset],
    );
    parts.push(local, name);
    if (item.blob) parts.push(item.blob);
    directory.push(central, name);
    offset += local.length + name.length + size;
    directorySize += central.length + name.length;
  }
  if (offset + directorySize >= MAX_BYTES) throw tooBig();
  const end = record(
    [4, 0x06054b50], [2, 0], [2, 0], [2, items.length], [2, items.length],
    [4, directorySize], [4, offset], [2, 0],
  );
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}
