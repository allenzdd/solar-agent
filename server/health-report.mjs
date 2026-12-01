import { inverterRisk } from './inverter-risk.mjs';
const finite = Number.isFinite;
const minute = 60000;
const fmt = value => finite(value) ? Math.round(value * 10) / 10 : '—';
const time=t=>finite(t)?new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'暂无';

export function plantHealthReport(snap, p, events, now) {
  if (!p) return {name:'电站健康诊断',source:'暂无可用电站快照',items:[],score:null};
  const stale=!finite(snap.ts)||now-snap.ts>30000,temp=p.invTemp,utc=snap.time?.utc;
  const records=events.filter(e=>e.plantId===p.id&&e.type==='inverter-risk'&&finite(e.risk?.currentC));
  const active=records.find(e=>e.status==='active'),history=records.filter(e=>e.risk.currentC>=(e.risk.thresholdC||70)).sort((a,b)=>(b.updatedAt||b.createdAt||0)-(a.updatedAt||a.createdAt||0));
  const lastHot=history[0],activeHot=active&&active.risk.currentC>=(active.risk.thresholdC||70),snapshotHot=finite(temp)&&temp>=70;
  const aligned=active&&finite(utc)&&Math.abs(utc-active.simUtc)<=5*minute;
  let risk = null;
  if (!stale && !p.closed && finite(utc)) {
    if (aligned) risk = active.risk;
    else if (!snapshotHot) risk = inverterRisk({}, p, utc);
  }
  const score=!finite(temp)||typeof p.closed!=='boolean'||typeof p.gridOut!=='boolean'?null:Math.max(0,100-(p.closed?35:0)-(p.gridOut?20:0)-(snapshotHot||activeHot?24:risk?12:0));
  const items=[];
  if(snapshotHot||activeHot)items.push({icon:'♨',title:'逆变器过热告警',note:(snapshotHot?'最后快照 '+fmt(temp)+' ℃':'告警记录 '+fmt(active.risk.currentC)+' ℃')+' · 已达演示阈值'+(stale?' · 当前状态待确认':''),tag:'优先处理',tone:'warn',thermal:true});
  else if(lastHot)items.push({icon:'♨',title:'历史逆变器过热',note:fmt(lastHot.risk.currentC)+' ℃ · '+(lastHot.status==='archived'?'演练已归档':'告警已恢复')+' · 查看处理建议',tag:'历史告警',tone:'warn',thermal:true});
  items.push({icon:'♨',title:'逆变器温度',note:finite(temp)?fmt(temp)+' ℃ · '+(risk?.etaMinutes?'约 '+risk.etaMinutes+' 个仿真分钟触及阈值':stale?'快照停更，暂不预测':'暂无可用升温预测'):'暂无有效温度',tag:stale?'最后快照':risk?'建议排查':'查看',tone:risk?'warn':'',thermal:true},{icon:'▦',title:'并网与运行状态',note:p.closed?'仿真电站已关闭':p.gridOut?'仿真电网异常':'快照中未标记关闭或电网异常',tag:stale?'最后记录':p.closed||p.gridOut?'关注':'正常',tone:p.closed||p.gridOut?'warn':'ok'},{icon:'▣',title:'储能状态',note:'SOC '+(finite(p.soc)?fmt(p.soc)+'%':'暂无')+'；暂无 SOH 数据',tag:'查看',detail:'SOC 表示当前剩余电量，不能用来推算 SOH。'});
  return {name:p.name,score,temp,risk,items,stale,lastHot,activeHot,snapshotHot,source:'服务器仿真快照 · '+time(snap.ts)+(stale?' · 数据停更，仅展示最后记录':''),rule:'演示评分：关闭扣 35、电网异常扣 20；快照温度达到演示阈值或有未恢复过热告警扣 24，温升风险扣 12。归档或恢复的历史告警单独展示，不计入最后快照评分。'};
 }
