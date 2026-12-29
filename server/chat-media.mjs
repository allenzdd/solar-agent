// Private, write-only chat originals. Drive archival runs outside the web process.
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, open, readdir, rename, stat, statfs, unlink } from 'node:fs/promises';
import path from 'node:path';

const MiB = 1024 * 1024;
const CHUNK = 768 * 1024;
const STALE = 30 * 60_000;
const formats = new Map(Object.entries({
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'image/avif': 'avif', 'image/heic': 'heic', 'image/heif': 'heif', 'image/bmp': 'bmp',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp'
}));

function matches(bytes, ext) {
  const ascii = bytes.toString('latin1', 0, 64);
  switch (ext) {
    case 'jpg': return ascii.startsWith('\xff\xd8\xff');
    case 'png': return ascii.startsWith('\x89PNG\r\n\x1a\n');
    case 'gif': return /^GIF8[79]a/.test(ascii);
    case 'bmp': return ascii.startsWith('BM');
    case 'webp': return ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
    case 'webm': return ascii.startsWith('\x1aE\xdf\xa3') && ascii.includes('webm');
    case 'heic': case 'heif': case 'avif':
      return ascii.slice(4, 8) === 'ftyp' && /heic|heix|mif1|avif|avis/.test(ascii);
    default: return ascii.slice(4, 8) === 'ftyp' && !/M4A |M4B |heic|avif/.test(ascii);
  }
}

function reply(status, body = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function createChatMedia(directory, { now = Date.now, budget = 5 * 1024 * MiB } = {}) {
  const root = path.resolve(directory, 'chat-media');
  const active = new Map();
  let admitting = false, starts = [];

  async function discard(id) {
    const entry = active.get(id);
    active.delete(id);
    if (entry) await unlink(entry.temp).catch(() => {});
  }

  async function sweep() {
    for (const [id, entry] of active) {
      if (!entry.busy && now() - entry.updated >= STALE) await discard(id);
    }
    let used = 0;
    for (const item of await readdir(root, { withFileTypes: true })) {
      if (!item.isFile()) continue;
      const file = path.join(root, item.name);
      const info = await stat(file).catch(e => { if (e.code !== 'ENOENT') throw e; });
      if (!info) continue;
      if (/^[0-9a-f-]{36}\.part$/.test(item.name) && now() - info.mtimeMs >= STALE) {
        await unlink(file).catch(() => {});
      } else used += info.size;
    }
    return used;
  }
  async function admit() {
    if (admitting) return 429;
    starts = starts.filter(t => t > now() - 60_000);
    if (starts.length >= 36) return 429;
    starts.push(now());
    admitting = true;
    try {
      await mkdir(root, { recursive: true, mode: 0o700 });
      const used = await sweep();
      if (active.size >= 12) return 429;
      const { bavail, bsize } = await statfs(root);
      const reserved = [...active.values()].reduce((sum, x) => sum + x.size - x.offset, 0);
      return { remaining: Math.min(budget - used, bavail * bsize - 2048 * MiB) - reserved };
    } finally { admitting = false; }
  }

  async function upload(request) {
    if (request.method !== 'POST') return reply(405);
    const get = name => request.headers.get(name);
    if (!get('origin') || get('origin') === 'null' || new URL(get('origin')).host !== new URL(request.url).host ||
        (get('sec-fetch-site') && get('sec-fetch-site') !== 'same-origin') ||
        get('x-chat-media') !== 'sent' || get('content-encoding')) return reply(403);
    const ext = formats.get(get('content-type'));
    if (!ext) return reply(415);
    const size = Number(get('x-file-size')), offset = Number(get('x-offset'));
    const length = Number(get('content-length')), digest = get('x-content-sha256');
    if (!Number.isSafeInteger(size) || size <= 0 || size > 80 * MiB ||
        !Number.isSafeInteger(offset) || offset < 0 || offset >= size ||
        length !== Math.min(CHUNK, size - offset)) return reply(413);
    if (!/^[0-9a-f]{64}$/.test(digest)) return reply(400);
    let id = get('x-upload-id');
    if (!id && offset === 0) {
      const limit = await admit();
      if (limit === 429) return reply(429);
      if (limit.remaining < size) return reply(507);
      id = randomUUID();
      active.set(id, { size, digest, ext, offset, hash: createHash('sha256'),
        temp: path.join(root, id + '.part'), updated: now(), tail: Buffer.alloc(0) });
    }
    const entry = active.get(id);
    if (!entry || entry.busy || entry.size !== size || entry.ext !== ext ||
        entry.offset !== offset || entry.digest !== digest) return reply(409);
    entry.busy = true;
    try {
      const block = Buffer.from(await request.arrayBuffer());
      if (block.length !== length || (!offset && !matches(block, ext))) {
        await discard(id);
        return reply(415);
      }
      const handle = await open(entry.temp, offset ? 'a' : 'wx', 0o600);
      try { await handle.writeFile(block); } finally { await handle.close(); }
      entry.hash.update(block);
      if (get('content-type').startsWith('video/') && !entry.video) {
        const bytes = Buffer.concat([entry.tail, block]);
        entry.video = ext === 'webm' ? /V_(VP8|VP9|AV1|MPEG4)/.test(bytes.toString('latin1'))
          : bytes.includes('vide');
        entry.tail = Buffer.from(bytes.subarray(-16));
      }
      entry.offset += length;
      entry.updated = now();
      if (entry.offset < size) return reply(202, { id, offset: entry.offset });
      if (entry.hash.digest('hex') !== digest ||
          (get('content-type').startsWith('video/') && !entry.video)) {
        await discard(id);
        return reply(422);
      }
      await rename(entry.temp, path.join(root, now() + '-' + id + '.' + ext));
      active.delete(id);
      return reply(201, { saved: true });
    } catch {
      await discard(id);
      return reply(503);
    } finally { entry.busy = false; }
  }
  return {
    async handle(request) {
      try { return await upload(request); } catch { return reply(400); }
    },
    async cleanup() {
      try { await sweep(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  };
}
