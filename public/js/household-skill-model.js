(function () {
  'use strict';

  const DAY = 1440;
  const SCENES = Object.freeze({ weekday: '工作日', weekend: '周末', holiday: '长假' });
  const GOALS = Object.freeze({ economy: '节省电费', solar: '光伏优先', backup: '家庭保电优先' });
  const presets = {
    weekday: { arrival: '19:00', deadline: '07:30', targetType: 'energy', target: 20, reserve: 20, goal: 'economy', grid: true },
    weekend: { arrival: '08:00', deadline: '12:00', targetType: 'percent', target: 80, reserve: 30, goal: 'solar', grid: false },
    holiday: { arrival: '08:00', deadline: '21:00', targetType: 'percent', target: 100, reserve: 25, goal: 'economy', grid: true }
  };
  const minute = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value ?? '') ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : null;
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  const addDays = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
  const number = value => value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
  const within = (n, min, max) => n !== null && n >= min && n <= max;
  const round = n => Math.round(n * 100) / 100;

  function today(tz = 'Asia/Shanghai', now = new Date()) {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const parts = Object.fromEntries(date.formatToParts(now).map(part => [part.type, part.value]));
    return [parts.year, parts.month, parts.day].join('-');
  }

  function normalize(value) {
    const time = key => minute(value[key]) === null ? '' : value[key];
    const date = key => validDate(value[key]) ? value[key] : '';
    return {
      scene: Object.hasOwn(SCENES, value.scene) ? value.scene : 'weekday',
      goal: Object.hasOwn(GOALS, value.goal) ? value.goal : 'economy',
      plant: typeof value.plant === 'string' ? value.plant.slice(0, 80) : '',
      arrival: time('arrival'), deadline: time('deadline'),
      targetType: value.targetType === 'percent' ? 'percent' : 'energy', target: number(value.target),
      reserve: number(value.reserve), grid: value.grid === true, carHome: value.carHome !== false,
      charger: number(value.charger), capacity: number(value.capacity), carSoc: number(value.carSoc),
      from: date('from'), to: date('to'), prepare: date('prepare'), batteryTarget: number(value.batteryTarget)
    };
  }

  function example(scene, date = today()) {
    return normalize({ ...presets[scene], scene, charger: 7, capacity: 60, carSoc: 45, carHome: true, batteryTarget: 100,
      ...(scene === 'holiday' ? { from: addDays(date, 1), to: addDays(date, 5), prepare: addDays(date, 4) } : {}) });
  }

  const sceneFrom = text => /长假|假期|节假日|度假|放假/.test(text) ? 'holiday' : /周末|双休日|星期[六日天]|周[六日天]/.test(text) ? 'weekend' : /工作日|通勤|周一到周五/.test(text) ? 'weekday' : '';

  function readTime(match) {
    if (!match) return '';
    const [, period, hour, minutes, chineseMinutes] = match;
    let h = Number(hour);
    if (/下午|晚上|傍晚|中午/.test(period ?? '') && h < 12 && !(period === '中午' && h >= 10)) h += 12;
    if (h === 12 && /凌晨|午夜/.test(period ?? '')) h = 0;
    const hhmm = `${String(h).padStart(2, '0')}:${String(minutes ?? (chineseMinutes === '半' ? 30 : chineseMinutes) ?? 0).padStart(2, '0')}`;
    return minute(hhmm) === null ? '' : hhmm;
  }

  function fromSentence(text, fallback, baseDate = today()) {
    const scene = sceneFrom(text) || fallback;
    const draft = { ...example(scene, baseDate), arrival: '', deadline: '', target: null };
    const timePattern = /(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|午夜)?\s*(\d{1,2})\s*(?:[:：]\s*(\d{2})|[点时](?:\s*(半|\d{1,2})\s*分?)?)/g;
    for (const match of text.matchAll(timePattern)) {
      const before = text.slice(Math.max(0, match.index - 5), match.index);
      const after = text.slice(match.index + match[0].length, match.index + match[0].length + 9);
      if (/^\s*(?:就|后|可以)?(?:插枪|给车插枪|接上|可充电|开始充)/.test(after) || /(?:插枪|到家)\s*$/.test(before)) draft.arrival = readTime(match);
      else if (!draft.deadline || /^\s*前/.test(after)) draft.deadline = readTime(match);
    }
    if (!draft.deadline && /中午前/.test(text)) draft.deadline = '12:00';
    const energy = /(?:充|补)(?:电|足|至|够)?\s*(\d+(?:\.\d+)?)\s*(?:度|千瓦时|kwh)/i.exec(text);
    const percent = /(?:车[^，。；,;]{0,12})?(?:充到|充至|充电到)\s*(\d+(?:\.\d+)?)\s*[%％]/.exec(text);
    if (energy) Object.assign(draft, { targetType: 'energy', target: Number(energy[1]) });
    else if (percent) Object.assign(draft, { targetType: 'percent', target: Number(percent[1]) });
    else if (/充满/.test(text) && /车/.test(text)) Object.assign(draft, { targetType: 'percent', target: 100 });
    const reserve = /(?:备用电|家用储能|储能留|家里(?:电池|留)|留电|多留|保留)[^，。；,;]{0,9}?(\d+(?:\.\d+)?)\s*[%％]/.exec(text);
    if (reserve) draft.reserve = Number(reserve[1]);
    if (/光伏优先|优先[^，。]*光伏|太阳能|绿电/.test(text)) draft.goal = 'solar';
    if (/保电优先|备电优先/.test(text)) draft.goal = 'backup';
    if (/不[用许让能].{0,5}(电网|市电)|只用光伏/.test(text)) draft.grid = false;
    else if (/(允许|可以).{0,5}(电网|市电)/.test(text)) draft.grid = true;
    if (scene === 'holiday') {
      const dates = [];
      let year = Number(baseDate.slice(0, 4));
      let month = Number(baseDate.slice(5, 7));
      for (const m of text.matchAll(/(?:(\d{4})\s*[-年]\s*)?(?:(\d{1,2})\s*[-月]\s*(\d{1,2})(?:\s*日)?|(\d{1,2})\s*日)/g)) {
        const full = () => `${year}-${String(month).padStart(2, '0')}-${String(m[3] || m[4]).padStart(2, '0')}`;
        const previousMonth = month;
        if (m[1]) year = Number(m[1]);
        if (m[2]) month = Number(m[2]);
        if (!m[1] && (!dates.length ? full() < baseDate : dates.length === 1 && month < previousMonth)) year += 1;
        if (validDate(full())) dates.push(full());
      }
      [draft.from = '', draft.to = '', draft.prepare = ''] = dates;
      if (/车.{0,6}(开走|不在家|一起出门)|开车出门/.test(text)) draft.carHome = false;
    }
    return normalize(draft);
  }

  function validate(p) {
    const errors = [];
    if (!p.plant) errors.push('请选择家庭电站或家庭演示数据');
    if (!within(p.reserve, 0, 100)) errors.push('请填写 0% 至 100% 的家庭备用电量');
    if (p.scene === 'holiday' && (!p.from || !p.to || p.to < p.from || p.prepare && (p.prepare < p.from || p.prepare > p.to))) errors.push('请选择有效的长假日期，归家准备日应在假期内');
    if (p.scene === 'holiday' && !within(p.batteryTarget, p.reserve ?? 0, 100)) errors.push('归家储能目标应在备用电量至 100% 之间');
    if (!p.deadline) errors.push(p.scene === 'holiday' ? '请填写归家准备截止时间' : '请填写电车充电截止时间');
    if (p.scene !== 'holiday' || p.carHome) {
      if (!p.arrival || p.arrival === p.deadline) errors.push('请填写插枪时间，并与充电截止时间错开');
      if (!within(p.target, 0.1, p.targetType === 'percent' ? 100 : 300)) errors.push('请填写有效的电车充电目标');
      if (!within(p.charger, 0.1, 100)) errors.push('请填写有效的充电桩功率');
      if (p.targetType === 'percent' && (!within(p.capacity, 1, 300) || !within(p.carSoc, 0, 100))) errors.push('按百分比充电时，请填写电车电池容量和插枪时的电量');
    }
    return errors;
  }

  function prepareDate(p) { return p.prepare || (p.from === p.to ? p.to : addDays(p.to, -1)); }

  function covers(p, date) {
    if (p.scene === 'holiday') return date >= p.from && date <= p.to;
    const day = new Date(date).getUTCDay();
    return p.scene === (day === 0 || day === 6 ? 'weekend' : 'weekday');
  }

  function select(skills, plant, date) {
    const candidates = skills.filter(s => s.enabled && s.household?.plant === plant && covers(s.household, date));
    return candidates.slice().reverse().find(s => s.household.scene === 'holiday') || candidates.at(-1);
  }

  function previewDate(p, date) {
    if (p.scene === 'holiday') return prepareDate(p);
    while (!covers(p, date)) date = addDays(date, 1);
    return date;
  }

  function equipment(plant) {
    if (!plant) return { pv: 6, load: 2, grid: 10, battery: 10, power: 4, min: 10, max: 100, soc: 55, eff: 0.94 };
    const cfg = plant.cfg ?? {};
    return { pv: cfg.pvKwp, inv: cfg.invKw ?? plant.invKw, load: cfg.loadPeak * (plant.loadScale ?? 1), grid: cfg.gridKw,
      battery: cfg.batKwh, power: cfg.batKw ?? plant.batKw, min: plant.socMin, max: plant.socMax, soc: plant.soc,
      eff: within(number(cfg.eff), 0.1, 1) ? Number(cfg.eff) : 0.94 };
  }

  function tariffAt(h, tariff) {
    if (!tariff) return h < 6 || h >= 22 ? .32 : h >= 17 && h < 21 ? 1.08 : .68;
    const r = tariff.retail;
    if (Number.isFinite(r) && r >= 0) return r;
    return null;
  }

  function plan(p, date, plant) {
    const data = equipment(plant);
    if (![data.pv, data.load, data.grid, data.battery, data.power, data.min, data.max, data.soc].every(Number.isFinite) || data.grid <= 0 || data.battery <= 0 || data.power <= 0 || data.max <= data.min) {
      return { error: '该电站缺少光伏、负载或储能参数。请选择家庭演示数据，或在电站数据可用后重试。' };
    }
    const holiday = p.scene === 'holiday';
    const preparing = holiday && date === prepareDate(p);
    const car = (!holiday || preparing) && p.carHome;
    const deadline = holiday && !preparing ? DAY : minute(p.deadline);
    const arrival = car ? minute(p.arrival) : 0;
    const plugged = car && arrival > deadline ? arrival - DAY : arrival;
    const start = Math.min(plugged, 0);
    const batteryFloor = Math.max(data.min, Math.min(p.reserve, data.max));
    const goal = preparing ? Math.min(p.batteryTarget, data.max) : batteryFloor;
    const initial = Math.max(data.min, Math.min(data.max, data.soc)) / 100 * data.battery;
    const floor = batteryFloor / 100 * data.battery;
    const ceiling = data.max / 100 * data.battery;
    const evEfficiency = .9;
    const need = !car ? 0 : p.targetType === 'percent' ? Math.max(0, p.target - p.carSoc) / 100 * p.capacity : p.target;
    const rates = plant ? plant.tariff || {} : null;
    const exportRate = plant ? Math.max(0, plant.tariff?.fit || 0) : .18;
    const intervals = new Set([start, plugged, deadline]);
    for (let time = Math.ceil(start / 30) * 30; time < deadline; time += 30) intervals.add(time);
    const boundaries = [...intervals].sort((a, b) => a - b);
    const slots = boundaries.slice(0, -1).map((from, i) => {
      const to = boundaries[i + 1];
      const hours = (to - from) / 60;
      const hour = ((from + DAY) % DAY) / 60;
      const mid = hour + hours / 2;
      const sun = Math.max(0, Math.sin(Math.PI * (mid - 7) / 11));
      const pv = Math.min(data.inv ?? Infinity, data.pv * sun * .75) * hours;
      const load = data.load * (mid < 6 ? .21 : mid >= 17 && mid < 22 ? .64 : .38) * (holiday ? .62 : p.scene === 'weekend' ? 1.15 : 1) * hours;
      return { from, to, hours, spare: Math.max(0, pv - load), load: Math.max(0, load - pv), price: tariffAt(hour, rates),
        solar: 0, grid: 0, storage: 0, reserveSolar: 0, reserveGrid: 0, prepGrid: 0 };
    });
    const ratesKnown = slots.every(s => s.price !== null);
    const lowPrice = ratesKnown ? Math.min(...slots.map(s => s.price)) : null;
    const peak = ratesKnown ? Math.max(...slots.map(s => s.price)) : null;
    const efficiency = data.eff ** 2;
    const useGrid = p.grid && !plant?.gridOut;
    const headroom = s => Math.max(0, data.grid * s.hours - s.load);
    let reserveLeft = Math.max(0, (floor - initial) / data.eff);
    for (const s of slots) {
      const power = data.power * s.hours;
      s.reserveSolar = Math.min(reserveLeft, s.spare, power);
      reserveLeft -= s.reserveSolar;
      if (useGrid) s.reserveGrid = Math.min(reserveLeft, headroom(s), power - s.reserveSolar);
      reserveLeft -= s.reserveGrid;
    }
    let evLeft = need / evEfficiency;
    const choices = [];
    for (const s of slots.filter(s => car && s.from >= plugged)) {
      if (s.spare > s.reserveSolar) choices.push({ s, source: 'solar', price: p.goal === 'economy' ? exportRate : -1 });
      if (useGrid) choices.push({ s, source: 'grid', price: s.price ?? 0 });
    }
    choices.sort((a, b) => a.price - b.price || (a.source !== b.source ? (a.source === 'solar' ? -1 : 1) : b.s.from - a.s.from));
    for (const { s, source } of choices) {
      const limit = source === 'solar' ? s.spare - s.reserveSolar : headroom(s) - s.reserveGrid;
      const amount = Math.min(evLeft, limit, p.charger * s.hours - s.solar - s.grid);
      s[source] = Math.max(0, amount);
      evLeft -= s[source];
    }
    let stored = initial;
    const wanted = goal / 100 * data.battery;
    if (preparing && useGrid) {
      const solarAndReserve = s => Math.min(s.spare - s.solar, data.power * s.hours - s.reserveGrid) + s.reserveGrid;
      let prepLeft = Math.max(0, (wanted - initial) / data.eff - slots.reduce((sum, s) => sum + solarAndReserve(s), 0));
      for (const s of slots.slice().sort((a, b) => (a.price ?? 0) - (b.price ?? 0) || b.from - a.from)) {
        s.prepGrid = Math.max(0, Math.min(prepLeft, headroom(s) - s.grid - s.reserveGrid, data.power * s.hours - solarAndReserve(s)));
        prepLeft -= s.prepGrid;
      }
    }
    for (const [index, s] of slots.entries()) {
      const room = Math.max(0, (ceiling - stored) / data.eff);
      const power = data.power * s.hours;
      const solar = Math.min(s.spare - s.solar, power - s.reserveGrid, room);
      stored += solar * data.eff;
      const arbitrage = !preparing && p.goal === 'economy' && ratesKnown && s.price < peak * efficiency;
      const higherCostLoad = arbitrage ? slots.slice(index + 1).reduce((amount, next) =>
        next.price * efficiency > s.price ? amount + Math.min(next.load / data.eff, data.power * next.hours) : amount, 0) : 0;
      const arbitrageEnergy = Math.max(0, (floor + higherCostLoad - stored) / data.eff);
      const grid = useGrid ? Math.max(0, Math.min(power - solar, headroom(s) - s.grid, (ceiling - stored) / data.eff,
        Math.max(arbitrageEnergy, s.reserveGrid + s.prepGrid))) : 0;
      s.storage = grid;
      stored += grid * data.eff;
      const avoidCost = p.goal !== 'economy' || !ratesKnown || peak === lowPrice || s.price * efficiency > lowPrice;
      if (!preparing && grid === 0 && solar === 0 && (avoidCost || plant?.gridOut)) stored -= Math.min(power, s.load / data.eff, Math.max(0, stored - floor));
    }
    const delivered = Math.min(need, slots.reduce((n, s) => n + s.solar + s.grid, 0) * evEfficiency);
    return { date, preparing, car, ratesKnown, slots, solar: round(slots.reduce((n, s) => n + s.solar, 0)),
      grid: round(slots.reduce((n, s) => n + s.grid, 0)), storageGrid: round(slots.reduce((n, s) => n + s.storage, 0)),
      need: round(need), carEnergy: round(delivered), short: round(need - delivered), reserve: p.reserve,
      batteryGoal: preparing ? p.batteryTarget : p.reserve, batteryEnd: round(stored / data.battery * 100), batteryMax: data.max };
  }

  function clock(at) {
    const t = (at + DAY) % DAY;
    return (at < 0 ? '前一日 ' : at === DAY ? '次日 ' : '') + `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }

  function periods(slots, source) {
    const spans = [];
    for (const s of slots.filter(s => s[source] > 0.0001)) {
      const last = spans.at(-1);
      if (last?.to === s.from) last.to = s.to;
      else spans.push({ from: s.from, to: s.to });
    }
    return spans.map(s => `${clock(s.from)}–${clock(s.to)}`).join('、');
  }

  globalThis.HouseholdSkillModel = Object.freeze({ SCENES, GOALS, today, validDate, example, fromSentence, sceneFrom, normalize, validate, select, covers, previewDate, plan, periods });
})();
