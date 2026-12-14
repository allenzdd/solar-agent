(function (global) {
  'use strict';
  const shade = document.getElementById('chat-skill-sheet');
  const form = shade.querySelector('form');
  const fields = form.querySelector('.skill-fields');
  const preview = form.querySelector('.skill-query');
  const submit = form.querySelector('.skill-send');
  const closeButton = form.querySelector('.skill-close');
  let key, opener;
  let disabledSiblings = [];

  const goals = {
    backup: '停电备电', holiday: '节假日模式', life: '延长电池寿命', profit: 'SOC 约束内收益优先', arbitrage: '谷充峰放'
  };
  function field(label, name, type, value, attrs = {}) {
    const wrapper = document.createElement('label');
    wrapper.textContent = label;
    const node = document.createElement(type === 'select' ? 'select' : 'input');
    node.name = name;
    node.required = true;
    if (type === 'select') {
      for (const [v, title] of value) node.add(new Option(title, v));
    } else {
      node.type = type;
      Object.assign(node, attrs);
      node.value = value;
    }
    wrapper.append(node);
    fields.append(wrapper);
    return node;
  }
  function chooseStation() {
    const stations = PLANTS.length ? PLANTS.map(p => [p.name,p.name]) : [['演示电站','演示电站']];
    const choice = field('电站', 'station', 'select', stations);
    if (stations.some(([name]) => name === xyScope)) choice.value = xyScope;
  }
  function setGoal(mode) {
    for (const button of fields.querySelectorAll('[data-goal]')) {
      button.setAttribute('aria-pressed', String(button.dataset.goal === mode));
    }
    fields.dataset.goal = mode;
    for (const input of fields.querySelectorAll('[data-mode]')) {
      input.disabled = mode !== input.dataset.mode;
      input.parentElement.hidden = input.disabled;
    }
    update();
  }
  function build(initial) {
    if (key === 'design') {
      if (!Object.keys(initial).length) initial=global.SolarDesignModel.defaults;
      field('项目地址','location','text',initial.location ?? '',{required:false,maxLength:60,placeholder:'输入城市、区县或详细地址'});
      field('屋顶面积（㎡）','area','number',initial.area ?? '',{required:false,min:10,max:100000000,step:'any'});
      field('年度用电量（度）','load','number',initial.annualLoad ?? '',{required:false,min:1,max:100000000000,step:'any'});
    } else if (key === 'report') {
      field('每月几号','day','number',3,{min:1,max:31,step:1});
      field('推送时间（北京时间）','time','time','08:00');
    } else {
      chooseStation();
      if (key === 'battery') {
        const group = document.createElement('div');
        group.className = 'skill-goals';
        group.setAttribute('role','group');
        group.setAttribute('aria-label','优化目标');
        for (const [mode,label] of Object.entries(goals)) {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.goal = mode;
          button.textContent = label;
          button.onclick = () => setGoal(mode);
          group.append(button);
        }
        fields.append(group);
        field('停电开始（时）','start','number',10,{min:0,max:23,step:1}).dataset.mode = 'backup';
        field('恢复供电（时）','end','number',16,{min:1,max:24,step:1}).dataset.mode = 'backup';
        field('从明天起放假（天）','holidayDays','number',3,{min:1,max:30,step:1}).dataset.mode = 'holiday';
        const defaults = global.StrategyDemoModel.defaults('profit');
        field('SOC 下限（%）','socMin','number',defaults.min,{min:0,max:100,step:0.1}).dataset.mode = 'profit';
        field('SOC 上限（%）','socMax','number',defaults.max,{min:0,max:100,step:0.1}).dataset.mode = 'profit';
        setGoal('profit');
      }
    }
  }
  function update() {
    const v = name => form.elements.namedItem(name).value;
    let query, hint;
    if (key === 'design') {
      const parts = ['请生成光储定容报告'];
      if (v('location').trim()) parts.push('项目地址「'+v('location').trim()+'」');
      if (v('area')) parts.push('屋顶面积 '+Number(v('area'))+' ㎡');
      if (v('load')) parts.push('年用电量 '+Number(v('load'))+' 度');
      hint = '屋顶面积和年用电量至少填写一项。';
      form.elements.namedItem('area').setCustomValidity(v('area') || v('load') ? '' : hint);
      query = parts.join('，')+'。';
    }
    if (key === 'report') query = `请每月${v('day')}号 ${v('time')} 在小源里推送上月运营报告。`;
    if (key === 'health') query = `请对「${v('station')}」进行逆变器健康诊断。`;
    if (key === 'battery') {
      const mode = fields.dataset.goal;
      const end = form.elements.namedItem('end');
      end.setCustomValidity(mode === 'backup' && Number(v('end')) <= Number(v('start')) ? '恢复供电时间应晚于停电开始时间' : '');
      const upper = form.elements.namedItem('socMax');
      upper.setCustomValidity('');
      if (mode === 'profit') {
        hint = 'SOC 上下限须在 0%–100% 之间，至少相差 5 个百分点。';
        if (upper.valueAsNumber - form.elements.namedItem('socMin').valueAsNumber < 5) upper.setCustomValidity(hint);
      }
      const goal = {
        backup: `明天${v('start')}点到${v('end')}点停电，给我多留备用电`,
        holiday: `明天工厂放假${v('holidayDays')}天`,
        life: '我想电池寿命长一点，你帮我重新设置下充放电策略。',
        profit: `储能SOC在${v('socMin')}~${v('socMax')}区间之内收益最优，帮我设置下`,
        arbitrage: '请生成谷充峰放策略，比较低谷充电和高峰放电的节费效果。'
      };
      query = `针对「${v('station')}」，${goal[mode]}`;
    }
    const valid = Array.from(form.elements).every(control => !control.willValidate || control.validity.valid);
    preview.textContent = valid ? query : hint || '请补全有效参数后发送。';
    submit.disabled = !valid;
  }
  function close() {
    shade.hidden = true;
    disabledSiblings.forEach(e => { e.inert = false; });
    disabledSiblings = [];
    if (opener?.isConnected) opener.focus();
  }
  function open(skill, initial = {}) {
    if (!shade.hidden) return;
    key = skill;
    opener = document.activeElement;
    fields.replaceChildren();
    form.querySelector('h2').textContent = welcomeSkills.find(([id]) => id === key)[1];
    build(initial);
    update();
    shade.hidden = false;
    disabledSiblings = Array.from(shade.parentElement.children).filter(e => e !== shade && !e.inert);
    disabledSiblings.forEach(e => { e.inert = true; });
    closeButton.focus();
  }
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  form.addEventListener('submit', event => {
    event.preventDefault();
    update();
    if (submit.disabled || !canAskWelcome()) return;
    const query = preview.textContent;
    close();
    askAI(query);
  });
  closeButton.onclick = close;
  shade.onclick = event => { if (event.target === shade) close(); };
  shade.onkeydown = event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key !== 'Tab') return;
    const controls = [...form.querySelectorAll('button,input,select')].filter(el => !el.disabled && el.getClientRects().length);
    if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1).focus(); }
    else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
  };
  global.ChatSkillSheet = { open };
})(globalThis);
