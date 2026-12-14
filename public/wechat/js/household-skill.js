(function () {
  'use strict';

  const M = globalThis.HouseholdSkillModel;
  const DEMO = 'household-demo';
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function button(label, click, className = 'sk-secondary') {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', click);
    return node;
  }

  function field(parent, label, type, value, properties = {}) {
    const wrap = el('label', 'sk-field');
    const input = el(type === 'select' || type === 'textarea' ? type : 'input');
    if (input.tagName.toLowerCase() === 'input') input.type = type;
    Object.assign(input, properties);
    if (type === 'checkbox') input.checked = value;
    else input.value = value ?? '';
    wrap.append(el('span', '', label), input);
    parent.append(wrap);
    return input;
  }

  function options(input, entries, value) {
    input.replaceChildren(...Object.entries(entries).map(([key, label]) => {
      const option = el('option', '', label);
      option.value = key;
      return option;
    }));
    input.value = value;
  }

  function siteOptions(plants, saved) {
    const entries = { '': '请选择', [DEMO]: '家庭演示数据' };
    for (const plant of plants) if (plant.id !== DEMO) entries[plant.id] = plant.name;
    if (saved && !Object.hasOwn(entries, saved)) entries[saved] = '已选电站（暂未读到）';
    return entries;
  }

  function grid(parent) {
    const group = el('div', 'hs-grid');
    parent.append(group);
    return group;
  }

  function examples(parent, start) {
    const section = el('section', 'hs-examples');
    section.append(el('strong', '', '家庭光储充协同'), el('p', 'sk-note', '设置家里要留的电量、几点用车和充多少电。'));
    const buttons = el('div', 'sk-actions');
    for (const [scene, label] of Object.entries(M.SCENES)) buttons.append(button(label + '策略', () => start(scene)));
    section.append(buttons);
    parent.append(section);
  }

  function editor(body, { scene, sentence, original, plants, save, createActions }) {
    const display = el('div', 'hs-editor');
    body.append(display);
    const currentScene = original?.household.scene ?? scene ?? 'weekday';
    const starter = sentence ? M.fromSentence(sentence, currentScene) : M.example(currentScene);
    let draft = original?.household ?? { ...starter, plant: DEMO };
    let currentPlants = plants;
    let site, refreshPreview;
    const sceneDrafts = new Map();
    let skillName = '';
    let settingsOpen = false;

    function render(initialText, focus) {
      display.replaceChildren();
      if (!createActions) examples(display, scene => {
        draft = { ...M.example(scene), plant: site.value };
        render('');
      });
      const entry = el('div', 'hs-sentence');
      const query = field(entry, '用一句话描述你的安排', 'textarea', initialText, { rows: 2, maxLength: 300,
        placeholder: '例如：工作日晚上 7 点插枪，早上 6:30 前给车补 15 度电，家里留 30% 备用电。' });
      entry.append(button('生成策略草稿', () => {
        if (!query.value.trim()) { query.focus(); return; }
        const { plant, capacity, charger, carSoc } = read();
        if (createActions) {
          skillName = name.value;
          settingsOpen = true;
          sceneDrafts.set(draft.scene, read());
        }
        draft = { ...M.fromSentence(query.value, draft.scene), plant, capacity, charger, carSoc };
        render(query.value, 'query');
      }));
      if (!createActions) display.append(entry);

      const form = el('form', 'sk-form');
      display.append(form);
      const heading = el('h3', '', M.SCENES[draft.scene] + '策略');
      const defaultName = M.SCENES[draft.scene] + '光储充策略';
      const details = createActions ? el('details', 'sk-create-details') : form;
      if (createActions) {
        details.append(el('summary', '', '名称与更多设置'));
        details.open = settingsOpen;
        form.noValidate = true;
      } else form.append(heading);
      const base = grid(form);
      let scenePicker;
      if (createActions) {
        scenePicker = field(base, '策略场景', 'select', draft.scene);
        options(scenePicker, M.SCENES, draft.scene);
        scenePicker.addEventListener('change', () => {
          skillName = name.value;
          settingsOpen = details.open;
          sceneDrafts.set(draft.scene, read());
          draft = { ...(sceneDrafts.get(scenePicker.value) ?? M.example(scenePicker.value)), plant: site.value };
          render(query.value, 'scene');
        });
      }
      const name = createActions
        ? field(details, 'Skill 名称', 'text', skillName, { maxLength: 32, placeholder: defaultName })
        : field(base, '技能名称', 'text', original?.name ?? defaultName, { maxLength: 32, required: true });
      site = field(base, '家庭电站', 'select', draft.plant);
      options(site, siteOptions(currentPlants, draft.plant), draft.plant);
      const goal = field(createActions ? details : base, '用能偏好', 'select', draft.goal);
      options(goal, M.GOALS, draft.goal);
      const reserve = field(base, '家用储能至少留电（%）', 'number', draft.reserve, { min: 0, max: 100, step: 'any' });
      const gridPower = field(details, '允许用电网给电车和储能补电', 'checkbox', draft.grid);
      const holiday = draft.scene === 'holiday';
      const dates = grid(form);
      dates.hidden = !holiday;
      const from = field(dates, '长假开始日期', 'date', draft.from);
      const to = field(dates, '长假结束日期（含当天）', 'date', draft.to);
      const prepare = field(dates, '归家准备日期', 'date', draft.prepare);
      const batteryTarget = field(dates, '归家储能目标（%）', 'number', draft.batteryTarget, { min: 0, max: 100, step: 'any' });
      if (holiday) form.append(el('p', 'sk-note', '归家准备日期留空时，按假期结束前一天安排。长假期间暂停电车日常充电。'));
      const carHome = field(form, '长假期间电车在家并已插枪', 'checkbox', draft.carHome);
      carHome.parentElement.hidden = !holiday;
      const deadline = field(grid(form), holiday ? '归家准备完成时间' : '电车充好时间', 'time', draft.deadline);
      const car = grid(form);
      const carDetails = createActions ? grid(details) : car;
      const arrival = field(carDetails, '电车最早插枪时间', 'time', draft.arrival);
      const targetType = field(car, '充电目标类型', 'select', draft.targetType);
      options(targetType, { energy: '补指定电量', percent: '充到指定百分比' }, draft.targetType);
      const target = field(car, '', 'number', draft.target, { min: 0.1, step: 'any' });
      const charger = field(carDetails, '充电桩最大功率（kW）', 'number', draft.charger, { min: 0.1, max: 100, step: 'any' });
      const capacity = field(carDetails, '电车电池容量（kWh）', 'number', draft.capacity, { min: 1, max: 300, step: 'any' });
      const carSoc = field(carDetails, '插枪时电车电量（%）', 'number', draft.carSoc, { min: 0, max: 100, step: 'any' });
      function updateCar() {
        const percent = targetType.value === 'percent';
        car.hidden = carDetails.hidden = holiday && !carHome.checked;
        target.parentElement.children[0].textContent = percent ? '电车目标电量（%）' : '补电量（kWh）';
        target.max = percent ? 100 : 300;
        capacity.parentElement.hidden = carSoc.parentElement.hidden = !percent;
        for (const input of [arrival, target, targetType, charger, capacity, carSoc]) input.disabled = car.hidden || input.parentElement.hidden;
        batteryTarget.disabled = !holiday;
      }
      carHome.addEventListener('change', updateCar);
      targetType.addEventListener('change', updateCar);
      updateCar();
      details.append(el('p', 'sk-note', '插枪时间晚于完成时间时，按前一晚插枪安排。示例中的车和充电桩参数可按自家情况修改。'));
      if (createActions) {
        details.append(entry);
        form.append(el('p', 'sk-note', '保存的是仿真策略，仅用于预览充电计划。'), details);
      }
      const errors = el('p', 'sk-error');
      errors.setAttribute('role', 'alert');
      const preview = el('div', 'hs-preview');
      const read = () => M.normalize({ ...draft, plant: site.value, goal: goal.value, reserve: reserve.value, grid: gridPower.checked,
        from: from.value, to: to.value, prepare: prepare.value, batteryTarget: batteryTarget.value, carHome: !holiday || carHome.checked,
        arrival: arrival.value, deadline: deadline.value, targetType: targetType.value, target: target.value,
        charger: charger.value, capacity: capacity.value, carSoc: carSoc.value });
      refreshPreview = () => { if (preview.children.length) preview.replaceChildren(); };
      const chosenName = () => name.value.trim() || (createActions ? defaultName : '');
      function previewPlan() {
        const p = read();
        const messages = M.validate(p);
        errors.textContent = messages.join('。');
        preview.replaceChildren();
        if (!messages.length) renderPlan(preview, chosenName() || heading.textContent, p, currentPlants);
        else if (createActions) details.open = true;
      }
      if (createActions) createActions(form, errors, preview, previewPlan);
      else {
        const actions = el('div', 'sk-actions');
        const submit = el('button', 'sk-primary', '保存技能');
        submit.type = 'submit';
        actions.append(button('预览仿真计划', previewPlan), submit);
        form.append(errors, actions, preview);
        form.addEventListener('input', refreshPreview);
      }
      form.addEventListener('submit', event => {
        event.preventDefault();
        const p = read();
        const messages = M.validate(p);
        if (!chosenName()) messages.push('请填写技能名称');
        if (!messages.length) messages.push(...save({ ...original, name: chosenName(), description: description(p), household: p, plants: p.plant === DEMO ? [] : [p.plant] }));
        else if (createActions) details.open = true;
        errors.textContent = messages.join('。');
      });
      if (focus === 'scene') scenePicker?.focus();
      if (focus === 'query') query.focus();
    }

    render(sentence || '');
    return newPlants => {
      currentPlants = newPlants;
      const choice = site.value;
      options(site, siteOptions(currentPlants, choice), choice);
      refreshPreview();
    };
  }

  function description(p) {
    const charge = p.carHome ? ` · ${p.targetType === 'percent' ? '充到 ' + p.target + '%' : '补 ' + p.target + ' kWh'}` : '';
    return `${M.SCENES[p.scene]} · ${p.deadline} 前${p.scene === 'holiday' ? '完成归家准备' : '充好'}${charge}`;
  }

  function renderPlan(host, name, p, plants, date) {
    const plant = plants.find(entry => entry.id === p.plant);
    date ||= M.previewDate(p, M.today(plant?.tz));
    const card = el('section', 'hs-plan');
    card.append(el('div', 'sk-result-top'), el('h3', '', name));
    card.children[0].append(el('span', 'sk-eyebrow', `${M.SCENES[p.scene]} · 仿真预览`), el('small', 'sk-status', date));
    host.append(card);
    if (!plant && p.plant !== DEMO) {
      const message = '暂未读到已选电站。可稍后重试，或编辑 Skill 选择家庭演示数据。';
      card.append(el('p', 'sk-note', message));
      return name + '。' + message;
    }
    const result = M.plan(p, date, plant);
    if (result.error) {
      card.append(el('p', 'sk-note', result.error));
      return name + '。' + result.error;
    }
    card.append(el('p', 'sk-note', `${plant?.name ?? '家庭演示数据'} · ${M.GOALS[p.goal]}${result.preparing ? ' · 归家准备' : ''}`));
    const rows = el('dl', 'hs-plan-rows');
    const lines = [];
    function line(label, detail) {
      const row = el('div');
      row.append(el('dt', '', label), el('dd', '', detail));
      rows.append(row);
      lines.push(`${label}：${detail}`);
    }
    if (result.car) {
      const status = result.short > 0 ? `预计补 ${result.carEnergy} kWh，离目标差 ${result.short} kWh` : result.need ? `预计达标，补 ${result.carEnergy} kWh` : '已达到目标，无需补电';
      line('电车', `${p.deadline} 前${status}${p.targetType === 'percent' ? `（目标 ${p.target}%）` : ''}`);
      if (result.solar > 0) line('光伏充车', `${M.periods(result.slots, 'solar')} · ${result.solar} kWh`);
      if (result.grid > 0) line('电网充车', `${M.periods(result.slots, 'grid')} · ${result.grid} kWh`);
      if (result.short > 0) line('可调整', p.grid ? '提前插枪、延后截止时间或调低目标。' : '提前插枪、延后截止时间，或允许电网补电。');
    } else line('电车', p.carHome ? '长假期间暂停日常充电，归家准备日再补电。' : '电车随行，长假只安排家用储能。');
    const batteryStatus = result.batteryEnd < result.batteryGoal ? `，距${result.preparing ? '归家' : '备用'}目标还差 ${Math.round((result.batteryGoal - result.batteryEnd) * 100) / 100} 个百分点` : '';
    line('家用储能', `预计剩余 ${result.batteryEnd}%（备用目标 ${result.reserve}%${result.preparing ? `，归家目标 ${result.batteryGoal}%` : ''}）${batteryStatus}`);
    if (result.batteryGoal > result.batteryMax) line('设备上限', `该电站储能当前最多设为 ${result.batteryMax}%。`);
    if (result.storageGrid > 0) line('电网补储能', `${M.periods(result.slots, 'storage')} · ${result.storageGrid} kWh`);
    card.append(rows, el('p', 'sk-note', `按典型光伏、负载和充电损耗估算。${plant ? result.ratesKnown ? '采用所选电站的仿真快照和已配置电价。' : '采用所选电站的仿真快照，电价缺失。' : '使用演示峰谷电价。'} 本次只预览计划。`));
    return [name, date, ...lines, '仿真估算'].join('\n');
  }

  function calendar(host, skills, selected, plants) {
    function eligible() { return skills().filter(skill => skill.enabled && skill.household); }
    const picker = el('section', 'hs-calendar');
    const inputs = grid(picker);
    const site = field(inputs, '家庭电站', 'select', selected);
    const date = field(inputs, '仿真日期', 'date', '');
    const result = el('div', 'hs-preview');
    picker.append(el('p', 'sk-note', '长假优先。同场景有多个已启用策略时，优先使用最近保存的策略。'), result);
    host.append(picker);
    let currentPlants = plants;
    function refresh(plantList, preferred) {
      currentPlants = plantList;
      const choices = siteOptions(currentPlants);
      const sites = [...new Set(eligible().map(s => s.household.plant))];
      const available = Object.fromEntries(sites.map(id => [id, choices[id] || '已选电站（暂未读到）']));
      const target = sites.includes(preferred) ? preferred : sites[0] || '';
      options(site, available, target);
      date.value ||= M.today(currentPlants.find(p => p.id === target)?.tz);
      render();
    }
    function render() {
      result.replaceChildren();
      if (!M.validDate(date.value)) return;
      const matched = M.select(eligible(), site.value, date.value);
      if (matched) renderPlan(result, matched.name, matched.household, currentPlants, date.value);
      else result.append(el('p', 'sk-note', '这一天没有已启用的家庭策略。'));
    }
    site.addEventListener('change', render);
    date.addEventListener('change', render);
    refresh(plants, selected);
    return updated => refresh(updated, site.value);
  }

  globalThis.HouseholdSkill = Object.freeze({ examples, editor, description, renderPlan, calendar });
})();
