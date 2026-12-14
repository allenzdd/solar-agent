(function (global) {
  'use strict';
  const card = document.getElementById('ai-credits');
  if (!card) return;
  const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 });
  const resetDate = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric' });
  const closureDate = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const points = tokens => number.format(tokens / 1000);
  const notice = card.querySelector('#ai-credit-notice');
  const continued = card.querySelector('#ai-credit-continued');
  const body = card.querySelector('#ai-credit-body');
  const status = card.querySelector('#ai-credit-status');
  const bar = card.querySelector('progress');
  const keepGoing = card.querySelector('#ai-credit-continue');
  const openBill = card.querySelector('#ai-credit-open-bill');
  const storageKey = 'solar-credit-acknowledged';
  let acknowledgement, summary, requestInFlight;

  function acknowledgedCycle() {
    try { return localStorage.getItem(storageKey) || acknowledgement; }
    catch { return acknowledgement; }
  }

  function render(value) {
    summary = value;
    const exhausted = value.usedTokens >= value.limitTokens;
    const acknowledged = acknowledgedCycle() === value.month + ':' + value.cycle;
    const [year, month] = value.month.split('-');
    const fields = {
      month: year + ' 年 ' + Number(month) + ' 月',
      used: points(value.usedTokens),
      limit: points(value.limitTokens),
      remaining: points(value.remainingTokens),
      overage: points(value.overageTokens),
      reset: resetDate.format(new Date(value.resetsAt)),
    };
    for (const field of card.querySelectorAll('[data-credit]')) field.textContent = fields[field.dataset.credit];
    bar.max = value.limitTokens;
    bar.value = Math.min(value.usedTokens, bar.max);
    card.classList.toggle('credits-exhausted', exhausted);
    notice.hidden = !exhausted || acknowledged;
    continued.hidden = !exhausted || !acknowledged;
    card.querySelector('#ai-credit-near').hidden = exhausted || value.usedTokens < value.limitTokens * 0.8;
    body.hidden = false;
    status.textContent = '';
  }

  function refresh() {
    if (!requestInFlight) {
      requestInFlight = WorkspaceClient.request('credits', { signal: AbortSignal.timeout(8000) })
        .then(render)
        .catch(() => { status.textContent = '暂时无法刷新积分用量，下次打开时重试。'; })
        .finally(() => { requestInFlight = null; });
    }
    return requestInFlight;
  }

  keepGoing.addEventListener('click', () => {
    if (!summary) return;
    acknowledgement = summary.month + ':' + summary.cycle;
    try { localStorage.setItem(storageKey, acknowledgement); } catch {}
    render(summary);
    continued.focus();
  });
  const visible = () => !document.hidden && document.getElementById('page-me').classList.contains('active');
  document.addEventListener('visibilitychange', () => { if (visible()) void refresh(); });
  window.addEventListener('focus', () => { if (visible()) void refresh(); });

  function answer(row, usage) {
    if (!row || !usage) return;
    let label = row.querySelector(':scope > .xy-credit-usage');
    if (!label) {
      label = document.createElement('small');
      label.className = 'xy-credit-usage';
      row.append(label);
    }
    const settled = usage.status === 'settled' && Number.isSafeInteger(usage.tokens) && usage.tokens >= 0;
    label.textContent = settled ? '本次消耗 ' + points(usage.tokens) + ' 积分' : '本次积分用量暂不可用';
    label.dataset.tokens = settled ? String(usage.tokens) : '';
    const chat = row.parentElement;
    if (chat && chat.scrollHeight - chat.clientHeight - chat.scrollTop <= 40) chat.scrollTop = chat.scrollHeight;
    if (usage.summary && visible()) void refresh();
  }

  function monthLabel(value) {
    const [year, month] = value.split('-');
    return year + ' 年 ' + Number(month) + ' 月';
  }

  function billPeriod(question) {
    const query = question.replace(/\s/g, '');
    if (/电费账单|用电账单/.test(query)) return null;
    const explicit = /(?:AI|小源|积分)(?:的)?(?:月度|使用)?账单|月度(?:AI|小源|积分)账单/i.test(query);
    const usage = /使用情况|使用详情|使用记录|使用统计|使用量|用量|用了|用掉|使用了|用过几次|消耗|耗了|花了|花掉|用完|剩多少|使用次数|积分明细|积分余额/i.test(query);
    if (!explicit && !(/AI|小源|积分/i.test(query) && usage)) return null;
    if (!explicit && !/积分|(?:AI|小源)(?:的)?(?:使用情况|使用详情|使用记录|使用统计|使用量|用量)/i.test(query)
        && /电站|发电|用电|储能|千瓦时|kWh/i.test(query)) return null;
    const fullDate = /(\d{4})\s*(?:年|[-/])\s*(\d{1,2})(?:月|\b)/.exec(query);
    if (fullDate) return fullDate[1] + '-' + fullDate[2].padStart(2, '0');
    const datedMonth = /(?:(今年|去年))?(\d{1,2})月(?:份)?/.exec(query);
    if (datedMonth) {
      const mode = datedMonth[1] === '今年' ? 'year' : datedMonth[1] === '去年' ? 'last-year' : 'recent';
      return mode + '-' + datedMonth[2].padStart(2, '0');
    }
    return /上(?:一|个)?月/.test(query) ? 'previous' : 'current';
  }

  function fetchBill(period, signal) {
    const timeout = AbortSignal.timeout(8000);
    return WorkspaceClient.request('credits/bill?month=' + encodeURIComponent(period), {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function billValue(value, showExample, simulated) {
    const section = element('section', '', 'ai-bill-value');
    section.append(element('h4', 'AI 带来的价值'));
    const metrics = element('dl', '', 'ai-bill-value-metrics');
    const money = cents => '¥' + (cents / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const hours = minutes => number.format(minutes / 60) + ' 小时';
    const unavailable = '暂无可估算数据';
    for (const [label, amount, format] of [
      ['预计节省电费', value?.electricityCents, money],
      ['预计节省运维工时', value?.maintenanceMinutes, hours],
      ['预计节省运营工时', value?.operationsMinutes, hours],
    ]) {
      const row = element('div');
      row.append(element('dt', label), element('dd', Number.isFinite(amount) ? format(amount) : unavailable));
      metrics.append(row);
    }
    section.append(metrics);

    const closures = value?.closures || [];
    const completed = element('details', '', 'ai-bill-value-details');
    completed.append(element('summary', '已闭环事项 · ' + number.format(closures.length) + ' 项'));
    if (closures.length) {
      const list = element('ul');
      for (const item of closures) {
        const time = item.completedAt ? ' · ' + closureDate.format(new Date(item.completedAt)) : '';
        list.append(element('li', item.plantName + ' · ' + item.title + time));
      }
      completed.append(list);
    } else {
      completed.append(element('p', '该月暂无收到执行成功回执的储能策略。'));
    }
    section.append(completed);

    const basis = element('details', '', 'ai-bill-value-details');
    basis.append(element('summary', simulated ? '查看演示测算依据' : '查看统计口径'));
    if (simulated) {
      basis.append(
        element('p', '电费：同站、同时段和相同电价下，园区站预计节省 ¥218.40，仓储站预计节省 ¥168.00。'),
        element('p', '运维：故障排查与告警分析，人工基准 10.5 小时，演示投入 2 小时。'),
        element('p', '运营：月报与收益分析，人工基准 7.5 小时，演示投入 1.5 小时。'));
    } else {
      basis.append(
        element('p', '节电费按同站、同时段和相同负载、电价比较基准与优化方案。'),
        element('p', '节省工时按同类任务的人工处理基准减去实际人工投入，运维和运营各自统计。'),
        element('p', '闭环按仿真管理端确认策略执行成功的时间归档，同一电站的同一方案当月只记一次。'));
    }
    section.append(basis);
    if (showExample && !simulated) {
      const demo = element('details', '', 'ai-bill-value-details');
      demo.append(element('summary', '查看价值演示示例'),
        element('p', '以下为示例测算，与实际账单分开。'),
        element('p', '预计节省电费 ¥35 · 同一时段基准电费 ¥120，优化方案 ¥85。'),
        element('p', '预计节省运维工时 2 小时 · 排查人工基准 3 小时，对比实际人工投入 1 小时。'),
        element('p', '预计节省运营工时 1.5 小时 · 报告人工基准 2 小时，对比实际人工投入 0.5 小时。'));
      section.append(demo);
    }
    return section;
  }

  function monthlyCard(bill, compact = false) {
    const section = element('section', '', 'ai-monthly-bill');
    const heading = element('header', '', 'ai-bill-head');
    heading.append(element('h3', '小源 AI 月度账单'), element('p', monthLabel(bill.month) + ' · 共享用量'));
    if (!compact) section.append(heading);
    if (bill.status === 'future') {
      section.append(element('p', '这个月份还没有开始。', 'ai-bill-note'));
      return section;
    }
    const simulated = bill.status === 'demo';
    const available = simulated || bill.status === 'tracked';
    const usage = element('section', '', 'ai-bill-usage');
    usage.append(element('h4', '使用汇总'));
    if (simulated) usage.append(element('p', '模拟演示 · 本月超额账单快照', 'ai-bill-demo-label'));
    const total = element('p', simulated ? '模拟 AI 消耗' : '实际 AI 消耗', 'ai-bill-total');
    total.append(element('strong', available ? points(bill.usedTokens) + ' 积分' : '—'));
    const list = element('dl', '', 'ai-bill-metrics');
    for (const [label, value] of [
      ['基础用量', points(bill.baseTokens) + ' 积分'], ['超额体验', points(bill.overageTokens) + ' 积分'],
      ['智能问答', number.format(bill.questions) + ' 次'], ['完成 AI 任务', number.format(bill.tasks) + ' 次'],
      ['实际支付', '¥' + number.format(bill.paidCents / 100)],
    ]) {
      const item = element('div');
      item.append(element('dt', label), element('dd', available || label === '实际支付' ? value : '—'));
      list.append(item);
    }
    usage.append(total, list);
    if (!available) usage.append(element('p', '该月暂无使用记录。月度账单从功能上线后开始累计。', 'ai-bill-note'));
    const taskParts = [
      ['自定义技能', bill.taskCounts.skill],
      ['媒体与账单分析', bill.taskCounts.vision],
      ['报告生成', bill.taskCounts.report],
    ].filter(([, count]) => count > 0);
    if (bill.usageDetails?.length) {
      const breakdown = element('details', '', 'ai-bill-value-details ai-bill-usage-details');
      breakdown.open = true;
      breakdown.append(element('summary', '使用详情'));
      const rows = element('ul', '', 'ai-bill-usage-list');
      const names = { question: '智能问答', skill: '自定义技能', vision: '媒体与账单分析', report: '报告生成' };
      for (const item of bill.usageDetails) {
        const row = element('li');
        const title = element('div', '', 'ai-bill-usage-row');
        title.append(element('strong', names[item.kind]), element('span', number.format(item.count) + ' 次 · ' + points(item.tokens) + ' 积分'));
        row.append(title, element('p', item.examples));
        rows.append(row);
      }
      breakdown.append(rows);
      usage.append(breakdown);
    } else if (taskParts.length) {
      const tasks = element('ul', '', 'ai-bill-task-list ai-bill-note');
      for (const [label, count] of taskParts) tasks.append(element('li', label + ' ' + number.format(count) + ' 次'));
      usage.append(tasks);
    }
    if (bill.firstTrackedMonth) usage.append(element('p', '统计从账单功能开始记录时算起。', 'ai-bill-note'));
    if (bill.missingUsage) usage.append(element('p', number.format(bill.missingUsage) + ' 次完成请求暂缺模型用量，已计入次数。', 'ai-bill-note'));
    section.append(usage, billValue(bill.value, compact, simulated));
    return section;
  }

  const dialog = element('dialog', '', 'ai-bill-dialog');
  dialog.setAttribute('aria-labelledby', 'ai-bill-dialog-title');
  dialog.setAttribute('aria-modal', 'true');
  dialog.innerHTML = '<div class="ai-bill-panel"><header class="ai-bill-dialog-head"><div><h2 id="ai-bill-dialog-title">小源 AI 月度账单</h2><p>共享用量 · 北京时间</p></div><form method="dialog"><button type="submit" autofocus>关闭</button></form></header>'
    + '<label class="ai-bill-month-picker" hidden>统计月份 <select></select></label><div class="ai-bill-result" aria-live="polite"></div></div>';
  const screen = card.closest('.screen');
  screen.append(dialog);
  const picker = dialog.querySelector('label');
  const selector = picker.querySelector('select');
  const result = dialog.querySelector('.ai-bill-result');
  const closeBill = dialog.querySelector('button');
  let inertPeers = [];
  let billRequest;

  async function loadBill(period) {
    billRequest?.abort();
    const request = billRequest = new AbortController();
    result.textContent = '正在读取月度账单…';
    try {
      const { bill, months } = await fetchBill(period, request.signal);
      if (request.signal.aborted) return;
      selector.replaceChildren(...months.map(month => new Option(monthLabel(month), month)));
      selector.value = bill.month;
      picker.hidden = false;
      result.replaceChildren(monthlyCard(bill, true));
    } catch {
      if (request.signal.aborted) return;
      const retry = element('button', '重试');
      retry.type = 'button';
      retry.addEventListener('click', () => void loadBill(period));
      result.replaceChildren(element('p', '暂时无法读取月度账单。'), retry);
    }
  }

  openBill?.addEventListener('click', () => {
    if (dialog.open) return;
    picker.hidden = true;
    dialog.show();
    inertPeers = [...screen.children].filter(node => node !== dialog && !node.inert);
    for (const node of inertPeers) node.inert = true;
    closeBill.focus();
    void loadBill('current');
  });
  selector.addEventListener('change', () => void loadBill(selector.value));
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
    } else if (event.key === 'Tab') {
      const controls = [...dialog.querySelectorAll('button:not([disabled]), select:not([disabled]), summary')]
        .filter(node => node.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  });
  dialog.addEventListener('close', () => {
    billRequest?.abort();
    for (const node of inertPeers) node.inert = false;
    inertPeers = [];
    openBill?.focus({ preventScroll: true });
  });

  async function answerBill(question, period) {
    const conversation = convoId, controller = new AbortController();
    const row = addMsg('ai', '', true), bubble = row.querySelector('.bubble');
    abortCtl = controller;
    setGenerating(true);
    try {
      const { bill } = await fetchBill(period, controller.signal);
      if (conversation !== convoId) return;
      controller.signal.throwIfAborted();
      const chat = row.parentElement, follow = isNearChatEnd(chat);
      const content = monthlyCard(bill);
      bubble.classList.remove('typing');
      bubble.replaceChildren(content);
      if (follow && chat.offsetHeight) {
        const viewport = chat.getBoundingClientRect();
        const scale = viewport.height / chat.offsetHeight || 1;
        chat.scrollTop += (row.getBoundingClientRect().top - viewport.top) / scale;
      }
      const text = ['tracked', 'demo'].includes(bill.status)
        ? monthLabel(bill.month) + (bill.status === 'demo' ? '模拟 AI 账单：' : '共享 AI 账单：') + '消耗 ' + points(bill.usedTokens) + ' 积分，问答 ' + bill.questions + ' 次，任务 ' + bill.tasks + ' 次。'
        : monthLabel(bill.month) + '暂无月度账单数据。';
      convo.history.push({ role: 'user', content: question }, { role: 'assistant', content: text });
    } catch (error) {
      if (conversation !== convoId) return;
      setBubbleText(row, controller.signal.aborted ? '已停止查询账单。'
        : error.status === 400 ? error.message : '暂时无法读取月度账单，请稍后重试。');
    } finally {
      if (abortCtl === controller) {
        abortCtl = null;
        setGenerating(false);
      }
    }
  }

  function handleBill(question) {
    const period = billPeriod(question);
    if (!period) return false;
    void answerBill(question, period);
    return true;
  }

  global.SolarCredits = Object.freeze({ refresh, answer, handleBill });
})(globalThis);
