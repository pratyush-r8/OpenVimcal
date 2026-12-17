// Storage for the slots tool: a handful of small JSON objects (offers, personal link, Google token).
// Two backends, picked automatically:
//   - Vercel Blob (private, under slots/) when BLOB_READ_WRITE_TOKEN is set. Use this on Vercel.
//   - Plain JSON files in SLOTS_DATA_DIR (default ./data) otherwise. Use this on your own server or
//     in Docker. One running process only: the write lock lives in memory.
// The demo (SLOTS_DEMO=1) never touches real data: files in tmp/slots-demo, or, for a hosted demo
// with its own Blob store, blobs under demo/ instead of slots/.
import { get, put, list, del, BlobPreconditionFailedError } from "@vercel/blob";
import { promises as fs } from "fs";
import path from "path";

const DEMO = process.env.SLOTS_DEMO === "1";
const HAS_BLOB = !!process.env.BLOB_READ_WRITE_TOKEN;
const FILES = DEMO ? !(HAS_BLOB && process.env.VERCEL) : process.env.SLOTS_STORAGE === "files" || !HAS_BLOB;
const DIR = DEMO ? path.join(process.cwd(), "tmp", "slots-demo") : path.resolve(process.env.SLOTS_DATA_DIR || path.join(process.cwd(), "data"));
const PREFIX = DEMO ? "demo/" : "slots/";

// Vercel's disk is read-only and wiped between requests: refuse to "save" there and say why.
function checkFiles() {
  if (process.env.VERCEL) throw new Error("No storage: connect a Vercel Blob store to this project (it sets BLOB_READ_WRITE_TOKEN), then redeploy.");
}

export type Stored<T> = { data: T; etag?: string };

export async function readJSON<T>(key: string): Promise<Stored<T> | null> {
  if (FILES) {
    checkFiles();
    try {
      const text = await fs.readFile(path.join(DIR, key.replace(/\//g, "__")), "utf8");
      return { data: JSON.parse(text) as T, etag: String(text.length) + ":" + hash(text) };
    } catch {
      return null;
    }
  }
  const res = await get(`${PREFIX}${key}`, { access: "private", useCache: false });
  if (!res || res.statusCode !== 200) return null;
  return { data: JSON.parse(await new Response(res.stream).text()) as T, etag: res.blob.etag };
}

/** Write JSON. With ifMatch, fails (returns false) if someone else changed it first. */
export async function writeJSON(key: string, data: unknown, ifMatch?: string): Promise<boolean> {
  const text = JSON.stringify(data);
  if (FILES) {
    checkFiles();
    // one write per key at a time, and write-then-rename so readers never see half a file
    return fileLock(key, async () => {
      const file = path.join(DIR, key.replace(/\//g, "__"));
      if (ifMatch) {
        const cur = await readJSON(key);
        if (cur && cur.etag !== ifMatch) return false;
      }
      await fs.mkdir(DIR, { recursive: true, mode: 0o700 });
      const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      await fs.writeFile(tmp, text, { mode: 0o600 }); // holds your Google token: owner-only
      await fs.rename(tmp, file);
      return true;
    });
  }
  try {
    await put(`${PREFIX}${key}`, text, {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      ...(ifMatch ? { ifMatch } : { allowOverwrite: true }),
    });
    return true;
  } catch (err) {
    if (err instanceof BlobPreconditionFailedError) return false;
    throw err;
  }
}

/**
 * Read, change and write back, retrying if someone else wrote in between.
 * `change` returns the new value, or null to leave it alone. Returns the saved value (or null).
 */
export async function updateJSON<T>(key: string, change: (cur: T) => T | null, tries = 6): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    const cur = await readJSON<T>(key);
    if (!cur) return null;
    const next = change(cur.data);
    if (!next) return null;
    if (await writeJSON(key, next, cur.etag)) return next;
    await new Promise((r) => setTimeout(r, 50 + Math.random() * 150));
  }
  throw new Error("Storage is busy");
}

const locks: Map<string, Promise<unknown>> = ((globalThis as unknown as { __slotsLocks?: Map<string, Promise<unknown>> }).__slotsLocks ??= new Map());
function fileLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) || Promise.resolve();
  const run = prev.then(fn, fn);
  locks.set(key, run.catch(() => undefined));
  return run;
}

export async function listKeys(prefix: string): Promise<string[]> {
  if (FILES) {
    checkFiles();
    try {
      const flat = prefix.replace(/\//g, "__");
      return (await fs.readdir(DIR)).filter((f) => f.startsWith(flat)).map((f) => f.replace(/__/g, "/"));
    } catch {
      return [];
    }
  }
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: `${PREFIX}${prefix}`, cursor, limit: 1000 });
    out.push(...page.blobs.map((b) => b.pathname.slice(PREFIX.length)));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

export async function removeKey(key: string) {
  if (FILES) {
    checkFiles();
    await fs.rm(path.join(DIR, key.replace(/\//g, "__")), { force: true });
    return;
  }
  await del(`${PREFIX}${key}`);
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h.toString(36);
}
