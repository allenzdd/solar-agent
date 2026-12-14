(function (global) {
  'use strict';
  const dayMs = 86400000;
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const monthCache = new Map();
  let historyReady = false;
  global.addEventListener('solar-history-ready', () => { historyReady = true; });
  const num = value => value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  const escape = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const empty = message => '<p class="pd-sankey-empty">' + escape(message) + '</p>';
  const source = text => '<p class="pc-source">' + escape(text) + '</p>';
  const hint = text => '<p class="pc-hint">' + escape(text) + '</p>';
  const metric = (label, value, unit, color) =>
    '<div><span>' + (color ? '<i class="pc-' + color + '"></i>' : '') + label + '</span><strong>' +
    (Number.isFinite(value) ? num(value) : '—') + ' <small>' + escape(unit) + '</small></strong></div>';
  const metrics = (...items) => '<div class="pc-metrics">' + items.join('') + '</div>';
  const plot = (height, label, content) =>
    '<svg viewBox="0 0 320 ' + height + '" role="img" aria-label="' + escape(label) + '">' + content + '</svg>';
  const tick = (x, y, label, anchor = 'middle') =>
    '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '">' + escape(label) + '</text>';
  const rule = (y, kind = 'grid') => '<line class="pc-' + kind + '" x1="40" x2="304" y1="' + y + '" y2="' + y + '"/>';
  const timeTicks = y => [0, 6, 12, 18, 24].map(hour =>
    tick(40 + 11 * hour, y, String(hour).padStart(2, '0') + ':00')
  ).join('');
  const withTitle = (tag, attrs, label) =>
    '<' + tag + ' ' + attrs + '><title>' + escape(label) + '</title></' + tag + '>';
  const gradient = (id, color) => '<defs><linearGradient id="' + id + '" x2="0" y2="1">' +
    '<stop class="pc-' + color + '" stop-opacity=".25"/><stop class="pc-' + color + '" offset="1" stop-opacity=".025"/>' +
    '</linearGradient></defs>';
  const max = values => values.length ? Math.max(...values) : null;
  const extent = (values, minimum) => {
    const top = Math.max(minimum, ...values);
    const base = 10 ** Math.floor(Math.log10(top));
    return Math.ceil(top / base * 2) / 2 * base;
  };
  const offsetDate = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * dayMs).toISOString().slice(0, 10);
  function validDate(value) {
    if (typeof value !== 'string' || !datePattern.test(value)) return false;
    const utc = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(utc) && new Date(utc).toISOString().slice(0, 10) === value;
  }

  function resolveDay(question, plant) {
    const explicit = question.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
    if (explicit) return validDate(explicit) ? explicit : null;
    const relative = question.match(/今天|今日|昨天|昨日/);
    if (!relative) return '';
    const local = plant?.local?.date?.replace(/\//g, '-');
    if (!validDate(local)) return null;
    return offsetDate(local, /昨/.test(relative[0]) ? -1 : 0);
  }

  function match(question) {
    if (/不要|别加|别换|取消|移除|删除|是什么意思|怎么画|如何绘制/.test(question)) return '';
    const action = /^看|添加|增加|加个|加一个|加一张|新增|生成|做一[个张]|画|(?:帮|给)我看|看(?:看|一下)|查看|显示|展示|切换|换成|换为|改为|打开|绘制|调出/.test(question);
    const entries = [
      ['sankey', /实时能量流(?:桑基图)?|能量流桑基图|能量流向图|桑基图/],
      ['power-day', /日内发用电(?:曲线)?|发用电(?:对比)?(?:曲线|趋势|图表|图)|(?:今天|今日|昨天|昨日).{0,12}(?:发电.{0,5}用电|用电.{0,5}发电).{0,8}(?:曲线|图)/],
      ['storage-day', /储能充放电(?:趋势|曲线|图)?(?!设置|策略|参数|计划)|(?:储能|电池).{0,8}(?:充放电趋势|充放电曲线|SOC曲线|电量曲线)|充放电(?:曲线|图)/i],
      ['revenue-week', /(?:近|最近|过去)[七7]天.{0,7}收益(?:柱状图)?|(?:本周|这周|一周).{0,6}收益(?:柱状图|图表|趋势)|收益柱状图/]
    ];
    const candidate = entries.map(([id, re]) => ({ id, found: re.exec(question) }))
      .filter(item => item.found).sort((a, b) => b.found.index - a.found.index)[0];
    if (candidate && (action || question.trim().replace(/[。！!？?]$/, '') === candidate.found[0])) return candidate.id;
    if (!action) return '';
    if (/运营分析|运营报告卡片/.test(question)) return 'operations';
    if (/(?:光功率|光伏(?:发电)?功率).{0,8}(?:折线图|曲线图|曲线)/.test(question)) return 'pv';
    return '';
  }

  function dailyData(pid, requestedDay, refresh) {
    const history = global.SolarHistory;
    if (!historyReady && !history?.generatedAt && !history?.datasets.length) return { message: '正在加载历史仿真数据…' };
    const datasets = history.datasets.filter(item => item.plantId === pid);
    const date = (validDate(requestedDay) ? requestedDay : '') || datasets.flatMap(item => item.daily || [])
      .filter(day => day.complete === true && validDate(day.date)).map(day => day.date).sort().at(-1);
    if (!date) return { message: '暂无完整的逐小时仿真记录。' };
    const month = date.slice(0, 7);
    if (!datasets.some(item => item.month === month)) return { date, message: date + ' 暂无逐小时仿真记录。' };
    const key = JSON.stringify([pid, month]);
    let saved = monthCache.get(key);
    if (!saved || saved.version !== history.generatedAt || (saved.retryAt && Date.now() >= saved.retryAt)) {
      saved = { version: history.generatedAt };
      monthCache.set(key, saved);
      global.WorkspaceClient.request('history/' + encodeURIComponent(pid) + '/' + month, { signal: AbortSignal.timeout(10000) })
        .then(result => { saved.hourly = result.hourly || []; })
        .catch(() => { saved.retryAt = Date.now() + 30000; })
        .finally(refresh);
    }
    if (saved.retryAt) return { date, message: '历史数据读取失败，稍后会自动重试。' };
    if (!saved.hourly) return { date, message: '正在读取 ' + date + ' 的逐小时数据…' };
    const hours = Array(24).fill(null);
    for (const row of saved.hourly) {
      if (row.date !== date || !Number.isInteger(row.hour) || row.hour < 0 || row.hour > 23 ||
        !Number.isFinite(row.minutes) || row.minutes <= 0) continue;
      hours[row.hour] = row;
    }
    const count = hours.filter(Boolean).length;
    if (!count) return { date, message: date + ' 暂无逐小时仿真记录。' };
    return { date, hours, partial: count < 24 || hours.some(row => row && row.minutes < 59.99) };
  }

  function line(points, color, filled, baseline) {
    const segments = [];
    let previous;
    for (const point of points) {
      if (point && !previous) segments.push([]);
      if (point) segments.at(-1).push(point);
      previous = point;
    }
    return segments.map(segment => {
      const start = segment[0];
      const end = segment.at(-1);
      const d = 'M' + segment.map(([x, y]) => x + ' ' + y).join(' L');
      const area = filled && segment.length > 1 ?
        '<path d="' + d + ' V' + baseline + ' H' + start[0] + ' Z" fill="url(#' + filled + ')"/>' : '';
      return area + '<path class="pc-line pc-' + color + '" d="' + d + '"/>' +
        (segment.length === 1 ? '<circle class="pc-mark pc-' + color + '" cx="' + start[0] + '" cy="' + start[1] + '" r="3"/>' : '');
    }).join('');
  }

  function renderPower({ date, hours, partial }) {
    const mapped = key => hours.map(row => {
      const value = row?.totals?.[key];
      return Number.isFinite(value) && value >= 0 ? value * 60 / row.minutes : null;
    });
    const solar = mapped('dayPv');
    const load = mapped('dayLoad');
    const values = [...solar, ...load].filter(Number.isFinite);
    if (!values.length) return empty(date + ' 暂无可绘制的发用电功率。');
    const ceiling = extent(values, 1), floor = 127;
    const y = value => floor - 101 * value / ceiling;
    const points = values => values.map((value, hour) => Number.isFinite(value) ? [45.5 + 11 * hour, y(value)] : null);
    let content = gradient('pc-solar-gradient', 'solar') + tick(7, 14, 'kW', 'start');
    for (const value of [0, ceiling / 2, ceiling]) content += rule(y(value)) + tick(34, y(value) + 4, num(value), 'end');
    content += timeTicks(147) + line(points(solar), 'solar', 'pc-solar-gradient', floor) + line(points(load), 'load');
    hours.forEach((row, hour) => {
      if (!row) return;
      const labels = [solar[hour], load[hour]].map((value, index) => Number.isFinite(value) ?
        (index ? '负载 ' : '光伏 ') + num(value) + ' kW' : '').filter(Boolean);
      if (labels.length) content += withTitle('rect', 'x="' + (40 + 11 * hour) + '" y="20" width="11" height="108" fill="transparent"',
        String(hour).padStart(2, '0') + ':00 · ' + labels.join(' · '));
    });
    return source(date + ' · 逐小时平均功率 · 历史仿真') +
      metrics(metric('光伏峰值', max(solar.filter(Number.isFinite)), 'kW', 'solar'), metric('负载峰值', max(load.filter(Number.isFinite)), 'kW', 'load')) +
      plot(154, '逐小时光伏发电与负载用电功率', content) +
      (partial || values.length < 48 ? hint('图中保留缺测时段。') : '');
  }

  function renderStorage({ date, hours, partial }) {
    const validSoc = value => Number.isFinite(value) && value >= 0 && value <= 100;
    const soc = hours.map(row => validSoc(row?.socEnd) ? row.socEnd : null);
    const charges = hours.map(row => row?.totals?.dayChg);
    const discharges = hours.map(row => row?.totals?.dayDis);
    const energyValues = [...charges, ...discharges].filter(value => Number.isFinite(value) && value >= 0);
    const socValues = soc.filter(Number.isFinite);
    if (!socValues.length && !energyValues.length) return empty(date + ' 暂无可绘制的储能数据。');
    const ceiling = extent(energyValues, 1);
    const y = value => 81 - .62 * value;
    const baseline = 135, span = 26;
    let content = gradient('pc-soc-gradient', 'battery') + tick(9, 14, '%', 'start');
    for (const value of [0, 50, 100]) content += rule(y(value)) + tick(34, y(value) + 4, value, 'end');
    content += line(soc.map((value, hour) => value === null ? null : [40 + 11 * (hour + Math.min(60, hours[hour].minutes) / 60), y(value)]),
      'battery', 'pc-soc-gradient', 81);
    content += tick(3, 96, 'kWh', 'start') + rule(baseline - span) + rule(baseline, 'zero') + rule(baseline + span) +
      tick(34, baseline - span + 4, '+' + num(ceiling), 'end') + tick(34, baseline + 4, '0', 'end') +
      tick(34, baseline + span + 4, '−' + num(ceiling), 'end');
    hours.forEach((row, hour) => {
      if (!row) return;
      const label = String(hour).padStart(2, '0') + ':00';
      if (soc[hour] !== null) content += withTitle('rect',
        'x="' + (40 + 11 * hour) + '" y="18" width="11" height="64" fill="transparent"', label + ' 时段末电量 ' + num(soc[hour]) + '%');
      [charges[hour], discharges[hour]].forEach((value, index) => {
        if (!Number.isFinite(value) || value <= 0) return;
        const height = value / ceiling * span;
        content += withTitle('rect', 'class="pc-mark pc-' + (index ? 'discharge' : 'charge') + '" x="' + (42 + 11 * hour) +
          '" y="' + (index ? baseline : baseline - height) + '" width="7" height="' + height + '" rx="1.5"',
        label + ' ' + (index ? '放电 ' : '充电 ') + num(value) + ' kWh');
      });
    });
    return source(date + ' · 历史仿真') + metrics(
      metric(partial ? '最新记录电量' : '日末电量', partial ? socValues.at(-1) : soc.at(-1), '%', 'battery'),
      metric('时段末最高电量', max(socValues), '%')) +
      '<div class="pc-legend"><span><i class="pc-charge"></i>充电</span><span><i class="pc-discharge"></i>放电</span></div>' +
      plot(189, '上图为时段末电池电量，下图为逐小时充放电量', content + timeTicks(182)) +
      (partial || socValues.length < 24 || energyValues.length < 48 ? hint('本日部分时段或指标缺测。') : '');
  }

  function revenue(pid, plant) {
    const history = global.SolarHistory;
    if (!historyReady && !history?.generatedAt && !history?.datasets.length) return empty('正在加载历史仿真数据…');
    const byDate = new Map();
    const datasets = history.datasets.filter(item => item.plantId === pid);
    for (const record of datasets) {
      for (const day of record.daily || []) {
        if (day.complete === true && validDate(day.date)) byDate.set(day.date, day.totals?.dayRev);
      }
    }
    const end = [...byDate.keys()].sort().at(-1);
    if (!end) return empty('暂无完整的每日收益记录。');
    const rows = Array.from({ length: 7 }, (_, index) => {
      const date = offsetDate(end, index - 6);
      return { date, value: byDate.get(date) };
    });
    const available = rows.filter(row => Number.isFinite(row.value));
    if (!available.length) return empty('这七天没有可展示的收益记录。');
    const peak = available.reduce((best, row) => row.value > best.value ? row : best);
    const total = available.reduce((sum, row) => sum + row.value, 0);
    const currency = plant?.tariff?.cur || plant?.tariff?.sym || 'CNY';
    const high = extent(available.map(row => row.value), 1);
    const low = available.some(row => row.value < 0) ? -extent(available.map(row => -row.value), 1) : 0;
    const y = value => 131 - (value - low) * 102 / (high - low);
    let content = '';
    for (const value of new Set([low, 0, high / 2, high])) content += rule(y(value), value === 0 ? 'zero' : 'grid') +
      tick(34, y(value) + 4, Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }).format(value), 'end');
    rows.forEach(({ date, value }, index) => {
      const x = 58 + 38 * index;
      content += tick(x, 150, date.slice(5).replace('-', '/'));
      if (!Number.isFinite(value)) return;
      const top = Math.min(y(0), y(value));
      const bar = 'class="pc-mark pc-revenue' + (value === peak.value ? ' pc-peak' : '') + '" x="' + (x - 10) + '" y="' + top +
        '" width="20" height="' + Math.abs(y(value) - y(0)) + '" rx="3"';
      content += value === 0 ? withTitle('circle', 'class="pc-mark pc-revenue" cx="' + x + '" cy="' + y(0) + '" r="2"', date + ' · 0 ' + currency) :
        withTitle('rect', bar, date + ' · ' + num(value) + ' ' + currency);
    });
    return source(rows[0].date + ' 至 ' + end + ' · 历史仿真') +
      metrics(metric(available.length === 7 ? '累计收益' : '有记录日累计收益', total, currency), metric('单日最高', peak.value, currency)) +
      plot(158, '每日收益，最高值以实色标出', content) +
      hint('最高收益日 ' + peak.date.slice(5) + ' · ' + num(peak.value) + ' ' + currency +
        (available.length < 7 ? ' · ' + (7 - available.length) + ' 天缺测' : ''));
  }

  function sankey(plant, stale) {
    if (!plant || ![plant.pv, plant.load, plant.bat, plant.grid].every(Number.isFinite)) return empty('暂无功率数据，等待仿真台更新。');
    const inputs = [['光伏发电', plant.pv, 'solar'], ['储能放电', plant.bat, 'battery'], ['电网购电', plant.grid, 'grid-power']].filter(row => row[1] > 0);
    const outputs = [['负载用电', plant.load, 'load'], ['储能充电', -plant.bat, 'battery'],
      ['余电上网', -plant.grid, 'grid-power'], ['限发', plant.curtail, 'discharge']].filter(row => row[1] > 0);
    const sum = rows => rows.reduce((total, row) => total + row[1], 0);
    const scale = 100 / Math.max(sum(inputs), sum(outputs));
    const localTime = [plant.local?.date, plant.local?.clock].filter(Boolean).join(' ');
    const caption = source((stale ? '最后快照' : '仿真快照') + (localTime ? ' · ' + localTime : '') + ' · 功率 kW');
    if (!inputs.length && !outputs.length) return caption + empty('当前没有功率流动。');
    const h = Math.max(140, Math.max(inputs.length, outputs.length) * 40);
    function ribbons(rows, incoming) {
      const step = h / Math.max(rows.length, 1);
      const gap = 10;
      let bus = (h - sum(rows) * scale) / 2;
      let side = (h - sum(rows) * scale - (rows.length - 1) * gap) / 2;
      const labels = [];
      const shapes = rows.map(([label, value, color], index) => {
        const center = (index + .5) * step;
        const height = value * scale;
        const left = incoming ? side : bus, right = incoming ? bus : side;
        const from = incoming ? 6 : 98, to = incoming ? 102 : 194, mid = (from + to) / 2;
        const id = 'pc-flow-' + (incoming ? 'in' : 'out') + index;
        const path = 'M' + from + ' ' + left + ' C' + mid + ' ' + left + ' ' + mid + ' ' + right + ' ' + to + ' ' + right +
          ' V' + (right + height) + ' C' + mid + ' ' + (right + height) + ' ' + mid + ' ' + (left + height) + ' ' + from + ' ' + (left + height) + ' Z';
        labels.push('<div style="top:' + center + 'px"><span>' + label + '</span><strong>' + num(value) + ' <small>kW</small></strong></div>');
        bus += height;
        side += height + gap;
        return '<defs><linearGradient id="' + id + '"><stop class="pc-' + color + '" stop-opacity="' + (incoming ? '.70' : '.28') +
          '"/><stop class="pc-' + color + '" offset="1" stop-opacity="' + (incoming ? '.28' : '.70') + '"/></linearGradient></defs>' +
          withTitle('path', 'd="' + path + '" fill="url(#' + id + ')"', label + ' ' + num(value) + ' kW') +
          '<rect class="pc-mark pc-' + color + '" x="' + (incoming ? 0 : 194) + '" y="' + (side - height - gap) +
          '" width="6" height="' + height + '" rx="2"/>';
      }).join('');
      return { shapes, labels: '<div class="pc-flow-labels">' + labels.join('') + '</div>' };
    }
    const inbound = ribbons(inputs, true), outbound = ribbons(outputs, false);
    return caption + '<div class="pc-flow-header"><span>供电来源</span><span>电站母线</span><span>功率去向</span></div>' +
      '<div class="pc-flow" style="height:' + h + 'px">' + inbound.labels +
      '<svg viewBox="0 0 200 ' + h + '" preserveAspectRatio="none" aria-hidden="true">' + inbound.shapes + outbound.shapes +
      '<rect class="pc-mark pc-load" x="97" y="' + (h - 100) / 2 + '" width="6" height="100" rx="3"/></svg>' +
      outbound.labels + '</div>';
  }

  function render(id, { pid, plant, day, stale, refresh }) {
    if (id === 'sankey') return sankey(plant, stale);
    if (id === 'revenue-week') return revenue(pid, plant);
    const data = dailyData(pid, day, refresh);
    if (data.message) return empty(data.message);
    return id === 'power-day' ? renderPower(data) : renderStorage(data);
  }

  global.PlantCharts = Object.freeze({ match, resolveDay, render });
})(globalThis);
