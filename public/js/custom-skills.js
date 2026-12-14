(function(){
  'use strict';
  const M=globalThis.CustomSkillModel,H=globalThis.HouseholdSkill,HM=globalThis.HouseholdSkillModel,S=globalThis.ShellySkill,KEY='xy-installer-skills-v1';
  if(!M||!document.getElementById('xiaoyuan'))return;
  let plants=[],layer,view='list',focusBefore,saveFailed=false,refreshScope,shortcutOpen=false,refreshShortcut;
  function readSkills(){try{const stored=JSON.parse(localStorage.getItem(KEY));return Array.isArray(stored)?stored.filter(s=>s&&s.id!=='installer-compare').map(M.normalize).filter(s=>!M.validate(s).length).slice(0,24):[];}catch{return [];}}
  let skills=readSkills();
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const button=(text,fn,cls='')=>{const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;};
  const tell=text=>{if(typeof toast==='function')toast(text);};
  function save(){try{localStorage.setItem(KEY,JSON.stringify(skills));saveFailed=false;}catch{saveFailed=true;tell('存储不可用，技能仅在当前页面保留');}globalThis.OwnerMemory?.render();}
  function cachedPlants(){return typeof PLANTS!=='undefined'&&Array.isArray(PLANTS)?PLANTS:[];}
  async function refreshPlants(signal){try{const result=await WorkspaceClient.request('state',{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(6000)]):AbortSignal.timeout(6000)});plants=result.snapshot?.plants||[];return true;}catch{if(!plants.length)plants=cachedPlants();return false;}}
  function inert(on){[...layer.parentElement.children].filter(e=>e!==layer).forEach(e=>{e.inert=on;});}
  function close(){
    if(!layer||layer.hidden)return;
    layer.hidden=true;
    inert(false);
    const fallback=document.getElementById('sk-shortcut-toggle');
    const target=focusBefore&&layer.parentElement.contains(focusBefore)?focusBefore:fallback;
    target?.focus({preventScroll:true});
  }
  function shell(title,back){
    layer.replaceChildren();
    const head=el('header','sk-header');
    const exit=button(back?'‹ 返回':'关闭',back||close,'sk-text');
    head.append(exit,el('strong','',title));
    if(back&&back!==close)head.append(button('关闭',close,'sk-text'));
    const body=el('div','sk-body');
    layer.append(head,body);
    exit.focus();
    return body;
  }
  function list(){
    view='list';refreshScope=null;const body=shell('我的 Skill');
    body.append(button('＋ 创建 Skill',()=>create(),'sk-primary'));
    if(H&&skills.some(s=>s.enabled&&s.household))body.append(button('按日期预览家庭策略',()=>calendar(list),'sk-secondary'));
    if(!skills.length)body.append(el('p','sk-note','还没有技能，创建一个你经常会用到的任务吧。'));
    skills.forEach(s=>{
      const card=el('section','sk-library-card'),top=el('div','sk-row');top.append(el('span','sk-icon','✦'),el('strong','',s.name),el('small',s.enabled?'sk-status':'sk-status off',s.enabled?'已启用':'未启用'));card.append(top,el('p','sk-note',s.description||'按自定义提示词执行任务'));
      if(!s.general)card.append(el('div','sk-chips',s.household?(s.household.scene==='holiday'?`${s.household.from} 至 ${s.household.to} · 仿真预览`:`每周${s.household.scene==='weekday'?'一至五':'六、日'} · 仿真预览`):s.shelly?houseName(s.plants[0]):`近 ${s.days} 天 · ${s.plants.length?s.plants.length+' 个电站':'全部电站'}`));
      const actions=el('div','sk-actions');actions.append(button('在对话中运行',()=>invoke(s),'sk-primary'),button('编辑',()=>edit(s),'sk-secondary'));card.append(actions);
      const manage=el('div','sk-actions sk-manage');manage.append(button('复制创建',()=>edit({...s,id:'',name:s.name+' · 副本'}),'sk-text'),button(s.enabled?'停用':'启用',()=>{s.enabled=!s.enabled;save();list();},'sk-text'),button('删除',()=>{skills=skills.filter(x=>x.id!==s.id);save();list();tell('已删除技能');},'sk-text'));card.append(manage);body.append(card);
    });
    const how=el('section','sk-help');how.append(el('strong','','在对话里按名称调用'),el('p','','在小源里输入「运行技能：」和 Skill 名称，即可调用已保存的 Skill。'),el('p','sk-note',saveFailed?'本次配置仅在当前页面保留。':'技能配置保存在当前浏览器，刷新后可继续使用。'));body.append(how);
  }
  function field(parent,label,value,tag='input'){
    const wrap=el('label','sk-field'),input=el(tag);wrap.append(el('span','',label));if(tag==='input')input.type='text';input.value=String(value??'');wrap.append(input);parent.append(wrap);return input;
  }
  function saveDraft(draft,fresh,returnTo){
    const errors=M.validate(draft);if(skills.some(x=>x.id!==draft.id&&x.name===draft.name))errors.push('已有同名技能，请换一个名称');if(fresh&&skills.length>=24)errors.push('最多保留 24 个技能，请先删除不再使用的技能');
    if(!errors.length){skills=skills.filter(x=>x.id!==draft.id).concat(draft);save();returnTo();tell('技能已保存，可在小源中按名称调用');}
    return errors;
  }
  function editorActions(form, error, preview, renderPreview, label='创建 Skill'){
    error.setAttribute('role','alert');
    preview.setAttribute('aria-live','polite');
    const actions=el('div','sk-actions sk-create-actions');
    const submit=el('button','sk-primary',label);
    submit.type='submit';
    actions.append(button('预览配置',()=>{
      preview.replaceChildren();
      renderPreview();
      if(preview.children.length)preview.scrollIntoView?.({block:'nearest'});
    },'sk-secondary'),submit);
    form.append(error,actions,preview);
    form.addEventListener('input',()=>{
      error.textContent='';
      preview.replaceChildren();
    });
  }
  function taskName(task){
    const phrase=task.trim().split(/[，。！？；,\n]/,1)[0].replace(/^(请帮我|帮我|请)\s*/,'').trim();
    return phrase.slice(0,32) || '通用 Skill';
  }
  function generalEditor(parent,{original,sentence='',save}){
    const form=el('form','sk-form'),details=el('details','sk-create-details');
    parent.append(form);
    const task=field(form,'描述任务',original?.prompt??sentence,'textarea');
    task.rows=4;
    task.maxLength=4000;
    task.placeholder='例如：对比苏州和三亚电站近 30 天的发电表现，用表格列出差异，再给出三条巡检建议。';
    details.append(el('summary','','Skill 名称（选填）'));
    const name=field(details,'Skill 名称',original?.name);
    name.maxLength=32;
    name.placeholder='留空自动命名';
    form.append(details);
    const error=el('p','sk-error'),preview=el('section','sk-create-preview');
    function read(){
      const prompt=task.value.trim();
      if(!prompt){error.textContent='请描述这个 Skill 要完成的任务。';task.focus();return null;}
      error.textContent='';
      return M.normalize({...original,name:name.value.trim()||taskName(prompt),description:prompt,prompt,general:true});
    }
    editorActions(form,error,preview,()=>{
      const draft=read();
      if(draft)preview.append(el('strong','',draft.name),el('p','',draft.prompt));
    },original?.id?'保存 Skill':'创建 Skill');
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const draft=read();
      if(draft)error.textContent=save(draft).join('。');
    });
  }
  function create({type='general',sentence='',returnTo=list}={}){
    view='edit';
    const body=shell('创建 Skill',returnTo);
    body.className+=' sk-create';
    body.append(el('p','sk-note','保存后，可在小源里按名称调用。'));
    const choices=el('section','sk-create-choices'),tabs=el('div','sk-create-types');
    tabs.setAttribute('role','group');
    tabs.setAttribute('aria-label','选择 Skill 类型');
    choices.append(el('h3','','选择类型'),tabs);
    body.append(choices);
    const panels=new Map(),buttons=new Map();
    const conversation=convoId;
    const types=[['general','通用 Skill']];
    if(H)types.push(['household','家庭光储充']);
    if(S)types.push(['shelly','家居设备']);

    function select(next){
      if(!panels.has(next)){
        const panel=el('section','sk-create-panel');
        body.append(panel);
        const request=next===type?sentence:'';
        let update;
        if(next==='household'){
          panel.append(el('h3','','配置家庭光储充'));
          update=H.editor(panel,{
            scene:HM.sceneFrom(request)||'weekday',sentence:request,plants,createActions:editorActions,
            save:draft=>saveDraft(M.normalize(draft),true,returnTo)
          });
        }else if(next==='shelly'){
          panel.append(el('h3','','配置家居设备'));
          update=S.edit(panel,{
            plants,activeHouse:typeof xyScope==='string'?xyScope:'',question:request,createActions:editorActions,
            save:input=>{
              const draft=M.normalize(input);
              return saveDraft(draft,true,()=>showShellyCreated(draft,request,conversation));
            }
          });
        }else{
          generalEditor(panel,{sentence:request,save:draft=>saveDraft(draft,true,returnTo)});
        }
        panels.set(next,{panel,update});
      }
      for(const [key,entry] of panels)entry.panel.hidden=key!==next;
      for(const [key,control] of buttons)control.setAttribute('aria-pressed',String(key===next));
    }
    for(const [key,label] of types){
      const control=button(label,()=>select(key),'sk-create-type');
      buttons.set(key,control);
      tabs.append(control);
    }
    select(buttons.has(type)?type:'general');
    refreshScope=()=>{for(const {update} of panels.values())update?.(plants);};
  }
  function householdEditor({scene,sentence,original,returnTo=list,back=returnTo}){
    view='edit';
    const body=shell(original?.id?'编辑家庭光储充 Skill':'创建家庭光储充 Skill',back);
    const update=H.editor(body,{scene,sentence,original,plants,save:draft=>saveDraft(M.normalize(draft),!original?.id,returnTo)});
    refreshScope=()=>update(plants);
  }
  function calendar(back,plant){
    view='calendar';
    const update=H.calendar(shell('按日期预览家庭策略',back),()=>skills,plant,plants);
    refreshScope=()=>update(plants);
  }
  function edit(original,returnTo=list){
    if(original?.household){householdEditor({original,returnTo});return;}
    if(original?.shelly&&S){shellyEditor(original,returnTo);return;}
    const fresh=!original.id;
    view='edit';
    const body=shell(fresh?'复制 Skill':'编辑 Skill',returnTo);
    if(original.general){
      refreshScope=null;
      generalEditor(body,{original,save:draft=>saveDraft(draft,fresh,returnTo)});
      return;
    }
    const s=M.normalize(original),form=el('form','sk-form');body.append(form);
    const name=field(form,'技能名称',s.name);name.maxLength=32;name.required=true;
    const description=field(form,'一句话说明',s.description);description.maxLength=100;description.placeholder='这个技能能帮你做什么';
    const prompt=field(form,'详细提示词',s.prompt,'textarea');prompt.maxLength=4000;prompt.rows=7;prompt.required=true;prompt.placeholder='描述要完成的任务、分析方法和期望输出。例如：汇总所选电站的运行情况，列出需要关注的问题，并生成三条巡检建议。';
    const days=field(form,'周期',s.days,'select');[7,30,90].forEach(n=>{const option=el('option','',`近 ${n} 天`);option.value=String(n);days.append(option);});days.value=String(s.days);
    const scope=el('section','sk-scope-field');scope.append(el('h4','','参与的电站'));const selected=new Set(s.plants),choices=el('div','sk-options');scope.append(choices);form.append(scope);
    function plantChoices(){
      choices.replaceChildren();const all=el('label','sk-check'),allInput=el('input');allInput.type='checkbox';allInput.checked=!selected.size;all.append(allInput,el('span','','全部电站'));choices.append(all);
      allInput.addEventListener('change',()=>{if(allInput.checked)selected.clear();plantChoices();});
      plants.forEach(p=>{const row=el('label','sk-check'),check=el('input');check.type='checkbox';check.checked=selected.has(p.id);check.addEventListener('change',()=>{if(check.checked)selected.add(p.id);else selected.delete(p.id);plantChoices();});row.append(check,el('span','',p.name));choices.append(row);});
      if(!plants.length)choices.append(el('p','sk-note','暂未读到电站列表，可先选择全部电站。'));
    }
    refreshScope=plantChoices;plantChoices();
    const error=el('p','sk-error');error.setAttribute('role','alert');form.append(error);const submit=el('button','sk-primary','保存技能');submit.type='submit';form.append(submit);
    form.addEventListener('submit',event=>{
      event.preventDefault();const draft=M.normalize({...s,name:name.value,description:description.value,prompt:prompt.value,days:Number(days.value),plants:[...selected]});
      error.textContent=saveDraft(draft,fresh,returnTo).join('；');
    });
  }
  function openLayer(renderView){
    const assistant=document.getElementById('xiaoyuan');
    if(!assistant.matches('.open'))openXY();
    focusBefore=document.activeElement;
    plants=cachedPlants();
    if(!layer){layer=el('section','sk-layer');layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');layer.setAttribute('aria-label','自定义技能');assistant.append(layer);
      layer.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();return;}if(e.key!=='Tab')return;const nodes=[...layer.querySelectorAll('button,input,textarea,select')].filter(n=>!n.disabled&&n.getClientRects().length),first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}});
    }
    layer.hidden=false;
    inert(true);
    renderView();
    void refreshPlants().then(()=>{if(!layer.hidden)refreshScope?.();});
  }
  function open(){openLayer(list);}
  function houseName(id){return id==='shelly-demo'?'家庭演示电站 · 模拟设备':plants.find(p=>p.id===id)?.name||'家庭电站';}
  function shellyEditor(original,returnTo=list){
    view='edit';
    const body=shell(original.id?'编辑家居设备 Skill':'复制家居设备 Skill',returnTo);
    refreshScope=S.edit(body,{original,plants,activeHouse:typeof xyScope==='string'?xyScope:'',save:(input,run)=>{
      const draft=M.normalize(input);
      return saveDraft(draft,!original.id,run?()=>invoke(draft):returnTo);
    }});
  }
  function createShellyInChat(question){
    const id=convoId,started=performance.now();
    const row=addMsg('ai',''),host=el('section','sk-result');
    row.querySelector('.bubble').append(host);
    host.append(el('h3','','智能家居设备'));
    let saved=false;
    const update=S.edit(host,{
      plants:plants.length?plants:cachedPlants(),activeHouse:typeof xyScope==='string'?xyScope:'',question,createActions:editorActions,
      save:input=>{
        if(saved||id!==convoId)return [];
        const draft=M.normalize(input);
        return saveDraft(draft,true,()=>{saved=true;showShellyCreated(draft,question,id,host);});
      }
    });
    void refreshPlants().then(()=>{if(!saved&&id===convoId)update(plants);});
    showAnswerTime(row,started);
    const chat=document.getElementById('xy-chat');
    if(chat)chat.scrollTop=chat.scrollHeight;
  }
  function showShellyCreated(draft,question,id,existingHost){
    close();
    if(id!==convoId)return;
    const started=performance.now();
    const chat=document.getElementById('xy-chat');
    document.getElementById('xy-intro')?.classList.add('hide');
    chat?.classList.add('on');
    const row=existingHost?null:addMsg('ai',''),host=existingHost||el('section','sk-result');
    if(row)row.querySelector('.bubble').append(host);
    const runNow=()=>{if(id===convoId)void run(draft,question||'运行技能：'+draft.name);};
    host.replaceChildren(el('h3','','已保存「'+draft.name+'」'),el('p','sk-note',houseName(draft.plants[0])),button('查找设备',runNow,'sk-primary'));
    if(row)showAnswerTime(row,started);
    if(chat)chat.scrollTop=chat.scrollHeight;
  }
  function openShellyDevices(plant){
    if(!S)return;
    openLayer(()=>{
      view='devices';refreshScope=null;
      const body=shell('家庭设备',close);
      const ids=plant?[plant]:[...new Set(skills.filter(s=>s.shelly).map(s=>s.plants[0]))];
      if(!ids.length){
        body.append(el('p','sk-note','先创建家居设备 Skill 并选择家庭电站。'),button('创建 Skill',()=>create({type:'shelly',returnTo:()=>openShellyDevices(plant)}),'sk-primary'));
        return;
      }
      const scope=field(body,'家庭电站',ids[0],'select'),listHost=el('div');
      ids.forEach(id=>{const option=el('option','',houseName(id));option.value=id;scope.append(option);});
      scope.value=ids[0];body.append(listHost);
      const show=()=>{const target=el('div');listHost.replaceChildren(target);void S.showDevices(target,scope.value);};
      scope.addEventListener('change',show);show();
    });
  }
  function createFromShortcut(options={}){
    if(!shortcutOpen){
      shortcutOpen=true;
      refreshShortcut?.();
    }
    openLayer(()=>create({...options,returnTo:close}));
  }
  function invoke(s){
    if(!s.enabled){tell('请先启用这个技能');return;}
    if(typeof generating!=='undefined'&&generating){tell('请等待当前回答完成后再运行技能');return;}
    if(document.getElementById('xy-input').value.trim()||(typeof pendingImgs!=='undefined'&&pendingImgs.length)||globalThis.ProductionStrategy?.hasFile()){tell('请先发送或清空输入框中的内容和附件');return;}
    shortcutOpen=false;globalThis.OwnerMemory?.render();close();askAI('运行技能：'+s.name);
  }
  function renderShortcut(heading,container,rerender){
    refreshShortcut=rerender;
    const toggle=button('',()=>{shortcutOpen=!shortcutOpen;rerender();document.getElementById('sk-shortcut-toggle')?.focus();},'om-compact-label sk-shortcut-toggle');
    toggle.id='sk-shortcut-toggle';toggle.append(el('span','','我的 Skill'),el('span','sk-shortcut-count',String(skills.length)),el('span','om-chevron',shortcutOpen?'⌃':'›'));
    toggle.setAttribute('aria-label',shortcutOpen?'收起我的 Skill':'展开我的 Skill');toggle.setAttribute('aria-expanded',String(shortcutOpen));toggle.setAttribute('aria-controls','sk-shortcut-panel');const badge=heading.querySelector('.om-sample-label');if(badge)heading.insertBefore(toggle,badge);else heading.append(toggle);
    const panel=el('section','sk-shortcut-panel');panel.id='sk-shortcut-panel';panel.hidden=!shortcutOpen;panel.setAttribute('aria-label','我的全部技能');
    const head=el('div','om-panel-tools sk-shortcut-tools');
    head.append(button('＋ 创建 Skill',()=>createFromShortcut(),'sk-secondary sk-shortcut-create'));
    if(skills.length)head.append(button('管理技能',open,'om-text-button'));
    panel.append(head);
    const items=el('div','sk-shortcut-items');
    skills.forEach(s=>{const b=button('',()=>invoke(s),'sk-shortcut-item'+(s.enabled?'':' off'));b.title=s.description||s.name;b.setAttribute('aria-label','运行技能：'+s.name+(s.enabled?'':'，未启用'));b.setAttribute('aria-disabled',String(!s.enabled));b.append(el('span','',s.name));if(!s.enabled)b.append(el('small','','未启用'));items.append(b);});
    if(!skills.length)items.append(el('p','sk-note','还没有创建技能。'));
    panel.append(items);container.append(panel);
  }
  async function run(s,question){
    if(generating){tell('请等待当前回答完成后再运行技能');return;}
    if(s.shelly&&S){await runShelly(s,question);return;}
    if(s.household){await runHousehold(s,question);return;}
    const started=performance.now(),id=convoId,controller=new AbortController(),row=addMsg('ai',''),host=el('div','sk-result'),answer=el('div','sk-answer');row.querySelector('.bubble').append(host);
    const head=el('div','sk-result-top');head.append(el('span','sk-eyebrow','✦ 正在运行自定义技能'));if(!s.general)head.append(el('small','sk-status','近 '+s.days+' 天'));host.append(head,el('h3','',s.name),answer);answer.textContent='正在按你的提示词处理…';
    abortCtl=controller;setGenerating(true);let text='',creditUsage;
    try{
      await refreshPlants(controller.signal);if(controller.signal.aborted)throw new DOMException('已停止','AbortError');if(id!==convoId)return;
      text=await SolarApi.chat({messages:M.messages(s,plants,question),signal:controller.signal,maxTokens:2400,usageKind:'skill',onCreditUsage(value){creditUsage=value;},onDelta(value){text=value;if(id===convoId)renderChatMarkdown(answer,value);}});
      if(id!==convoId)return;if(!text)throw new Error('模型未返回结果，请重试');renderChatMarkdown(answer,text);head.children[0].textContent='✦ 自定义技能已完成';
      const details=el('details','sk-method');details.append(el('summary','','查看本次提示词'),el('p','sk-note',s.prompt));host.append(details,button('编辑这个技能',()=>openLayer(()=>edit(s)),'sk-secondary'));
      convo.history.push({role:'user',content:question},{role:'assistant',content:'技能「'+s.name+'」运行结果：\n'+text});showAnswerTime(row,started);globalThis.SolarCredits?.answer(row,creditUsage);
    }catch(error){
      if(id!==convoId)return;const stopped=controller.signal.aborted||error.name==='AbortError';head.children[0].textContent=stopped?'✦ 技能运行已停止':'✦ 技能暂未完成';
      if(text)renderChatMarkdown(answer,text);else answer.textContent=stopped?'已停止技能运行。':error.message||'暂时无法运行技能，请重试。';
      if(!stopped)host.append(button('重试',()=>void run(s,question),'sk-secondary'));showAnswerTime(row,started);
    }finally{if(id===convoId&&abortCtl===controller){abortCtl=null;setGenerating(false);}}
  }
  async function runHousehold(s,question){
    const id=convoId,started=performance.now(),controller=new AbortController(),row=addMsg('ai',''),host=el('div','sk-result');
    row.querySelector('.bubble').append(host);
    host.textContent='正在准备仿真计划…';
    abortCtl=controller;setGenerating(true);
    try{
      if(s.plants.length)await refreshPlants(controller.signal);
      if(id!==convoId)return;
      if(controller.signal.aborted){host.textContent='已停止技能运行。';return;}
      host.replaceChildren();
      const result=H.renderPlan(host,s.name,s.household,plants);
      const actions=el('div','sk-actions');
      actions.append(button('编辑这个技能',()=>openLayer(()=>edit(s)),'sk-secondary'),button('按日期预览',()=>openLayer(()=>calendar(close,s.household.plant)),'sk-secondary'));
      host.append(actions);
      convo.history.push({role:'user',content:question},{role:'assistant',content:result});
    }finally{if(id===convoId&&abortCtl===controller){abortCtl=null;setGenerating(false);showAnswerTime(row,started);}}
  }
  async function runShelly(s,question){
    if(generating)return;
    const id=convoId,started=performance.now(),controller=new AbortController(),row=addMsg('ai',''),host=el('div','sk-result');
    const plant=s.plants[0];
    let details;
    row.querySelector('.bubble').append(host);
    host.textContent='正在查找家庭里的智能家居设备…';
    abortCtl=controller;setGenerating(true);
    try{
      const data=await S.inventory(plant,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])});
      if(id!==convoId||controller.signal.aborted)return;
      S.renderCandidates(host,plant,question,data,{
        deviceName:s.deviceName,
        viewDevices:deviceId=>{
          if(id!==convoId)return;
          if(!details){details=el('section');host.append(details);}
          void S.showDevices(details,plant,typeof deviceId==='string'?deviceId:undefined);
        },
        refresh:()=>{if(!generating&&id===convoId){row.remove();void runShelly(s,question);}},
        onAdded:summary=>{if(id===convoId)convo.history.push({role:'user',content:question},{role:'assistant',content:summary});}
      });
    }catch(cause){
      if(id!==convoId)return;
      host.replaceChildren();
      S.cardHeading(host);
      host.append(el('p','sk-note',controller.signal.aborted?'已停止查找设备。':cause.message||'暂时无法查询家庭设备。'));
      if(!controller.signal.aborted)host.append(button('重新查找',()=>{if(!generating&&id===convoId){row.remove();void runShelly(s,question);}},'sk-secondary'));
    }finally{if(id===convoId&&abortCtl===controller){abortCtl=null;setGenerating(false);showAnswerTime(row,started);}}
  }
  globalThis.CustomSkills={open,close,openShellyDevices,renderShortcut,collapseShortcut(){shortcutOpen=false;},handle(q){
    if(/^(打开|查看|管理)(我的|自定义|小源)?(技能|skill)/i.test(q)){open();return true;}
    if(S&&/^(?:请?帮我|请)?(?:打开|查看|管理)(?:我的)?家庭设备[。！! ]*$/.test(q)){openShellyDevices();return true;}
    const creation=/^(?:请帮我|帮我|请)?(?:创建|新建|自定义)\s*(?:一个|我的)?\s*(.*)$/i.exec(q);
    if(creation){
      const task=creation[1];
      if(/^通用\s*(?:技能|skill)/i.test(task)||/^(?:技能|skill)[：:，,]/i.test(task)){
        createFromShortcut({sentence:task.replace(/^(?:通用\s*)?(?:技能|skill)[\s：:，,。！!]*/i,'').trim()});
        return true;
      }
      if(S&&/shelly|家居设备/i.test(task)&&/设备|技能|skill/i.test(task)){
        createShellyInChat(q);return true;
      }
      if(H&&(/光储充/.test(task)||/^(工作日|周末|长假)策略[。！! ]*$/.test(task)||HM.sceneFrom(task)&&/插枪|家用储能|电车|充电/.test(task))){
        createFromShortcut({type:'household',sentence:q});return true;
      }
      if(/(?:技能|skill)/i.test(task)){
        const sentence=task.replace(/^(?:技能|skill)[\s：:，,。！!]*|(?:的)?(?:技能|skill)[\s。！!]*$/gi,'').trim();
        createFromShortcut({sentence});
        return true;
      }
    }
    const exact=/^(?:运行|使用|执行)(?:技能)?[：:\s]*(.+?)[。！？?\s]*$/.exec(q);
    let s=exact?skills.find(x=>x.name===exact[1]):null;
    if(!s)s=skills.slice().sort((a,b)=>b.name.length-a.name.length).find(x=>q.includes(x.name));
    if(!s&&S&&/(?:添加|加进|加到|加上|接入)/.test(q)&&/shelly|家居设备|烘干机|热泵|洗碗机/i.test(q)&&/^(?:请?帮我|请|把|添加|加进|加到|加上|接入|我想)/.test(q)){
      const available=skills.filter(x=>x.shelly&&x.enabled);
      if(available.length===1)s=available[0];
      else{
        if(!available.length){createShellyInChat(q);return true;}
        const row=addMsg('ai',''),host=el('section','sk-result'),choices=el('div','sk-actions');
        row.querySelector('.bubble').append(host);
        S.cardHeading(host);
        host.append(el('p','sk-note','请选择家庭电站。'),choices);
        const conversation=convoId;
        for(const choice of available)choices.append(button(choice.name+' · '+houseName(choice.plants[0]),()=>{
          if(conversation===convoId&&!generating)void runShelly(choice,q);
        },'sk-secondary'));
        showAnswerTime(row,performance.now());return true;
      }
    }
    if(!s&&/(横向对比.*电站|电站.*横向对比|对比.*[各多所].*电站|各.*电站.*对比)/.test(q))s=skills.find(x=>/横向对比/.test(x.name));
    if(!s)return false;
    if(!s.enabled){const row=addMsg('ai','「'+s.name+'」尚未启用，请先在技能空间中启用。');row.querySelector('.bubble').append(button('管理技能',open,'sk-secondary'));showAnswerTime(row,performance.now());return true;}
    void run(s,q);return true;
  }};
  globalThis.addEventListener?.('storage',e=>{if(e.key!==KEY&&e.key!==null)return;skills=readSkills();globalThis.OwnerMemory?.render();if(layer&&!layer.hidden&&view==='list')list();});
  globalThis.OwnerMemory?.render();
})();
