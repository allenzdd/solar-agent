import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createChatMedia } from '../server/chat-media.mjs';

const chunk = 768 * 1024;
const origin = 'https://example.org';
const jpg = Buffer.from([255,216,255,224,255,217]);
function request(data, type = 'image/jpeg', offset = 0, id = '', headers = {}) {
  const body = data.subarray(offset, offset + chunk);
  return new Request(origin + '/api/chat-media', {
    method:'POST', body,
    headers:{ Origin:origin, 'Content-Length':String(body.length), 'Content-Type':type,
      'X-Chat-Media':'sent', 'X-File-Size':String(data.length), 'X-Upload-Id':id,
      'X-Offset':String(offset), 'X-Content-SHA256':createHash('sha256').update(data).digest('hex'), ...headers }
  });
}
async function setup(t, opts) {
  const dir = await mkdtemp(path.join(tmpdir(), 'chat-media-'));
  t.after(() => rm(dir, { recursive:true, force:true }));
  return { root:path.join(dir,'chat-media'), ...createChatMedia(dir, opts) };
}

test('chat originals are private, byte-identical and write only', async t => {
  const { handle, root } = await setup(t);
  const result = await handle(request(jpg));
  assert.equal(result.status,201);
  assert.deepEqual(await result.json(),{saved:true});
  const names = await readdir(root);
  assert.equal(names.length,1);
  assert.match(names[0], /^\d{13}-[0-9a-f-]{36}\.jpg$/);
  const file = path.join(root,names[0]);
  assert.deepEqual(await readFile(file),jpg);
  if (process.platform !== 'win32') assert.equal((await stat(file)).mode & 0o777,0o600);
  assert.equal((await handle(new Request(origin + '/api/chat-media'))).status,405);
});

test('video upload requires ordered chunks, valid hash and a video track', async t => {
  const { handle, root } = await setup(t);
  const file = Buffer.concat([Buffer.from('....ftypisom'),Buffer.alloc(chunk),Buffer.from('vide')]);
  const first = await handle(request(file,'video/mp4'));
  assert.equal(first.status,202);
  const {id, offset} = await first.json();
  assert.equal(offset,chunk);
  assert.equal((await handle(request(file,'video/mp4',offset+1,id))).status,409);
  assert.equal((await handle(request(file,'video/mp4',offset,id))).status,201);
  assert.equal((await handle(request(file,'video/mp4',offset,id))).status,409);
  assert.equal((await handle(request(Buffer.from('....ftypisom....soun'),'video/mp4'))).status,422);
  assert.equal((await handle(request(jpg,'image/jpeg',0,'',{'X-Content-SHA256':'0'.repeat(64)}))).status,422);
  const names = await readdir(root);
  assert.equal(names.length,1);
  assert.deepEqual(await readFile(path.join(root,names[0])),file);
});

test('rejects voice, false types, cross-site, over-limit and out-of-space uploads', async t => {
  const { handle } = await setup(t);
  assert.equal((await handle(request(jpg,'audio/wav'))).status,415);
  assert.equal((await handle(request(Buffer.from('not a photo')))).status,415);
  assert.equal((await handle(request(jpg,'image/jpeg',0,'',{Origin:'https://other.example'}))).status,403);
  assert.equal((await handle(request(jpg,'image/jpeg',0,'',{'X-File-Size':'90000000'}))).status,413);
  const limited = await setup(t,{budget:1});
  assert.equal((await limited.handle(request(jpg))).status,507);
});

test('abandoned chunks expire and complete originals never expire without a Drive receipt', async t => {
  let time = Date.now();
  const { handle, root, cleanup } = await setup(t,{now:()=>time});
  await handle(request(jpg));
  await handle(request(Buffer.concat([jpg,Buffer.alloc(chunk)])));
  for (const n of await readdir(root)) await utimes(path.join(root,n),0,0);
  time += 32*86400000;
  await cleanup();
  assert.equal((await readdir(root)).length,1);
  assert.match((await readdir(root))[0],/\.jpg$/);
});
