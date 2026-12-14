import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../server/api.mjs';
import { createWorkspaceApi } from '../server/workspace.mjs';

const env = { DEEPSEEK_API_KEY: 'test', MANAGER_TOKEN: 'manager-test', APP_CONTROL_TOKEN: 'app-test' };
const origin = 'https://solar.test';
const messages = [{ role: 'user', content: '今天一共发了多少电？' }];
const plan = {
  choices: [{ finish_reason: 'tool_calls', delta: { tool_calls: [{
    index: 0, id: 'call-1', function: { name: 'query_workspace', arguments: '{"queries":[{"scope":"catalog"}]}' },
  }] } }],
};
const answer = { choices: [{ finish_reason: 'stop', delta: { content: '模型回答。' } }] };
const usage = tokens => ({ choices: [], usage: { total_tokens: tokens } });

function setup() {
  let clock = Date.parse('2026-12-03T04:00:00Z');
  const now = () => clock;
  const data = new Map();
  const store = {
    async read(key) { return structuredClone(data.get(key) ?? null); },
    async update(key, modify) {
      const value = modify(structuredClone(data.get(key) ?? null));
      data.set(key, structuredClone(value));
      return value;
    },
  };
  const workspace = createWorkspaceApi(store, { now });
  const request = (path, body, headers = {}) => new Request(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Origin: origin, ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const admin = { Authorization: 'Bearer ' + env.MANAGER_TOKEN };
  const credits = (body, headers) => workspace(request('/api/workspace/credits', body, headers), env);
  const summary = async () => (await credits()).json();
  const bill = async period => (await workspace(request('/api/workspace/credits/bill?month=' + period), env)).json();
  const chat = (fetchImpl, body = { messages, stream: true }) => createApi({ now, fetchImpl })(
    request('/api/workspace/chat', body), env, { workspaceStore: store },
  );
  const manage = (path, body) => workspace(request('/api/workspace/' + path, body, admin), env);
  return { admin, credits, summary, bill, chat, store, now, request, manage, setClock: value => { clock = Date.parse(value); } };
}

function sse(...events) {
  return new Response(events.map(value => 'data: ' + (typeof value === 'string' ? value : JSON.stringify(value)) + '\r\n\r\n').join(''));
}

test('both model rounds settle once, and replies can still settle above the shared limit', async () => {
  const { credits, admin, summary, chat } = setup();
  let calls = 0;
  const model = async (_, options) => {
    assert.equal(JSON.parse(options.body).stream_options.include_usage, true);
    return ++calls % 2 ? sse(plan, usage(8000), '[DONE]') : sse(answer, usage(4400), '[DONE]');
  };
  const response = await chat(model);
  const content = await response.text();
  assert.match(content, /模型回答。/);
  assert.match(content, /"status":"settled","tokens":12400/);
  assert.equal((content.match(/"creditUsage"/g) || []).length, 1);
  assert.equal((await summary()).remainingTokens, 6387600);
  await credits({ action: 'exceed' }, admin);
  assert.match(await (await chat(model)).text(), /"tokens":12400/);
  assert.equal((await summary()).overageTokens, 62400);
});

test('failed and unmetered answers leave the shared total intact', async () => {
  const { summary, chat } = setup();
  let calls = 0;
  const failed = await chat(async () => ++calls === 1 ? sse(plan, usage(1000), '[DONE]') : sse(answer, usage(600)));
  assert.match(await failed.text(), /incomplete_stream/);
  calls = 0;
  const missing = await chat(async () => ++calls === 1 ? sse(plan, '[DONE]') : sse(answer, usage(600), '[DONE]'));
  assert.match(await missing.text(), /"creditUsage":\{"status":"unavailable"\}/);
  assert.equal((await summary()).usedTokens, 0);
});

test('only managers can set demo use, reset re-arms acknowledgement and the month rolls over in Beijing', async () => {
  const { admin, credits, summary, setClock } = setup();
  assert.equal((await credits({ action: 'reset' })).status, 401);
  assert.equal((await credits({ action: 'reset' }, { Authorization: 'Bearer ' + env.APP_CONTROL_TOKEN })).status, 401);
  assert.equal((await credits({ action: 'invalid' }, admin)).status, 400);
  const exceeded = await (await credits({ action: 'exceed' }, admin)).json();
  assert.equal(exceeded.usedTokens, 6450000);
  assert.equal(exceeded.overageTokens, 50000);
  const reset = await (await credits({ action: 'reset' }, admin)).json();
  assert.equal(reset.usedTokens, 0);
  assert.equal(reset.cycle, exceeded.cycle + 1);
  await credits({ action: 'exceed' }, admin);
  setClock('2026-12-31T15:59:59Z');
  assert.equal((await summary()).usedTokens, 6450000);
  setClock('2026-12-31T16:00:00Z');
  assert.deepEqual(await summary(), {
    month: '2027-01', cycle: 0, usedTokens: 0, limitTokens: 6400000,
    remainingTokens: 6400000, overageTokens: 0, resetsAt: '2027-01-31T16:00:00.000Z',
  });
});

test('successful model-based image recognition adds provider tokens and failed recognition adds zero', async () => {
  const { store, now, request, summary, bill } = setup();
  const scan = raw => createApi({
    now,
    fetchImpl: async () => Response.json({
      choices: [{ message: { content: raw } }],
      usage: { prompt_tokens: 600, completion_tokens: 400 },
    }),
  })(request('/api/vision', { task: 'general', images: ['data:image/png;base64,AA=='] }), env, { workspaceStore: store });
  const result = await (await scan('{"answer":"照片分析完成"}')).json();
  assert.equal(result.creditUsage.tokens, 1000);
  assert.equal((await (await scan('invalid')).json()).source, 'unavailable');
  assert.equal((await summary()).usedTokens, 1000);
  assert.deepEqual((await bill('current')).bill.taskCounts, { skill: 0, vision: 1, report: 0 });
});

test('the monthly bill includes actual successful requests and survives demo actions and month rollover', async () => {
  const { credits, admin, summary, bill, chat, setClock, store } = setup();
  assert.equal((await bill('previous')).bill.status, 'untracked');
  assert.equal(await store.read('ai-credits'), null);
  const model = async (_, options) => JSON.parse(options.body).tool_choice === 'auto'
    ? sse(answer, usage(400), '[DONE]')
    : sse(plan, usage(600), '[DONE]');
  for (const usageKind of [undefined, 'skill', 'report']) {
    await (await chat(model, { messages, stream: true, usageKind })).text();
  }
  const today = (await bill('current')).bill;
  assert.equal(today.usedTokens, 3000);
  assert.equal(today.questions, 1);
  assert.equal(today.tasks, 2);
  assert.equal(today.paidCents, 0);
  assert.deepEqual(today.taskCounts, { skill: 1, vision: 0, report: 1 });
  await credits({ action: 'exceed' }, admin);
  assert.equal((await summary()).usedTokens, 6450000);
  const simulated = (await bill('current')).bill;
  assert.equal(simulated.status, 'demo');
  assert.equal(simulated.usedTokens, 6450000);
  assert.equal(simulated.baseTokens, 6400000);
  assert.equal(simulated.overageTokens, 50000);
  assert.equal(simulated.questions, 68);
  assert.equal(simulated.tasks, 38);
  assert.equal(simulated.usageDetails.reduce((sum, item) => sum + item.tokens, 0), simulated.usedTokens);
  assert.equal(simulated.value.electricityCents, 38640);
  assert.equal(simulated.value.maintenanceMinutes, 510);
  assert.equal(simulated.value.operationsMinutes, 360);
  assert.equal(simulated.value.closures.length, 5);
  assert.equal((await bill('previous')).bill.status, 'untracked');
  await credits({ action: 'reset' }, admin);
  assert.equal((await summary()).usedTokens, 0);
  assert.deepEqual((await bill('current')).bill, today);
  await credits({ action: 'exceed' }, admin);
  setClock('2026-12-31T16:00:00Z');
  const current = await bill('current');
  assert.deepEqual(current.months, ['2027-01', '2026-12']);
  assert.equal(current.bill.status, 'tracked');
  assert.equal(current.bill.usedTokens, 0);
  assert.equal(current.bill.questions, 0);
  assert.deepEqual((await bill('previous')).bill, today);
  assert.deepEqual((await bill('2026-12')).bill, today);
  assert.deepEqual((await bill('recent-12')).bill, today);
  assert.equal((await bill('2027-02')).bill.status, 'future');
});

test('value section archives a confirmed strategy once and keeps estimates blank without evidence', async () => {
  const { now, bill, manage, setClock, store } = setup();
  const make = (id, planId, cancel) => ({ id, type: 'strategy', plantId: 'p1', planId, cancel, status: 'pending' });
  await store.update('workspace', () => ({
    config: [{ id: 'p1', name: '测试电站' }],
    lease: { owner: 'runner', expiresAt: now() + 20000 },
    commands: [
      make('success', 'one'), make('duplicate', 'one'), make('failure', 'two'), make('cancellation', 'three', true),
      make('pending', 'four'),
    ],
  }));
  for (const [id, ok] of [['success', true], ['success', true], ['duplicate', true], ['failure', false], ['cancellation', true]]) {
    assert.equal((await manage('commands/' + id + '/ack', { owner: 'runner', ok })).status, 200);
  }
  const { value } = (await bill('current')).bill;
  assert.deepEqual(value, {
    electricityCents: null, maintenanceMinutes: null, operationsMinutes: null,
    closures: [{ title: '储能策略已应用', plantName: '测试电站', completedAt: now() }],
  });
  await store.update('workspace', document => ({ ...document, commands: [] }));
  setClock('2027-01-01T00:00:00Z');
  assert.deepEqual((await bill('previous')).bill.value, value);
  assert.deepEqual((await bill('current')).bill.value.closures, []);
});
