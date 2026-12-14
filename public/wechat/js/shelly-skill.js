(function () {
  'use strict';

  const DEMO = 'shelly-demo';
  const TYPES = ['烘干机', '热泵', '洗碗机', '其他'];
  const accessKey = 'solar-shelly-access-v1';
  const demoKey = 'solar-shelly-demo-devices-v1';
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const demoInventory = [
    { id: 'demo-dryer:0', label: '地下室 · 计量通道 1', appliance: '烘干机', online: true, watts: 5, energyKwh: 18.6 },
    { id: 'demo-heat-pump:0', label: '设备间 · 计量通道 1', appliance: '热泵', online: true, watts: 680, energyKwh: 76.2 }
  ];
  function stored(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }
  let access = stored(accessKey, {});
  if (typeof access !== 'object' || Array.isArray(access)) access = {};
  const handover = /^#shelly=([a-z0-9_-]{1,80})\.([a-f0-9]{64})$/i.exec(location.hash);
  if (handover) {
    const [, plantId, token] = handover;
    if (secure) {
      access = { ...access, [plantId]: token };
      try { localStorage.setItem(accessKey, JSON.stringify(access)); } catch {}
    }
    history.replaceState(history.state, '', location.pathname + location.search);
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(label, action, cls = 'sk-secondary') {
    const node = el('button', cls, label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  function field(form, label, kind) {
    const wrapper = el('label', 'sk-field'), input = el(kind);
    wrapper.append(el('span', '', label), input);
    form.append(wrapper);
    return input;
  }
  function option(select, value, label) {
    const item = el('option', '', label);
    item.value = value;
    select.append(item);
  }
  function deviceTypeField(parent) {
    const select = field(parent, '设备类型', 'select');
    option(select, 'shelly', 'Shelly 设备');
    select.value = 'shelly';
  }
  function cardHeading(host) {
    host.append(el('h3', '', '智能家居设备'));
    deviceTypeField(host);
  }
  function houseOptions(select, plants, value) {
    select.replaceChildren();
    option(select, DEMO, '家庭演示电站 · 模拟设备');
    for (const plant of plants) if (plant.id !== DEMO) option(select, plant.id, plant.name);
    if (value && value !== DEMO && !plants.some(p => p.id === value)) option(select, value, '已选家庭电站');
    select.value = value;
  }
  function edit(host, { original, plants, activeHouse, question = '', save, createActions }) {
    const form = el('form', 'sk-form');
    host.append(form);
    const details = createActions ? el('details', 'sk-create-details') : form;
    if (createActions) details.append(el('summary', '', 'Skill 名称（选填）'));
    const name = field(details, createActions ? 'Skill 名称' : '技能名称', 'input');
    name.maxLength = 32;
    const appliance = requestedType(question);
    const defaultName = appliance ? '添加智能家居设备（' + appliance + '）' : '添加智能家居设备';
    if (createActions && appliance) details.open = true;
    name.value = original?.name || defaultName;
    const enteredName = () => createActions ? name.value.trim() || defaultName : name.value;
    deviceTypeField(form);
    const house = field(form, '家庭电站', 'select');
    const connected = secure ? Object.keys(access).filter(id => access[id]) : [];
    const current = plants.find(p => p.name === activeHouse && connected.includes(p.id));
    const defaultHouse = current?.id || (connected.length === 1 ? connected[0] : DEMO);
    houseOptions(house, plants, original?.plants[0] || defaultHouse);
    const hint = el('p', 'sk-note');
    const updateHint = () => {
      hint.textContent = house.value === DEMO
        ? '可试用烘干机和热泵模拟设备。'
        : '查找安装商已接入的设备，确认后添加到该家庭。';
    };
    house.addEventListener('change', updateHint);
    updateHint();
    form.append(hint);
    const deviceName = field(form, '设备名称（选填）', 'input');
    deviceName.maxLength = 32;
    deviceName.placeholder = '例如：地下室烘干机';
    deviceName.value = original?.deviceName ?? '';
    form.append(el('p', 'sk-note', '用于家庭设备列表，确认添加时可以修改。'));
    if (createActions) form.append(details);
    const error = el('p', 'sk-error');
    error.setAttribute('role', 'alert');
    const saveNow = run => {
      if (!house.value) { error.textContent = '请选择家庭电站'; house.focus(); return; }
      error.textContent = save({
        ...original, name: enteredName(), plants: [house.value], shelly: true, deviceName: deviceName.value,
        description: '查找新接入的智能家居设备，确认后添加到家庭设备。'
      }, run).join('。');
    };
    if (createActions) {
      const preview = el('section', 'sk-create-preview');
      createActions(form, error, preview, () => {
        if (!house.value) { error.textContent = '请选择家庭电站'; house.focus(); return; }
        preview.append(el('strong', '', enteredName()),
          el('p', '', house.selectedOptions[0]?.textContent || '家庭电站'));
        if (deviceName.value.trim()) preview.append(el('p', '', '设备名称 · ' + deviceName.value.trim()));
        preview.append(el('p', '', '创建后可查找设备，选中后再确认添加。'));
      });
    } else {
      const actions = el('div', 'sk-actions');
      const submit = el('button', 'sk-primary', '保存 Skill');
      submit.type = 'submit';
      actions.append(submit, button('保存并试用', () => saveNow(true)));
      form.append(error, actions);
    }
    form.addEventListener('submit', event => { event.preventDefault(); saveNow(false); });
    return freshPlants => houseOptions(house, freshPlants, house.value);
  }
  async function inventory(plant, { signal, data } = {}) {
    if (plant === DEMO) {
      let added = stored(demoKey, []);
      if (!Array.isArray(added)) added = [];
      if (data) {
        const existing = added.find(item => item.id === data.id);
        if (existing) return { device: existing };
        localStorage.setItem(demoKey, JSON.stringify([...added, data]));
        return { device: data };
      }
      return { devices: demoInventory, added };
    }
    const token = Object.hasOwn(access, plant) ? access[plant] : '';
    if (!secure || !token) throw new Error('此家庭尚未完成智能家居设备接入，请打开安装商提供的家庭交付链接。');
    return WorkspaceClient.request('shelly/' + encodeURIComponent(plant), {
      token, data, method: data ? 'POST' : 'GET', signal: signal || AbortSignal.timeout(8000)
    });
  }
  function reading(device) {
    if (!device) return '暂未读到该通道';
    const parts = [];
    if (device.online !== null && device.online !== undefined) parts.push(device.online ? '在线' : '离线');
    if (Number.isFinite(device.watts)) parts.push('最新功率 ' + device.watts + ' W');
    if (Number.isFinite(device.energyKwh)) parts.push('累计用电 ' + device.energyKwh + ' kWh');
    if (device.observedAt) parts.push(new Date(device.observedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }));
    return parts.join(' · ') || '暂未读到用电数据';
  }
  async function showDevices(host, plant, id) {
    host.replaceChildren(el('p', 'sk-note', '正在读取家庭设备…'));
    try {
      const { devices, added } = await inventory(plant);
      host.replaceChildren();
      if (plant === DEMO) host.append(el('p', 'sk-note', '家庭演示 · 以下为模拟设备'));
      const visible = id ? added.filter(item => item.id === id) : added;
      if (!visible.length) host.append(el('p', 'sk-note', id ? '暂未读到该设备。' : '还没有添加家庭设备。'));
      for (const item of visible) {
        const card = el('section', 'sk-library-card'), channel = devices.find(d => d.id === item.id);
        card.append(el('strong', '', item.name), el('p', 'sk-note', [item.type, channel?.label].filter(Boolean).join(' · ')), el('p', 'sk-note', reading(channel)));
        host.append(card);
      }
    } catch (cause) { host.replaceChildren(el('p', 'sk-error', cause.message)); }
  }
  function requestedType(question) {
    const matches = TYPES.slice(0, -1).filter(type => question.includes(type));
    return matches.length === 1 ? matches[0] : '';
  }
  function renderCandidates(host, plant, question, data, { deviceName = '', viewDevices, refresh, onAdded }) {
    const { devices, added } = data;
    const hint = requestedType(question);
    const addedIds = new Set(added.map(item => item.id));
    const candidates = devices.filter(device => !addedIds.has(device.id) && (!hint || !device.appliance || device.appliance === hint));
    host.replaceChildren();
    cardHeading(host);
    if (plant === DEMO) host.append(el('p', 'sk-note', '家庭演示 · 以下为模拟设备'));
    if (!candidates.length) {
      const existing = hint ? added.filter(item => item.type === hint) : [];
      if (existing.length) {
        const label = existing.length === 1 ? '查看设备' : '查看家庭设备';
        host.append(el('h3', '', '家庭设备里已有' + hint), el('p', 'sk-note', existing.map(item => item.name).join('、')));
        host.append(button(label, () => viewDevices(existing.length === 1 ? existing[0].id : undefined)));
        return;
      }
      const help = plant === DEMO ? '演示清单中没有此类待添加通道。' : '请确认新设备已配网，并由安装商接入这个家庭。';
      host.append(el('h3', '', hint ? '没有待添加的' + hint : '没有待添加的智能家居设备'), el('p', 'sk-note', help));
      host.append(button('重新查找', refresh));
      if (added.length) host.append(button('查看家庭设备', viewDevices));
      return;
    }
    host.append(el('h3', '', '找到 ' + candidates.length + ' 个待添加通道'));
    const form = el('form', 'sk-form');
    const channel = field(form, '设备通道', 'select');
    const matching = hint ? candidates.filter(device => device.appliance === hint) : candidates;
    const defaultId = matching.length === 1 ? matching[0].id : '';
    if (candidates.length > 1 || !defaultId) option(channel, '', '请选择要添加的设备');
    for (const device of candidates) option(channel, device.id, device.label + (hint && !device.appliance ? ' · 未标注家电' : ''));
    channel.value = defaultId;
    const status = el('p', 'sk-note');
    form.append(status);
    const type = field(form, '家电类型', 'select');
    option(type, '', '请选择家电类型');
    for (const value of TYPES) option(type, value, value);
    const name = field(form, '显示名称', 'input');
    name.maxLength = 32;
    name.required = true;
    const error = el('p', 'sk-error');
    error.setAttribute('role', 'alert');
    const submit = el('button', 'sk-primary', '添加到家庭设备');
    submit.type = 'submit';
    const selected = () => candidates.find(device => device.id === channel.value);
    let suggestedName = '';
    const suggestName = () => {
      const nextName = deviceName || (type.value === '其他' ? selected()?.label || '' : type.value);
      if (name.value === suggestedName || !name.value.trim()) name.value = nextName;
      suggestedName = nextName;
    };
    const refreshChannel = () => {
      const device = selected();
      status.textContent = device ? reading(device) : '请核对设备名称和通道';
      type.value = device?.appliance || hint;
      suggestName();
    };
    channel.addEventListener('change', refreshChannel);
    type.addEventListener('change', suggestName);
    refreshChannel();
    form.append(error, submit);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      if (!selected() || !TYPES.includes(type.value) || !name.value.trim()) {
        error.textContent = '请选择设备通道和家电类型，并填写名称。';
        return;
      }
      submit.disabled = true;
      error.textContent = '';
      try {
        const { device } = await inventory(plant, { data: { id: channel.value, type: type.value, name: name.value.trim().slice(0, 32) } });
        const summary = (plant === DEMO ? '演示：已添加' : '已添加') + '「' + device.name + '」';
        host.replaceChildren(el('h3', '', summary), button('查看设备', () => viewDevices(device.id)));
        onAdded(summary);
      } catch (cause) { error.textContent = cause.message; submit.disabled = false; }
    });
    host.append(form);
  }
  globalThis.ShellySkill = Object.freeze({ edit, inventory, showDevices, renderCandidates, cardHeading });
})();
