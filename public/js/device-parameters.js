(function(){
  'use strict';
  const KEY='xy-device-parameters:';
  const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;};
  const button=(text,fn,cls='')=>{const node=el('button',cls,text);node.type='button';node.onclick=fn;return node;};
  const layer=el('section','dp-layer');layer.hidden=true;layer.setAttribute('aria-label','设备参数设置');
  document.querySelector('.screen').append(layer);
  let plant=null,mode='storage',draft={},dismissed='',panel=null;
  let socRevision=0,socNoticeDismissed=false;
  let assistant,notice;
  function socBounds(){
    const live=PLANTS.find(candidate=>candidate.id===plant.id)||plant;
    return EssSocModel.bounds({socMin:live.socMin??10,socMax:live.socMax});
  }
  function limits(){return mode==='storage'?{charge:plant.batKw||100,discharge:plant.batKw||100,target:socBounds().max}:{output:plant.invKw||100,reactive:100};}
  function defaults(){
    if(mode!=='storage')return {output:plant.invKw||100,reactive:0};
    const {min,max}=socBounds();
    return {charge:plant.batKw||100,discharge:plant.batKw||100,target:Math.min(max,Math.max(min,90))};
  }
  function fields(){return mode==='storage'?[['charge','最大充电功率','kW'],['discharge','最大放电功率','kW'],['target','目标 SOC','%']]:[['output','最大有功功率','kW'],['reactive','无功功率比例','%']];}
  function read(){try{return {...defaults(),...JSON.parse(localStorage.getItem(KEY+plant.id+':'+mode))};}catch{return defaults();}}
  function issues(){
    const max=limits();
    const min=mode==='storage'?socBounds().min:0;
    return fields().filter(([key])=>!Number.isFinite(draft[key])||draft[key]<0||draft[key]>max[key]||key==='target'&&(!Number.isInteger(draft[key])||draft[key]<min)).map(([key,label,unit])=>({
      key,label,unit,limit:max[key],recommended:key==='target'?Math.max(min,Math.min(90,max[key])):max[key],
      invalid:!Number.isFinite(draft[key])||draft[key]<0||key==='target'&&(!Number.isInteger(draft[key])||draft[key]<min)
    }));
  }
  function socAdvice(){
    if(mode!=='storage'||draft.target!==100)return null;
    const bounds=socBounds();
    if(bounds.min===100&&bounds.max===100)return null;
    return EssSocModel.advice(draft,{socMin:bounds.min,socMax:bounds.max});
  }
  function refresh(){
    if(layer.hidden||!assistant)return;
    assistant.hidden=Boolean(panel);
    const issue=issues()[0];
    const advice=socAdvice();
    const showSoc=advice&&!socNoticeDismissed;
    const showIssue=issue&&!(advice&&issue.key==='target')&&JSON.stringify(draft)!==dismissed;
    if(!showSoc&&!showIssue){
      notice.hide();
    }else if(showSoc){
      const limited=advice.bounds.max<100;
      const title=limited?'目标 SOC 超出设备上限':'目标 SOC 调到了 100%';
      const summary=limited?'这台设备最高允许 '+advice.bounds.max+'%。':'日常使用可考虑留一点余量。';
      notice.show(title,summary,openSocAdvice);
    }else{
      const summary=issue.label+'需在 '+(issue.key==='target'?socBounds().min:0)+'–'+issue.limit+' '+issue.unit+' 范围内。';
      notice.show(recommendationLabel(issue)+'需要调整',summary,()=>ask(true,false));
    }
  }
  function setDraft(key,value){
    if(Object.is(draft[key],value))return;
    draft[key]=value;
    dismissed='';
    if(key==='target'){
      socRevision++;
      socNoticeDismissed=false;
    }
  }
  function load(){
    draft=read();dismissed='';socRevision++;
    socNoticeDismissed=mode==='storage'&&draft.target===100&&socBounds().max===100;
    render();
  }
  function open(pid,deviceMode){
    const candidate=PLANTS.find(p=>p.id===pid)||PLANTS.find(p=>p.name==='苏州仿真电站')||PLANTS[0];
    if(!candidate){toast('请等待仿真管理端发布电站数据');return;}
    closeAppMenu();closeXY();plant=candidate;mode=deviceMode==='inverter'?'inverter':'storage';layer.hidden=false;load();
  }
  function close(){panel?.remove();panel=null;layer.hidden=true;}
  function openSocAdvice(){
    const advice=socAdvice();
    if(!advice||layer.hidden)return;
    const revision=socRevision;
    socNoticeDismissed=true;
    refresh();
    const suggested=advice.recommended;
    const {min,max}=advice.bounds,canKeep=max===100;
    const message=canKeep
      ?`如果是日常使用，可以先试试 ${suggested}%，给电池留一点余量。如果是为了临时备电，可以保留 100%。`
      :`这台设备允许的目标 SOC 是 ${min}%–${max}%，需要先调整才能保存。日常使用可以参考 ${suggested}%。`;
    SolarReminders.openPrepared('parameters-soc:'+plant.id+':'+revision+':'+min+':'+max,'目标 SOC 设为 100% 合适吗？',()=>{
      const reply=addMsg('ai',message);
      const card=el('section','dp-soc-advice');
      card.append(el('h3','','目标 SOC 建议'));
      const comparison=el('dl','dp-soc-comparison');
      for(const [label,value] of [['当前草稿',100],['日常参考',suggested]]){
        const item=el('div');item.append(el('dt','',label),el('dd','',value+'%'));comparison.append(item);
      }
      function returnToDraft(value){
        const latest=socAdvice();
        if(layer.hidden||revision!==socRevision||latest?.bounds.min!==min||latest?.bounds.max!==max){
          toast('参数已变化，请查看最新建议');return;
        }
        const target=layer.querySelector('#dp-target');
        if(value!==undefined){
          target.value=value;
          target.dispatchEvent(new Event('input'));
        }
        closeXY();
        target.focus({preventScroll:true});
        if(value!==undefined)toast(value===100?'已保留 100%，请核对后保存':'已回填 '+value+'%，请核对后保存');
      }
      const actions=el('div','dp-actions');
      actions.append(button(canKeep?'保留 100%':'返回修改',()=>returnToDraft(canKeep?100:undefined)),button('回填 '+suggested+'%',()=>returnToDraft(suggested),'dp-primary'));
      card.append(comparison,actions,el('p','dp-muted','回到参数页核对后保存。'));
      reply.querySelector('.bubble').append(card);
      return reply;
    },'小源根据当前设置发起 · '+plant.name);
  }
  function row(key,label,unit){
    const field=el('label','dp-field'),input=el('input'),wrap=el('span','dp-value');
    const min=key==='target'?socBounds().min:0,max=limits()[key];
    input.id='dp-'+key;input.type='number';input.min=min;input.max=max;input.step='1';input.value=draft[key];input.setAttribute('aria-label',label);
    const range=el('small','dp-range');
    range.id='dp-range-'+key;input.setAttribute('aria-describedby',range.id);
    const sync=()=>{
      const issue=issues().some(item=>item.key===key);
      input.setAttribute('aria-invalid',String(issue));range.classList.toggle('dp-range-warning',issue);
      range.textContent=key==='target'&&draft[key]>max?'设备允许的 SOC 上限为 '+max+'%':'合理区间 '+min+'–'+max+' '+unit;
    };
    input.oninput=()=>{setDraft(key,input.valueAsNumber);sync();refresh();};
    sync();
    const description=el('span','dp-description');description.append(el('span','',label),range);field.append(description);wrap.append(input,el('span','',unit));field.append(wrap);return field;
  }
  function renderAssistant(){
    assistant=el('div','dp-assistant');
    notice=SolarReminders.createRecommendationBubble();
    const launcher=button('',()=>ask(true),'xy-ball-fab dp-assistant-launcher');
    launcher.setAttribute('aria-label','小源');
    const art=el('span','xy-ball-art');art.setAttribute('aria-hidden','true');
    art.innerHTML=xyBallSVG('dp-launcher');launcher.append(art);
    assistant.append(notice.element,launcher);
    return assistant;
  }
  function render(){
    layer.replaceChildren();
    const header=el('header','dp-top'),back=button('‹',close,'dp-back');
    back.setAttribute('aria-label','返回上一级');header.append(back,el('span','','设备参数设置'));
    const body=el('div','dp-body'),station=el('div','dp-station');
    station.append(el('span','dp-station-icon','▥'),el('div','',plant.name),el('small','','运行参数演示'));
    const tabs=el('div','dp-tabs');
    for(const [id,label]of [['storage','储能'],['inverter','逆变器']]){
      const tab=button(label,()=>{mode=id;load();});tab.setAttribute('aria-pressed',String(mode===id));tabs.append(tab);
    }
    const card=el('section','dp-card');
    card.append(el('h3','',mode==='storage'?'储能系统运行参数':'逆变器运行参数'));
    if(mode==='storage'){
      const soc=el('div','dp-soc');soc.append(el('span','','当前 SOC'),el('strong','',Number.isFinite(plant.soc)?Math.round(plant.soc)+'%':'—'));card.append(soc);
    }
    for(const field of fields())card.append(row(...field));
    const max=limits();
    card.append(el('p','dp-muted','设备额定功率 '+(mode==='storage'?max.charge:max.output)+' kW'));
    const tools=el('div','dp-tools');tools.append(button('演示超限提醒',()=>{
      const key=mode==='storage'?'charge':'output';
      setDraft(key,Math.round(limits()[key]*1.5));
      panel?.remove();panel=null;
      closeXY();render();
    }));
    if(mode==='storage')tools.append(button('目标SOC设置',()=>{const pid=plant.id;close();globalThis.EssSocSettings?.open(pid);}));
    const footer=el('footer','dp-footer');footer.append(button('保存参数',save,'dp-primary'));
    body.append(station,tabs,card,tools);layer.append(header,body,renderAssistant(),footer);refresh();
  }
  function recommend(){for(const issue of issues())setDraft(issue.key,issue.recommended);panel?.remove();panel=null;render();toast('已回填推荐值，请核对后保存');}
  function save(){
    if(issues().length){diagnose();return false;}
    try{localStorage.setItem(KEY+plant.id+':'+mode,JSON.stringify(draft));}
    catch{toast('当前浏览器无法保存参数');return false;}
    socNoticeDismissed=true;refresh();toast('设备参数已保存');return true;
  }
  function recommendationLabel(issue){
    return {charge:'充电功率',discharge:'放电功率',target:'目标 SOC',output:'有功功率',reactive:'无功功率比例'}[issue.key];
  }
  function explanation(issue){
    if(issue.invalid)return '当前数值不在有效范围内，请调整到允许区间。';
    if(issue.key==='target')return '当前目标 SOC 超出设备设置上限，建议调整至允许范围内。';
    if(issue.key==='reactive')return '当前无功比例超出允许范围，建议调整至 100% 以内。';
    return '当前设备额定功率为 '+issue.limit+' '+issue.unit+'，建议'+recommendationLabel(issue)+'不超过设备允许的最大值。';
  }
  function resultCard(invalid,onApply){
    const box=el('section','dp-result');
    box.append(el('p','dp-warning','检测到'+recommendationLabel(invalid[0])+'配置超出设备允许范围'));
    for(const issue of invalid){
      const result=el('div','dp-result-item');
      result.append(el('p','dp-current','当前设置 '+(Number.isFinite(draft[issue.key])?draft[issue.key]:'未填写')+' '+issue.unit),
        el('p','',explanation(issue)));
      const advice=el('section','dp-advice');
      advice.append(el('small','','✓ AI 建议'),el('strong','dp-recommend','推荐'+recommendationLabel(issue)+' '+issue.recommended+' '+issue.unit),
        el('p','dp-muted','原因 '+(issue.invalid?'当前参数数值无效':issue.key==='target'?'当前设备 SOC 上限限制':issue.key==='reactive'?'当前无功功率比例范围限制':'当前设备额定功率限制')),
        el('p','dp-muted','预计影响 '+(issue.invalid?'无效参数将无法保存。':'超限配置可能无法执行，或触发设备保护。')));
      result.append(advice);box.append(result);
    }
    const detail=el('details','dp-detail');
    const summary=el('summary','','查看详细诊断');
    detail.append(summary);
    for(const issue of invalid){
      detail.append(el('p','',issue.label+'允许区间 '+(issue.key==='target'?socBounds().min:0)+'–'+issue.limit+' '+issue.unit+'。建议将当前值调整为 '+issue.recommended+' '+issue.unit+'。'));
    }
    const actions=el('div','dp-actions');
    const detailsButton=button('查看详细诊断',()=>{detail.open=!detail.open;detailsButton.setAttribute('aria-expanded',String(detail.open));});
    detailsButton.setAttribute('aria-expanded','false');
    actions.append(detailsButton,button('采用推荐值',onApply,'dp-primary'));
    box.append(detail,actions);return box;
  }
  function diagnose(){
    const invalid=issues();
    if(!invalid.length){ask();return;}
    panel?.remove();panel=el('div','dp-modal');
    const box=el('section','dp-diagnosis');box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','小源参数诊断');
    const header=el('header'),heading=el('span','dp-result-heading');
    heading.append(el('strong','','✦ AI 参数助手'),el('small','dp-check-status','已结合设备参数检查'));
    header.append(heading,button('×',()=>{dismissed=JSON.stringify(draft);panel.remove();panel=null;refresh();}));
    box.append(header,resultCard(invalid,recommend));
    panel.append(box);layer.append(panel);refresh();
  }
  function ask(fromBubble=false,includeSoc=true){
    if(includeSoc&&socAdvice()){openSocAdvice();return;}
    const invalid=issues(),device=mode==='storage'?'储能':'逆变器';
    if(fromBubble){
      const issue=invalid[0],value=issue&&draft[issue.key];
      const question=plant.name+'的'+device+'参数，'+(issue?issue.label+(Number.isFinite(value)?'设为 '+value+' '+issue.unit:'还未填写')+'，该怎么调整？':'帮我检查一下当前设置。');
      SolarReminders.openPrepared('parameters:'+plant.id+':'+mode+':'+JSON.stringify([draft,limits()]),question,()=>parameterAnswer(invalid));
    }else{
      openXY();document.getElementById('xy-intro').classList.add('hide');document.getElementById('xy-chat').classList.add('on');
      parameterAnswer(invalid);
    }
  }
  function parameterAnswer(invalid){
    const reply=addMsg('ai',plant.name+' · '+(mode==='storage'?'储能':'逆变器')+'参数诊断');
    const bubble=reply.querySelector('.bubble');
    if(invalid.length){
      const origin=JSON.stringify([plant.id,mode,draft]);
      bubble.append(resultCard(invalid,()=>{if(layer.hidden||origin!==JSON.stringify([plant.id,mode,draft])){toast("参数已变化，请查看最新建议");return;}recommend();closeXY();}));
    }else{
      bubble.append(el('p','','当前参数均在设备允许范围内。可以继续设置参数，或返回参数页保存。'));
    }
    const actions=el('div','dp-actions');actions.append(button('返回参数页',closeXY));
    bubble.append(actions);return reply;
  }
  function handle(q){
    if(/打开.*设备参数|设备参数设置演示/.test(q)){open();return true;}
    if(layer.hidden)return false;
    const match=/(最大充电功率|最大放电功率|目标\s*SOC|最大有功功率|无功功率比例).{0,8}?(-?\d+(?:\.\d+)?)/i.exec(q);
    if(match){
      const field=fields().find(([,label])=>label.replace(/\s/g,'').toLowerCase()===match[1].replace(/\s/g,'').toLowerCase());
      if(!field){addMsg('ai','请先切换到相应设备的参数页。');return true;}
      setDraft(field[0],Number(match[2]));render();ask();return true;
    }
    if(/^(采用推荐值|应用推荐值|按推荐值设置)[。！!\s]*$/.test(q)){recommend();addMsg('ai','已将推荐值回填到参数页，请返回核对后保存。');return true;}
    if(/^保存参数[。！!\s]*$/.test(q)){if(issues().length)ask(false,false);else if(save())addMsg('ai','设备参数已保存。');return true;}
    if(/这个参数|参数.*(为什么|合理|诊断)|为什么.*(功率|限值)/.test(q)){ask();return true;}
    return false;
  }
  layer.addEventListener('keydown',event=>{if(event.key==='Escape'){if(panel){panel.remove();panel=null;refresh();}else close();}});
  const entry=el('a','','设备参数设置演示 ›');entry.href='#device-parameters';entry.setAttribute('role','menuitem');
  entry.onclick=event=>{event.preventDefault();open();};document.getElementById('app-more-menu').append(entry);
  globalThis.DeviceParameterDemo=Object.freeze({open,handle,refresh});
})();
