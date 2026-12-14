const CREDIT_KEY = 'ai-credits';
const CREDIT_LIMIT = 6400000;
const DEMO_OVERAGE = 50000;
const BEIJING_OFFSET = 8 * 60 * 60 * 1000;

function creditMonth(timestamp) {
  return new Date(timestamp + BEIJING_OFFSET).toISOString().slice(0, 7);
}

function currentCredits(document, month) {
  return document?.month === month ? document : { month, usedTokens: 0, cycle: 0 };
}

function creditSummary({ month, usedTokens, cycle }) {
  const [year, monthNumber] = month.split('-').map(Number);
  return {
    month, cycle, usedTokens, limitTokens: CREDIT_LIMIT,
    remainingTokens: Math.max(0, CREDIT_LIMIT - usedTokens),
    overageTokens: Math.max(0, usedTokens - CREDIT_LIMIT),
    resetsAt: new Date(Date.UTC(year, monthNumber, 1) - BEIJING_OFFSET).toISOString(),
  };
}

function billMonth(period, current) {
  const [year, month] = current.split('-').map(Number);
  if (period === 'current') return current;
  if (period === 'previous') return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
  const relative = /^(recent|year|last-year)-(0[1-9]|1[0-2])$/.exec(period);
  if (relative) {
    const [, mode, requested] = relative;
    const offset = mode === 'last-year' || (mode === 'recent' && Number(requested) > month) ? 1 : 0;
    return (year - offset) + '-' + requested;
  }
  if (/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(period)) return period;
  throw Object.assign(new Error('请输入有效的账单月份'), { status: 400 });
}

const BILL_KINDS = ['question', 'skill', 'vision', 'report'];
const emptyBill = () => ({ usedTokens: 0, missingUsage: 0, question: 0, skill: 0, vision: 0, report: 0 });

function demoCreditBill() {
  const usageDetails = [
    { kind: 'question', count: 68, tokens: 510000, examples: '发电与收益查询、储能 SOC 查询、设备状态解读' },
    { kind: 'skill', count: 18, tokens: 3020000, examples: '谷充峰放优化、功率异常诊断、多站告警排查' },
    { kind: 'vision', count: 11, tokens: 880000, examples: '电费账单识别、设备指示灯分析、安装空间评估' },
    { kind: 'report', count: 9, tokens: 2040000, examples: '运营月报、收益对比、光储定容报告' },
  ];
  const closures = [
    { plantName: '园区演示站', title: '谷充峰放策略已应用' },
    { plantName: '仓储演示站', title: '光伏自用优化策略已应用' },
    { plantName: '园区演示站', title: '逆变器温度告警已处理' },
    { plantName: '仓储演示站', title: '储能通讯告警已处理' },
    { plantName: '仓储演示站', title: '光伏出力异常已处理' },
  ];
  return {
    usageDetails,
    data: {
      ...emptyBill(),
      ...Object.fromEntries(usageDetails.map(({ kind, count }) => [kind, count])),
      usedTokens: usageDetails.reduce((sum, detail) => sum + detail.tokens, 0),
    },
    value: { electricityCents: 38640, maintenanceMinutes: 510, operationsMinutes: 360, closures },
  };
}

export async function readCreditBill(store, now, period = 'current') {
  const [saved, workspace] = await Promise.all([store.read(CREDIT_KEY), store.read('workspace')]);
  const current = creditMonth(now());
  const previous = billMonth('previous', current);
  const month = billMonth(period, current);
  const snapshot = saved?.bills?.[month];
  const future = month > current;
  const covered = !future && Boolean(saved?.trackingStartedMonth && month >= saved.trackingStartedMonth);
  const demo = month === current && saved?.demoBillMonth === month ? demoCreditBill() : null;
  const data = demo?.data ?? { ...emptyBill(), ...snapshot };
  const closures = (workspace?.creditBillClosures?.[month] || [])
    .map(({ title, plantName, completedAt }) => ({ title, plantName, completedAt }));
  return {
    currentMonth: current,
    months: [...new Set([current, previous, ...Object.keys(saved?.bills || {}), ...Object.keys(workspace?.creditBillClosures || {})])]
      .filter(value => value <= current).sort().reverse(),
    bill: {
      month, status: demo ? 'demo' : future ? 'future' : covered ? 'tracked' : 'untracked',
      limitTokens: CREDIT_LIMIT, usedTokens: data.usedTokens,
      baseTokens: Math.min(data.usedTokens, CREDIT_LIMIT),
      overageTokens: Math.max(0, data.usedTokens - CREDIT_LIMIT),
      questions: data.question, tasks: data.skill + data.vision + data.report,
      taskCounts: { skill: data.skill, vision: data.vision, report: data.report },
      missingUsage: data.missingUsage, paidCents: 0,
      firstTrackedMonth: !demo && month === saved?.trackingStartedMonth,
      ...(demo ? { usageDetails: demo.usageDetails } : {}),
      value: demo?.value ?? { electricityCents: null, maintenanceMinutes: null, operationsMinutes: null, closures },
    },
  };
}

export function recordCreditBillClosure(document, command) {
  if (command.type !== 'strategy' || command.cancel || command.ok !== true) return;
  const month = creditMonth(command.completedAt);
  const plantName = document.config?.find(plant => plant.id === command.plantId)?.name || '电站';
  const itemKey = JSON.stringify([command.plantId, command.planId]);
  const archive = document.creditBillClosures ||= {};
  const items = archive[month] ||= [];
  if (items.some(item => item.key === itemKey)) return;
  items.push({ key: itemKey, title: '储能策略已应用', plantName, completedAt: command.completedAt });
}

export function creditTokenCount(usage) {
  const valid = value => Number.isSafeInteger(value) && value >= 0;
  if (valid(usage?.total_tokens)) return usage.total_tokens;
  if (valid(usage?.prompt_tokens) && valid(usage?.completion_tokens)) {
    const total = usage.prompt_tokens + usage.completion_tokens;
    if (valid(total)) return total;
  }
  return null;
}

export async function readCredits(store, now) {
  return creditSummary(currentCredits(await store.read(CREDIT_KEY), creditMonth(now())));
}

export async function setDemoCredits(store, action, now) {
  return creditSummary(await store.update(CREDIT_KEY, document => {
    const current = currentCredits(document, creditMonth(now()));
    return {
      ...document,
      ...current,
      usedTokens: action === 'reset' ? 0 : CREDIT_LIMIT + DEMO_OVERAGE,
      demoBillMonth: action === 'exceed' ? current.month : null,
      cycle: current.cycle + Number(action === 'reset'),
    };
  }));
}

export async function settleCredits(store, tokens, now, signal, kind = 'question') {
  if (!store) return undefined;
  if (!BILL_KINDS.includes(kind)) kind = 'question';
  try {
    const document = await store.update(CREDIT_KEY, saved => {
      signal?.throwIfAborted();
      const month = creditMonth(now());
      const current = currentCredits(saved, month);
      const previousBill = saved?.bills?.[month] || emptyBill();
      const bill = {
        ...previousBill,
        usedTokens: previousBill.usedTokens + (tokens ?? 0),
        missingUsage: previousBill.missingUsage + Number(tokens === null),
        [kind]: previousBill[kind] + 1,
      };
      return {
        ...saved, ...current,
        usedTokens: current.usedTokens + (tokens ?? 0),
        trackingStartedMonth: saved?.trackingStartedMonth || month,
        bills: { ...saved?.bills, [month]: bill },
      };
    });
    if (tokens === null) return { status: 'unavailable' };
    return { status: 'settled', tokens, summary: creditSummary(document) };
  } catch {
    return { status: 'unavailable' };
  }
}
