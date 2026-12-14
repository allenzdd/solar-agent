const shellyDeviceId = /^[a-z0-9][a-z0-9_.:-]{0,95}$/i;
const shellyPlantId = /^[a-z0-9_-]{1,80}$/i;
const shellyTypes = ['烘干机', '热泵', '洗碗机', '其他'];

function shellyText(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

async function shellyDigest(token) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function handleShellyDevices(request, { store, now, manager, readBody, json, fail }) {
  const url = new URL(request.url);
  const route = /^\/api\/workspace\/shelly\/([a-z0-9_-]{1,80})(?:\/(inventory|access))?$/i.exec(url.pathname);
  if (!route) throw fail(404, '家庭设备接口不存在');
  const [, plantId, operation] = route;
  const method = request.method;
  const key = 'shelly-installations';
  const update = modify => store.update(key, stored => {
    const installations = stored || {};
    const current = Object.hasOwn(installations, plantId) ? installations[plantId] : null;
    return { ...installations, [plantId]: modify(current) };
  });
  if (operation) {
    if (!manager) throw fail(401, '需要安装管理权限');
    const workspace = await store.read('workspace');
    const plant = (workspace?.config || workspace?.snapshot?.plants || []).find(item => item.id === plantId);
    if (!plant || !shellyPlantId.test(plantId)) throw fail(404, '找不到该家庭电站');
    if (operation === 'access' && method === 'POST') {
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
      const digest = await shellyDigest(token);
      await update(current => ({ inventory: [], added: [], ...current, digest }));
      return json({ plantId, handover: '#shelly=' + plantId + '.' + token }, 201);
    }
    if (operation === 'inventory' && method === 'PUT') {
      const { devices } = await readBody(request, 100000);
      if (!Array.isArray(devices) || devices.length > 250) throw fail(400, '家庭设备清单无效');
      const ids = new Set();
      const receivedAt = now();
      const inventory = devices.map(item => {
        if (!item || typeof item.id !== 'string' || !shellyDeviceId.test(item.id) || ids.has(item.id)) throw fail(400, '存在无效或重复的设备通道');
        ids.add(item.id);
        const measured = Number.isSafeInteger(item.observedAt) && item.observedAt > 0 && item.observedAt <= receivedAt + 60000;
        return {
          id: item.id, label: shellyText(item.label, 80) || item.id,
          appliance: shellyTypes.includes(item.appliance) ? item.appliance : '',
          online: typeof item.online === 'boolean' ? item.online : null,
          watts: measured && Number.isFinite(item.watts) ? item.watts : null,
          energyKwh: measured && Number.isFinite(item.energyKwh) && item.energyKwh >= 0 ? item.energyKwh : null,
          observedAt: measured ? item.observedAt : null
        };
      });
      await update(current => ({ added: [], ...current, inventory }));
      return json({ synchronized: inventory.length });
    }
    throw fail(405, '请求方法不支持');
  }
  if (!['GET', 'POST'].includes(method)) throw fail(405, '请求方法不支持');
  const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') || '')?.[1];
  if (!token) throw fail(401, '请在安装交付时完成此家庭的 Shelly 接入');
  const digest = await shellyDigest(token);
  const installations = await store.read(key);
  const installation = installations && Object.hasOwn(installations, plantId) ? installations[plantId] : null;
  if (installation?.digest !== digest) throw fail(401, '此家庭的 Shelly 接入已失效，请联系安装商');
  if (method === 'GET') return json({ devices: installation.inventory, added: installation.added });
  const { id, type, name } = await readBody(request, 2048);
  const label = shellyText(name, 32);
  if (typeof id !== 'string' || !shellyDeviceId.test(id) || !shellyTypes.includes(type) || !label) throw fail(400, '请选择设备通道并填写家电名称和类型');
  const result = await update(current => {
    if (current?.digest !== digest) throw fail(401, '此家庭的 Shelly 接入已失效，请联系安装商');
    if (current.added.some(item => item.id === id)) return current;
    if (!current.inventory.some(item => item.id === id)) throw fail(409, '这个通道已不在家庭的设备清单中，请重新查找');
    return { ...current, added: [...current.added, { id, type, name: label, addedAt: now() }] };
  });
  return json({ device: result[plantId].added.find(item => item.id === id) });
}
