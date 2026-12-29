// Probe an ephemeral loopback service with isolated data and development credentials.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const probe = process.argv.includes('--model');
for (const key of ['MANAGER_TOKEN', 'APP_CONTROL_TOKEN']) {
  process.env[key] = randomBytes(24).toString('hex');
}
const { createServer } = await import('../server.mjs');
const data = await mkdtemp(join(tmpdir(), 'solar-check-'));
const server = createServer({ ...process.env, DATA_DIR: data });
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const health = await (await fetch(url + '/api/health')).json();
  assert.equal(health.service, 'solar-monitor');
  console.log('Model configured:', health.configured);
  for (const path of ['/app/', '/manage/', '/wechat/index.html']) {
    const response = await fetch(url + path, { redirect: 'error' });
    assert.equal(response.status, 200, path);
    assert.match(await response.text(), /<html\b/i);
    console.log(path, 'OK');
  }
  if (probe) {
    if (!health.configured) throw new Error('DEEPSEEK_API_KEY unavailable');
    const reply = await fetch(url + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stream: false, max_tokens: 32,
        messages: [{ role: 'user', content: '请只回复：连接成功' }] }),
    });
    if (!reply.ok) throw new Error('Model probe HTTP ' + reply.status);
    const payload = await reply.json();
    if (!payload.choices?.[0]?.message?.content?.includes('连接成功')) throw new Error('Unexpected model reply');
    console.log('Model probe OK');
  }
} finally {
  server.close();
  server.closeAllConnections();
  await rm(data, { recursive: true, force: true });
}
