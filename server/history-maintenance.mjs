import { extendHistory, updateHistoryReports } from '../scripts/extend-history.mjs';

const interval = 15 * 60000;

// Advance the independent history model to the last completed quarter hour.
export async function maintainHistory(store, now = Date.now()) {
  const cutoff = Math.floor(now / interval) * interval;
  const previous = await store.read('history');
  if (!previous?.datasets?.length || previous.end >= cutoff) return;
  const workspace = await store.read('workspace');
  const savedIds = new Set(previous.datasets.map(dataset => dataset.plantId));
  const configs = workspace?.config?.filter(config => savedIds.has(config.id));
  if (!configs?.length) return;
  const { history, changed } = await extendHistory(previous, configs, cutoff);
  if (!changed.length) return;
  await store.update('history', current => {
    if (current?.generatedAt !== previous.generatedAt || current?.end !== previous.end) {
      throw new Error('历史版本已变化，下一轮重试');
    }
    return history;
  });
  await store.update('workspace', current => updateHistoryReports(current, history, changed));
}

export function startHistoryMaintenance(store) {
  let busy = false;
  async function run() {
    if (busy) return;
    busy = true;
    try { await maintainHistory(store); }
    catch (error) { console.error('[history] 自动续算失败', error.message); }
    finally { busy = false; }
  }
  void run();
  setInterval(run, 60000).unref();
}
