import { gzipSync } from "node:zlib";

// A .tar.gz of a skill bundle, for the download link (`curl ... | tar -xz`).
//
// The archive is POSIX ustar: for each entry a 512-byte header, then its
// bytes padded to a multiple of 512, then two empty blocks to end. A path
// longer than ustar's 100 bytes, or one that isn't plain ASCII, gets a PAX
// extended header first (typeflag "x"), which both GNU tar and bsdtar read.
//
// The same files always give the same bytes: entries in path order, every
// directory listed before what's in it, one fixed modification time, and
// no owner names. So the SHA-256 Varis hands an agent with a link matches
// the archive the link later serves, though each is built on request.
//
// https://pubs.opengroup.org/onlinepubs/9799919799/utilities/pax.html

export type TarFile = { path: string; bytes: Uint8Array; executable: boolean };

const BLOCK = 512;

/** The gzipped tar of `files`, each under its path, stamped with `mtime`. */
export function tarGzip(files: TarFile[], mtime: Date): Buffer {
  const seconds = Math.floor(mtime.getTime() / 1000);
  const chunks: Buffer[] = [];

  // Every folder a file sits in, so extraction never depends on tar making
  // missing parents, then the files. Sorted, so a folder comes before its
  // contents and the order never changes.
  const folders = new Set<string>();
  for (const f of files) {
    const parts = f.path.split("/");
    for (let i = 1; i < parts.length; i++) folders.add(`${parts.slice(0, i).join("/")}/`);
  }
  const entries = [
    ...[...folders].map((path) => ({ path, bytes: new Uint8Array(), mode: 0o755, type: "5" })),
    ...files.map((f) => ({ path: f.path, bytes: f.bytes, mode: f.executable ? 0o755 : 0o644, type: "0" })),
  ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.path, "utf8");
    const plain = nameBytes.length <= 100 && /^[\x20-\x7e]*$/.test(entry.path);

    // A long or non-ASCII path: a PAX record carries the full path, and the
    // ustar header that follows holds a shortened stand-in.
    if (!plain) {
      const record = paxRecord("path", entry.path);
      chunks.push(header({ name: "PaxHeader", size: record.length, mode: 0o644, type: "x", mtime: seconds }));
      chunks.push(padded(record));
    }
    const name = plain ? entry.path : asciiStandIn(entry.path);
    chunks.push(header({ name, size: entry.bytes.length, mode: entry.mode, type: entry.type, mtime: seconds }));
    chunks.push(padded(Buffer.from(entry.bytes)));
  }
  chunks.push(Buffer.alloc(BLOCK * 2));
  return gzipSync(Buffer.concat(chunks));
}

/** One ustar header block. */
function header(h: { name: string; size: number; mode: number; type: string; mtime: number }): Buffer {
  const block = Buffer.alloc(BLOCK);
  block.write(h.name, 0, 100, "ascii");
  octal(block, 100, 8, h.mode);
  octal(block, 108, 8, 0); // uid
  octal(block, 116, 8, 0); // gid
  octal(block, 124, 12, h.size);
  octal(block, 136, 12, h.mtime);
  block.write(h.type, 156, 1, "ascii");
  block.write("ustar\0", 257, 6, "ascii");
  block.write("00", 263, 2, "ascii");

  // The checksum: the sum of every byte, with its own field counted as
  // spaces, written as six octal digits, a NUL, and a space.
  block.fill(0x20, 148, 156);
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return block;
}

/** A number in an octal field, zero-padded and NUL-terminated. */
function octal(block: Buffer, offset: number, length: number, value: number): void {
  block.write(`${value.toString(8).padStart(length - 1, "0")}\0`, offset, length, "ascii");
}

/** Bytes followed by zeros up to the next block boundary. */
function padded(bytes: Buffer): Buffer {
  const remainder = bytes.length % BLOCK;
  return remainder === 0 ? bytes : Buffer.concat([bytes, Buffer.alloc(BLOCK - remainder)]);
}

/**
 * "<length> <key>=<value>\n", where the length counts the whole record,
 * itself included, in bytes.
 */
function paxRecord(key: string, value: string): Buffer {
  const body = ` ${key}=${value}\n`;
  const bodyBytes = Buffer.byteLength(body, "utf8");
  let length = bodyBytes + 1;
  while (String(length).length + bodyBytes !== length) length = String(length).length + bodyBytes;
  return Buffer.from(`${length}${body}`, "utf8");
}

/** A short, plain-ASCII name for the ustar field when PAX holds the real path. */
function asciiStandIn(path: string): string {
  return path.replace(/[^\x20-\x7e]/g, "_").slice(-100);
}
