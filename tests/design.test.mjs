import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';
const context=vm.createContext({});vm.runInContext(fs.readFileSync('public/js/design-model.js','utf8'),context);const M=context.SolarDesignModel;
test('Chinese query preserves 10 million annual load and 10 thousand roof area',()=>{const p=M.parse('上海青浦有1万平厂房，年度负载1000万度，给我个设计报告');assert.equal(p.area,10000);assert.equal(p.annualLoad,10000000);assert.equal(p.location,'上海青浦');assert.equal(M.parse('青浦屋顶10,000平方米，年用电量1亿度').annualLoad,100000000);});
test('rounded equipment and all financial flows reconcile',()=>{const r=M.calculate();assert.equal(r.modules,2241);assert.equal(r.pvKw,1299.78);assert.equal(r.generation,r.pvKw*1000);assert.equal(r.selfKwh+r.exportKwh,r.generation);assert.equal(r.pvNet,r.selfKwh*.65+r.exportKwh*.3-r.pvOm);assert.equal(r.pvPayback,r.pvInvestment/r.pvNet);assert.equal(r.storageGross,r.storageDischarge*.95-r.storageCharge*.35);assert.equal(r.totalNet,r.pvNet+r.storageNet);assert.ok(r.invKw>0);});
test('annual consumption cap prevents impossible energy coverage',()=>{const r=M.calculate({annualLoad:10000});assert.equal(r.selfKwh,10000);assert.equal(r.coverage,100);assert.equal(r.exportKwh,r.generation-10000);});
test('negative arbitrage, no storage and invalid inputs are explicit',()=>{const r=M.calculate({peak:.2,valley:.5});assert.ok(r.storageNet<0);assert.equal(r.storagePayback,null);assert.equal(M.calculate({storageCount:0}).storageInvestment,0);for(const p of [{area:0},{annualLoad:NaN},{usable:101},{efficiency:0},{storageCount:1.5}])assert.throws(()=>M.calculate(p));});

test('monthly energy balances reconcile with the report under different loads', () => {
  const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-6, a+' vs '+b);
  for (const p of [{},{annualLoad:1100000},{selfUse:100},{selfUse:0},{area:10,usable:1}]) {
    const r = M.calculate(p);
    assert.equal(r.monthly.length,12);
    for (const [i,m] of r.monthly.entries()) {
      assert.equal(m.month,i+1);
      assert.ok(m.self >= 0 && m.imported >= 0 && m.exported >= 0);
      close(m.self + m.exported,m.pv);
      close(m.self + m.imported,m.load);
    }
    for (const [key,annual] of Object.entries({pv:r.generation,load:r.p.annualLoad,self:r.selfKwh,exported:r.exportKwh,imported:r.gridKwh})) {
      close(r.monthly.reduce((sum,m)=>sum+m[key],0),annual);
    }
  }
});
test('equipment quantities follow roof area and optional storage settings', () => {
  for (const p of [{},{area:5000,storageCount:0},{area:10,usable:1}]) {
    const r = M.calculate(p);
    const quantities = Object.fromEntries(r.equipment.map(item=>[item.name,item.count]));
    assert.deepEqual(quantities,{'光伏组件':r.modules,'组串式逆变器':r.invCount,'通信网关':r.invCount?1:0,'组件优化器':0,'储能柜':r.p.storageCount});
  }
});

test('selected manufacturer ratings drive sizing while custom equipment retains its entered ratings', () => {
  const base = M.calculate();
  const equipment = Object.fromEntries(base.equipment.map(item=>[item.name,item]));
  assert.equal(equipment['光伏组件'].model,'LR5-72HTH-580M');
  assert.equal(equipment['组串式逆变器'].model,'SUN2000-100KTL-M2');
  assert.equal(equipment['通信网关'].model,'SmartLogger3000A');
  assert.equal(equipment['储能柜'].model,'LUNA2000-241-2S1-CN');
  assert.equal(base.storageKw,540);
  assert.equal(base.storageKwh,1205);
  assert.equal(base.storageInvestment,1205*base.p.storageCost);
  const custom=M.calculate({moduleW:600,storageKw:125,storageKwh:261});
  assert.equal(custom.equipment.find(item=>item.name==='储能柜').brand,undefined);
  assert.equal(custom.equipment.find(item=>item.name==='光伏组件').brand,undefined);
  assert.equal(custom.storageKwh,1305);
});
test('design input accepts free-form addresses and converts area and consumption units', () => {
  const examples = [
    ['请生成光储定容报告，项目地址「成都市高新区天府大道88号」,屋顶面积 8000 ㎡，年用电量 1500000 度。',8000,1500000,'成都市高新区天府大道88号'],
    ['苏州厂房五千平，每月用电20万度',5000,2400000,'苏州'],
    ['西安屋顶1.2公顷，每天用电2 MWh',12000,730000,'西安'],
    ['合肥屋顶15亩，耗电3000度/月',10000,36000,'合肥']
  ];
  for (const [q,area,annualLoad,location] of examples) {
    assert.deepEqual({...M.parse(q)},{area,annualLoad,location});
  }
  assert.equal(M.parse('屋顶900平方米，用电八万度').annualLoad,undefined);
});

test('one-sentence design returns partial sizing, complete reports or defers complex constraints', () => {
  const messages=[],saved=[],convo={history:[]};
  const element=()=>({append(){},querySelector:element});
  const c=vm.createContext({document:{getElementById(){return null;},createElement:element},convo,
    addMsg(role,text){messages.push(text);return element();},
    ChatHistory:{rememberDesign(row,p){saved.push(p);}}});
  for (const file of ['design-model','simple-design']) vm.runInContext(fs.readFileSync('public/js/'+file+'.js','utf8'),c);
  const handle=q=>c.SimpleDesign.handle(q);
  assert.equal(handle('苏州厂房屋顶5000平，能装多少光伏？'),true);
  assert.match(messages.at(-1),/649.6 kWp/);
  assert.equal(handle('一句话设计，月用电20万度'),true);
  assert.match(messages.at(-1),/2,400 kWp/);
  assert.equal(handle('成都厂房屋顶8000平，年用电150万度，给个方案'),true);
  assert.equal(saved[0].kind,'written');
  assert.match(saved[1].body,/储能建议/);
  assert.equal(saved[2].location,'成都');
  assert.equal(saved[2].annualLoad,1500000);
  assert.equal(saved[2].storageCount,1);
  assert.equal(handle('苏州工业园区，屋顶500平，年度负载10万度，最好配储能，给个设计方案'),true);
  const project=saved.at(-1);
  assert.equal(project.location,'苏州工业园区');
  assert.equal(M.calculate(project).pvKw,64.96);
  assert.equal(project.storageCount,1);
  assert.equal(project.storageKw,11);
  assert.equal(project.storageKwh,24);
  assert.equal(handle('苏州工业园区，屋顶500平，年度负载10万度，最好配储能，要求停电备电4小时，给个设计方案'),false);
  assert.ok(c.SimpleDesign.wantsDesign('给我一份设计方案'));
  assert.ok(c.SimpleDesign.wantsDesign('结合刚才的条件出定容设计报告'));
  assert.equal(handle('设计报告，屋顶8000平，限容500kW'),false);
  assert.equal(handle('简易设计，屋顶8000平，用电8万度'),false);
  assert.equal(handle('昨天电站发了多少电'),false);
});
test('design sheet submits a typed street address with either sizing input', () => {
  const elements=[], listeners={}, sent=[];
  const submit={},preview={},close={focus(){}},heading={};
  function node() {
    return {validity:{valid:true},willValidate:true,
      append(){},setCustomValidity(message){this.validity.valid=!message;}};
  }
  const fields={replaceChildren(){elements.length=0;},append(label){elements.push(label.input);}};
  const form={elements,addEventListener(key,fn){listeners[key]=fn;},
    querySelector(key){return ({'.skill-fields':fields,'.skill-query':preview,'.skill-send':submit,'.skill-close':close,h2:heading})[key];}};
  elements.namedItem=name=>elements.find(el=>el.name===name);
  const shade={hidden:true,parentElement:{children:[]},querySelector:()=>form};
  const document={getElementById:()=>shade,createElement:tag=>tag==='label'?{append(input){this.input=input;}}:node()};
  const c=vm.createContext({document,SolarDesignModel:M,welcomeSkills:[['design','简易设计']],canAskWelcome:()=>true,askAI:q=>sent.push(q)});
  vm.runInContext(fs.readFileSync('public/js/chat-skill-sheet.js','utf8'),c);
  c.ChatSkillSheet.open('design');
  const address=elements.namedItem('location');
  assert.equal(address.type,'text');
  assert.equal(address.value,M.defaults.location);
  assert.equal(elements.namedItem('area').value,M.defaults.area);
  assert.equal(elements.namedItem('load').value,M.defaults.annualLoad);
  assert.equal(submit.disabled,false);
  elements.namedItem('area').value='';
  elements.namedItem('load').value='';
  address.value='福建省泉州市丰泽区东海大街18号';
  listeners.input();
  assert.equal(submit.disabled,true);
  elements.namedItem('area').value='3200';
  listeners.input();
  assert.equal(submit.disabled,false);
  listeners.submit({preventDefault(){}});
  assert.equal(shade.hidden,true);
  assert.deepEqual({...M.parse(sent[0])},{location:address.value,area:3200});
  c.ChatSkillSheet.open('design',{location:'兰州',annualLoad:180000});
  listeners.submit({preventDefault(){}});
  assert.deepEqual({...M.parse(sent[1])},{location:'兰州',annualLoad:180000});
});
