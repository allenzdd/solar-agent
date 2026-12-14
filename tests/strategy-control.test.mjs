import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createWorkspaceApi} from '../server/workspace.mjs';
const rows=()=>Array.from({length:24},(_,hour)=>({hour,batKw:hour<6?-20:hour>=17&&hour<21?20:0}));
const cmd=()=>({id:'strategy-command',type:'strategy',plantId:'P1',planId:'plan1',min:20,max:80,rows:rows()});
const env={MANAGER_TOKEN:'manager',APP_CONTROL_TOKEN:'operator'};
const request=(path,method='GET',body,token='operator')=>new Request('http://solar.test/api/workspace/'+path,{method,headers:{Authorization:'Bearer '+token},...(body?{body:JSON.stringify(body)}:{})});
function memory(snapshot){let doc={config:[{id:'P1',batKw:100}],lease:{owner:'owner',expiresAt:200000},commands:[],snapshot};return {read:async()=>structuredClone(doc),update:async(_,fn)=>(doc=fn(structuredClone(doc)))};}
test('strategy commands require control, validate plant and power, enqueue idempotently and expose execution results',async()=>{
 const store=memory(),api=createWorkspaceApi(store,{now:()=>100000});
 assert.equal((await api(request('commands','POST',cmd(),'wrong'),env)).status,401);
 for(const patch of [{rows:[]},{min:90,max:20},{plantId:'missing'},{rows:rows().map(r=>({...r,batKw:101}))}])assert.ok((await api(request('commands','POST',{...cmd(),...patch}),env)).status>=400);
 for(let i=0;i<2;i++)assert.equal((await api(request('commands','POST',cmd()),env)).status,202);
 assert.equal((await store.read()).commands.length,1);
 assert.equal((await api(request('commands/strategy-command/ack','POST',{owner:'owner',ok:true,msg:'已安排下一天策略'},'manager'),env)).status,200);
 const c=(await (await api(request('commands/strategy-command'),env)).json()).command;assert.equal(c.ok,true);assert.equal(c.status,'done');
 assert.equal((await api(request('commands','POST',{id:'cancel1',type:'strategy',plantId:'P1',planId:'plan1',cancel:true}),env)).status,202);
});
function engine(){
 const source=fs.readFileSync(new URL('../public/js/simulator.js',import.meta.url),'utf8');
 const context=vm.createContext({HIST_LEN:200,acks:[],r2:value=>Math.round(value*100)/100});
 vm.runInContext(fs.readFileSync(new URL('../public/js/strategy-model.js',import.meta.url),'utf8'),context);
 const at=source.indexOf('function utcFromLocal('),end=source.indexOf('\nfunction ',at+10);
 vm.runInContext(source.slice(0,source.indexOf('function simEvent('))+'\n'+source.slice(at,end)+'\n'+source.slice(source.indexOf('function pollCmd(c)'),source.indexOf('function publishState()'))+`\nfunction savePlantCfg(){} function simEvent(){} function simRender(){} function publishState(){} function ackCmd(c,ok,msg){acks.push({ok,msg});} let lastCmdTs=0;globalThis.e={makePlant,simStepPlant,pollCmd,recommendWeatherReserve,SIMTIME,add:p=>PLANTS.push(p),acks};`,context);
 return context.e;
}
test('weather reserve measures the running strategy, keeps the grid connected, and gives control back at expiry',()=>{
 const e=engine(), p=e.makePlant({country:'中国',invKw:20,batKw:10,batHours:2,socMin:10,socMax:98});
 p.id='P1';p.cfg.pvKwp=0;p.soc=80;e.add(p);
 const now=Date.parse('2026-11-16T20:00:00+08:00');
 e.SIMTIME.utc=now;
 assert.match(e.recommendWeatherReserve({...p,batMode:'idle'},now).reason,/自动并网/);
 p.strategy={min:10,max:98,startsAt:now,endsAt:now+36*3600000,
  rows:Array.from({length:24},(_,hour)=>({hour,batKw:5}))};
 const original=p.strategy;
 const b=e.recommendWeatherReserve(p,now);
 assert.equal(p.soc,80);
 assert.equal(b.date,'2026-11-17');
 assert.ok(b.reserveKwh>b.baselineKwh);
 e.pollCmd({id:'wind',type:'weather-reserve',plantId:'P1',ts:1,backup:b});
 assert.equal(e.acks.at(-1).ok,true);
 const socFloor=10+b.reserveKwh/(p.cfg.batKwh*.9*p.cfg.eff)*100;
 p.soc=socFloor;
 e.simStepPlant(p,5,true,b.riskAt);
 assert.equal(p.backupOutage,false);
 assert.ok(p.grid>0);
 assert.equal(p.bat,0);
 assert.equal(p.strategy,original);
 e.simStepPlant(p,5,true,b.endsAt);
 assert.equal(p.bat,5);
});
test('management schedules next local day, retains the same plan on replay and cancels only the matching strategy',()=>{
 const e=engine();e.SIMTIME.utc=Date.parse('2026-11-16T04:00:00Z');const p=e.makePlant({name:'测试站',country:'中国',batKw:100,batHours:2});p.id='P1';e.add(p);
 e.pollCmd({...cmd(),ts:1});assert.equal(e.acks.at(-1).ok,true);assert.equal(p.strategy.startsAt,Date.parse('2026-11-17T00:00:00+08:00'));assert.equal(p.strategy.endsAt,Date.parse('2026-11-18T00:00:00+08:00'));
 const start=p.strategy.startsAt;e.SIMTIME.utc+=86400000;e.pollCmd({...cmd(),ts:2});assert.equal(p.strategy.startsAt,start);
 e.pollCmd({...cmd(),cancel:true,planId:'different',id:'cancel-wrong',ts:3});assert.equal(e.acks.at(-1).ok,false);assert.ok(p.strategy);
 e.pollCmd({...cmd(),cancel:true,id:'cancel-good',ts:4});assert.equal(e.acks.at(-1).ok,true);assert.equal(p.strategy,null);
});
test('scheduled power obeys SOC and power limits without manufacturing stored energy; grid balance is conserved',()=>{
 const e=engine(),utc=Date.parse('2026-11-17T00:00:00+08:00');
 for(const [soc,kw] of [[50,-20],[50,20],[10,20],[90,-20],[20,100]]){
  const p=e.makePlant({country:'中国',invKw:100,ratio:1.2,batKw:100,batHours:2});p.soc=soc;
  p.strategy={min:20,max:80,startsAt:utc,endsAt:utc+86400000,rows:Array.from({length:24},(_,hour)=>({hour,batKw:kw}))};
  e.simStepPlant(p,5,true,utc);
  assert.ok(Math.abs(p.bat)<=100);assert.ok(Math.abs(p.pv+p.bat+p.grid-p.load-p.curtail)<1e-8);
  const energyDelta=(p.soc-soc)/100*(p.cfg.batKwh*.9),expected=p.bat<=0?-p.bat*p.cfg.eff/12:-p.bat/p.cfg.eff/12;
  assert.ok(Math.abs(energyDelta-expected)<1e-8);
  if(soc<20&&kw>0)assert.equal(p.soc,soc);if(soc>80&&kw<0)assert.equal(p.soc,soc);
 }
});
const backupCmd=()=>({id:'backup-command',type:'backup-strategy',plantId:'P1',planId:'backup-1',
 backup:{date:'2026-11-17',start:10,end:16,reserveKwh:15,criticalKw:2}});
test('backup command validates constraints and requires a simulator that supports them',async()=>{
 const legacy=createWorkspaceApi(memory(),{now:()=>100000});
 assert.equal((await legacy(request('commands','POST',backupCmd()),env)).status,409);
 const store=memory({time:{backupStrategyVersion:1}}),api=createWorkspaceApi(store,{now:()=>100000});
 const valid=backupCmd();
 for(const backup of [{...valid.backup,start:16},{...valid.backup,reserveKwh:0},{...valid.backup,date:'tomorrow'}]){
  assert.equal((await api(request('commands','POST',{...valid,backup}),env)).status,400);
 }
 assert.equal((await api(request('commands','POST',valid,'wrong'),env)).status,401);
 assert.equal((await api(request('commands','POST',valid),env)).status,202);
 assert.deepEqual((await store.read()).commands[0].backup,valid.backup);
});
test('management prepares the confirmed usable reserve and simulates the outage only in the confirmed period',()=>{
 const e=engine(), p=e.makePlant({country:'中国',invKw:100,batKw:100,batHours:2,socMin:10,socMax:98});
 e.SIMTIME.utc=Date.parse('2026-11-16T04:00:00Z');
 p.id='P1';p.soc=10;e.add(p);
 e.pollCmd({...backupCmd(),ts:1});
 assert.equal(e.acks.at(-1).ok,true);
 const pre=Date.parse('2026-11-17T09:00:00+08:00'), outage=Date.parse('2026-11-17T10:00:00+08:00'),end=Date.parse('2026-11-17T16:00:00+08:00');
 e.simStepPlant(p,60,true,pre);
 assert.ok(p.bat<0);
 assert.equal(p.strategy.ready,true);
 assert.ok(Math.abs((p.soc-10)/100*p.cfg.batKwh*.9*p.cfg.eff-15)<1e-7);
 e.simStepPlant(p,60,true,outage);
 assert.deepEqual([p.grid,p.bat,p.load,p.backupOutage],[0,2,2,true]);
 assert.ok(p.shed>0);
 e.simStepPlant(p,1,true,end);
 assert.equal(p.backupOutage,false);
 assert.equal(p.gridOut,false);
 e.pollCmd({...backupCmd(),id:'late',backup:{...backupCmd().backup,date:'2026-11-18'},ts:2});
 assert.equal(e.acks.at(-1).ok,false);
});

const holidayCmd=()=>({id:'holiday-command',type:'holiday-strategy',plantId:'P1',planId:'holiday-plan',
 holiday:{date:'2026-11-17',days:3,normalReserveKwh:56,reserveKwh:42}});
test('holiday queue authenticates, rejects legacy managers and malformed dates, and de-duplicates submissions',async()=>{
 const legacy=createWorkspaceApi(memory({time:{backupStrategyVersion:1}}),{now:()=>100000});
 const command=holidayCmd();
 assert.equal((await legacy(request('commands','POST',command),env)).status,409);
 const store=memory({time:{holidayStrategyVersion:1}}),api=createWorkspaceApi(store,{now:()=>100000});
 assert.equal((await api(request('commands','POST',command,'wrong'),env)).status,401);
 for(const patch of [{date:'2026-02-30'},{days:0},{days:31},{reserveKwh:60}]){
  assert.equal((await api(request('commands','POST',{...command,holiday:{...command.holiday,...patch}}),env)).status,400);
 }
 for(let i=0;i<2;i++)assert.equal((await api(request('commands','POST',command),env)).status,202);
 assert.deepEqual((await store.read()).commands.map(c=>c.holiday),[command.holiday]);
 const cancellation={id:'cancel-holiday',type:'holiday-strategy',plantId:'P1',planId:command.planId,cancel:true};
 assert.equal((await api(request('commands','POST',cancellation),env)).status,202);
});

test('holiday uses a temporary reserve floor, survives reload, and gives the original schedule control at expiry',()=>{
 const e=engine(),p=e.makePlant({country:'中国',batKw:100,batHours:2,socMin:10,socMax:98});
 p.id='P1';p.batMode='idle';e.add(p);
 const before=Date.parse('2026-11-16T12:00:00+08:00');
 const start=Date.parse('2026-11-17T00:00:00+08:00'),end=Date.parse('2026-11-20T00:00:00+08:00');
 e.SIMTIME.utc=before;
 const original={id:'regular',min:10,max:98,startsAt:before,endsAt:end+86400000,rows:rows().map(r=>({...r,batKw:0}))};
 p.strategy=original;
 e.pollCmd({...holidayCmd(),ts:1});
 assert.equal(e.acks.at(-1).ok,true);
 assert.equal(p.holidayStrategy.startsAt,start);
 assert.equal(p.holidayStrategy.endsAt,end);
 assert.equal(p.strategy,original);
 assert.deepEqual(e.makePlant({country:'中国',holidayStrategy:p.holidayStrategy}).holidayStrategy,p.holidayStrategy);
 e.pollCmd({...holidayCmd(),ts:2});
 assert.equal(e.acks.at(-1).ok,true);

 p.soc=10;
 e.simStepPlant(p,60,true,start-3600000);
 assert.equal(p.bat,0);
 e.simStepPlant(p,60,true,start);
 assert.ok(p.bat<0);
 assert.ok(Math.abs((p.soc-10)/100*p.cfg.batKwh*.9*p.cfg.eff-42)<1e-7);
 for(const utc of [start+86400000,start+2*86400000]){
  e.simStepPlant(p,60,true,utc);
  assert.ok(Math.abs(p.bat)<1e-7);
 }
 p.gridOut=true;
 e.simStepPlant(p,60,true,start+2*86400000);
 assert.ok(p.bat>0);
 p.gridOut=false;
 e.simStepPlant(p,60,true,end);
 assert.equal(p.bat,0);
 assert.equal(p.strategy,original);
 e.pollCmd({id:'holiday-cancel',type:'holiday-strategy',plantId:'P1',planId:'holiday-plan',cancel:true,ts:3});
 assert.equal(e.acks.at(-1).ok,true);
 assert.equal(p.holidayStrategy,null);
 assert.equal(p.strategy,original);
});

test('holiday scheduling rejects overlapping backup and stale reserve estimates',()=>{
 const e=engine(),p=e.makePlant({country:'中国',batKw:100,batHours:2});
 p.id='P1';e.add(p);
 e.SIMTIME.utc=Date.parse('2026-11-16T12:00:00+08:00');
 e.pollCmd({...backupCmd(),ts:1});
 assert.equal(e.acks.at(-1).ok,true);
 e.pollCmd({...holidayCmd(),ts:2});
 assert.equal(e.acks.at(-1).ok,false);
 assert.match(e.acks.at(-1).msg,/优先保留备电/);
 assert.equal(p.holidayStrategy,null);
 p.strategy=null;p.loadScale=.5;
 e.pollCmd({...holidayCmd(),ts:3});
 assert.equal(e.acks.at(-1).ok,false);
 assert.match(e.acks.at(-1).msg,/负荷或储能参数已变化/);
});
