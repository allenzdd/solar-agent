(function(global){
 'use strict';
 const screen=document.querySelector('.screen'),media=new Map(),videoURLs=new Set();let preparing=false,lastScene=null;
 const el=(t,c,s)=>{const n=document.createElement(t);if(c)n.className=c;if(s!==undefined)n.textContent=s;return n;};
 const button=(s,fn,c='')=>{const b=el('button',c,s);b.type='button';b.addEventListener('click',fn);return b;};
 const list=items=>{const ul=el('ul','mm-list');for(const s of items)ul.append(el('li','',s));return ul;};
 const durationText=value=>{const seconds=Math.max(0,Math.ceil(value||0));return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');};
 function displayedMedia(urls){const seen=new Set(),items=[];for(const url of urls){const info=media.get(url);if(info?.kind==='video'&&info.clipUrl){if(seen.has(info.clipUrl))continue;seen.add(info.clipUrl);items.push({...info,poster:url});}else items.push({...info,kind:'photo',url});}return items;}
 // Keep the original only while composing. One selected video may yield six preview frames.
 const originals = new Map();
 async function saveOriginals(urls, bubble) {
  const files = [...originals].filter(([, frames]) => frames.some(f => urls.includes(f.url)));
  originals.clear();
  if (!files.length) return;
  const status = el('small', 'mm-note', '正在保存原件，请保持页面打开…');
  status.setAttribute('role', 'status');
  bubble.append(status);
  let failed = 0;
  for (const [file, frames] of files) {
   try {
    const chunk = 768 * 1024;
    let id = '';
    for (let offset = 0; offset < file.size; offset += chunk) {
     const end = Math.min(file.size, offset + chunk);
     const response = await fetch('/api/chat-media', {
      method: 'POST', credentials: 'same-origin', redirect: 'error',
      headers: {
       'Content-Type': file.type, 'X-Chat-Media': 'sent',
       'X-Content-SHA256': frames[0].hash, 'X-File-Size': String(file.size),
       'X-Offset': String(offset), 'X-Upload-Id': id
      },
      body: file.slice(offset, end), signal: AbortSignal.timeout(90000)
     });
     if (!response.ok) throw Error();
     const data = await response.json();
     if (end === file.size) {
      if (response.status !== 201 || !data.saved) throw Error();
     } else {
      if (response.status !== 202 || !data.id || data.offset !== end) throw Error();
      id = data.id;
     }
    }
   } catch { failed++; }
  }
  status.textContent = failed ? failed + ' 个原件未保存，请保留本地文件。' : '原件已保存';
 }
 function renderUserMedia(urls,question){const row=addMsg('user',''),bubble=row.querySelector('.bubble'),gallery=el('div','mm-user-media');for(const item of displayedMedia(urls)){if(item.kind==='video'){const card=el('div','mm-video-card'),video=el('video');video.src=item.clipUrl;video.poster=item.poster;video.controls=true;video.playsInline=true;video.preload='metadata';video.setAttribute('aria-label',item.name||'上传的视频');card.append(video,el('small','mm-video-caption','▶ 视频 · '+durationText(item.duration)));gallery.append(card);}else{const image=el('img');image.src=item.url;image.alt='上传的照片';gallery.append(image);}}bubble.append(gallery);void saveOriginals(urls,bubble);if(question)bubble.append(el('div','',question));return row;}
 function renderAttachments(box,urls){box.replaceChildren();for(const item of displayedMedia(urls)){const thumb=el('div','xy-thumb mm-media-thumb');if(item.kind==='video'){const video=el('video');video.src=item.clipUrl;video.poster=item.poster;video.muted=true;video.preload='metadata';video.playsInline=true;thumb.append(video,el('span','mm-thumb-duration','▶ '+durationText(item.duration)));}else{const image=el('img');image.src=item.url;image.alt='待发送的照片';if(item.signature)image.dataset.visualSignature=JSON.stringify(item.signature);thumb.append(image);}const remove=button('×',()=>{if(item.kind==='video'){pendingImgs=pendingImgs.filter(url=>media.get(url)?.clipUrl!==item.clipUrl);}else pendingImgs=pendingImgs.filter(url=>url!==item.url);for(const [file,frames] of originals)if(!frames.some(f=>pendingImgs.includes(f.url)))originals.delete(file);renderAttach();},'mm-thumb-remove');remove.setAttribute('aria-label',item.kind==='video'?'移除视频':'移除照片');thumb.append(remove);box.append(thumb);}
  if (urls.length && originals.size) {
   const notice = el('small', 'mm-note', '发送后，图片和视频原件将在服务器保存 30 天，再转存到运营方的私人 Google Drive。请勿发送敏感资料。');
   notice.style.flexBasis = '100%';
   box.append(notice);
  }
 }
 function clearMedia(){originals.clear();for(const video of document.querySelectorAll('#xy-chat video'))video.pause();for(const url of videoURLs)URL.revokeObjectURL(url);videoURLs.clear();media.clear();pendingImgs=[];lastScene=null;renderAttach();}
 const openChat=()=>{openXY();document.getElementById('xy-intro').classList.add('hide');document.getElementById('xy-chat').classList.add('on');};
 function modal(title,build){const focus=document.activeElement,layer=el('section','mm-layer');layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');layer.setAttribute('aria-label',title);const head=el('header','mm-head'),body=el('div','mm-body');const close=()=>{layer.remove();if(focus?.isConnected)focus.focus();};const x=button('✕',close);x.setAttribute('aria-label','关闭'+title);head.append(el('h2','',title),x);layer.append(head,body);screen.append(layer);build(body,close);x.focus();layer.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const nodes=[...layer.querySelectorAll('button,input,select')].filter(n=>!n.disabled&&n.getClientRects().length),first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});return layer;}
 const jpg=(source,w,h)=>{const k=Math.min(1,960/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));c.getContext('2d').drawImage(source,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.76);};
 async function readPhoto(file){const url=URL.createObjectURL(file);try{const image=new Image();image.src=url;await image.decode();const data=jpg(image,image.naturalWidth,image.naturalHeight);const hash=global.MediaEvidence.sha256(new Uint8Array(await file.arrayBuffer()));return [{url:data,kind:'photo',name:file.name,hash,signature:global.MediaEvidence.visualFingerprint(image)}];}finally{URL.revokeObjectURL(url);}}
 async function readVideo(file,slots){if(file.size>80*1024*1024)throw Error('视频请控制在80 MB以内');const url=URL.createObjectURL(file),v=document.createElement('video');let retained=false;v.preload='auto';v.muted=true;v.playsInline=true;const wait=(event,action)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>finish(Error('视频读取超时，请换用MP4或截取照片')),15000);const ok=()=>finish(),bad=()=>finish(Error('浏览器无法解码这个视频，请换用MP4或上传关键画面'));function finish(error){clearTimeout(timer);v.removeEventListener(event,ok);v.removeEventListener('error',bad);error?reject(error):resolve();}v.addEventListener(event,ok,{once:true});v.addEventListener('error',bad,{once:true});action();});
  try{await wait('loadeddata',()=>{v.src=url;v.load();});if(!Number.isFinite(v.duration)||v.duration<=0||v.duration>120)throw Error('请选择2分钟以内的视频');const hash=global.MediaEvidence.sha256(new Uint8Array(await file.arrayBuffer())),frames=[],count=Math.min(6,slots);for(let i=0;i<count;i++){const time=Math.max(.01,Math.min(v.duration-.01,v.duration*(i+.5)/count));await wait('seeked',()=>{v.currentTime=time;});frames.push({url:jpg(v,v.videoWidth,v.videoHeight),kind:'video',name:file.name,time:Math.round(time*10)/10,duration:v.duration,hash,clipUrl:url});}retained=true;videoURLs.add(url);return frames;}finally{v.removeAttribute('src');v.load();if(!retained)URL.revokeObjectURL(url);}}
 async function pickFiles(files){if(preparing)return;preparing=true;try{for(const file of Array.from(files||[])){const slots=MAX_IMG-pendingImgs.length;if(slots<=0){toast('一次最多6张照片或视频关键帧');break;}try{if(file.size>80*1024*1024)throw Error('文件过大，请选择80 MB以内的文件');toast(file.type.startsWith('video/')?'正在提取视频关键帧…':'正在读取照片…');const frames=file.type.startsWith('video/')?await readVideo(file,slots):file.type.startsWith('image/')?await readPhoto(file):(()=>{throw Error('请选择照片或视频文件');})();originals.set(file,frames);for(const frame of frames){pendingImgs.push(frame.url);media.set(frame.url,frame);if(media.size>24)media.delete(media.keys().next().value);}renderAttach();toast(file.type.startsWith('video/')?'视频已添加，可直接发送':'照片已添加，可继续选择或发送');}catch(error){openChat();addMsg('ai',error.message+'。你也可以描述指示灯状态，或打开“多模态识别演示”继续体验。');}}}finally{preparing=false;renderAttach();}}
 function sourceLabel(ctx){return ctx.result?.source==='annotated-doorway'?'门洞右侧墙面布局 · Demo方案示意':ctx.result?.source==='annotated-site'?'已匹配安装空间Demo素材 · 非现场安装许可':ctx.result?.source==='annotated-video'?'已匹配用户标注的演示视频 · 手册规则解读':ctx.demo?'内置演示案例 · 非上传素材识别':ctx.result?.source==='vision'?'视觉模型初筛 · 请现场核验':'已接收素材 · 视觉识别暂不可用，以下为补充信息引导';}
 function heading(box,icon,title,ctx){const h=el('div','mm-card-head');h.append(el('span','mm-icon',icon),el('strong','',title));box.append(h,el('small','mm-source',sourceLabel(ctx)));}
 function record(ctx,text){convo.history.push({role:'user',content:ctx.question||'分析上传素材'},{role:'assistant',content:text});}
 function guideCard(guide){const box=el('div','mm-alarm-guide');box.append(el('strong','',guide.title),el('p','',guide.conclusion));for(const path of guide.paths)box.append(el('strong','mm-path-title',path.title),el('p','',path.text));box.append(el('small','mm-note',guide.next));const link=el('a','mm-manual-link','查看华为手册 · 指示灯状态 ↗');link.href=guide.sourceUrl;link.target='_blank';link.rel='noopener';box.append(link,el('small','mm-note',guide.scope));return box;}
 function lamps(ctx,container){const box=el('div','mm-card');heading(box,'◉','指示灯识别与故障初筛',ctx);box.append(el('p','',ctx.result?.answer||'先确认可见灯态，再结合型号与告警码排查。'));
  if(ctx.result?.guide)box.append(guideCard(ctx.result.guide));const table=el('table','mm-table'),thead=el('thead'),tr=el('tr');for(const s of ['指示灯','状态','说明'])tr.append(el('th','',s));thead.append(tr);table.append(thead);const body=el('tbody');const names=['PV灯','并网灯','通信灯','告警灯'];const rows=ctx.demo?[{name:'PV灯',state:'green',note:'绿色闪烁（演示设定）'},{name:'并网灯',state:'off',note:'熄灭（演示设定）'},{name:'通信灯',state:'off',note:'熄灭（演示设定）'},{name:'告警灯',state:'off',note:'熄灭（演示设定）'}]:names.map(name=>ctx.result?.lamps?.find(l=>l.name===name)||{name,state:'unknown',note:'画面无法确认，请补拍近景'});
  const stateNames={green:'绿色可见',red:'红色可见',off:'疑似熄灭',unknown:'无法确认'};
  for(const l of rows){const row=el('tr'),cell=el('td','mm-lamp '+l.state,l.state==='red'&&l.behavior==='steady'?'红灯常亮':stateNames[l.state]||'无法确认');row.append(el('td','',l.name),cell,el('td','',l.note));body.append(row);}table.append(body);box.append(table,el('p','mm-note','静态照片不判断闪烁频率；未标注视频的离散帧不作连续频率检测。已标注案例采用提供的灯态，通用上传采用视觉初筛。'));
  const advice=el('div','mm-section');advice.append(el('strong','','可能原因与建议'),list(['灯态需结合铭牌型号、告警代码和对应说明书判断。','先在监控页查看是否有告警、发电及通信异常；拍清面板与铭牌。','若发现红灯或设备明显异常，请联系安装商；勿拆机、触碰带电端子或自行试接线。']));if(!ctx.result?.guide)box.append(advice);
  if(ctx.demo)box.append(el('p','mm-section','演示排查方向：核对直流接入、组件连接、开关状态与并网条件。上述为待核查原因，尚未确认故障；由安装商结合该型号灯语和告警码排查。'));const actions=el('div','mm-actions');actions.append(button('补充型号与灯态',()=>lampForm(ctx,box)),button('演示：PV绿闪、其余灯灭',()=>{lamps({...ctx,demo:true,result:null},container);},'mm-secondary'));box.append(actions);container.append(box);record(ctx,'指示灯初筛：'+rows.map(l=>l.name+' '+l.note).join('；')+'。单图不确认闪烁，需核对型号手册。');}
 function lampForm(ctx,box){modal('补充灯态',body=>{body.append(el('p','mm-note','以下由你现场观察后填写，不代表图片自动识别。'));const model=el('input');model.placeholder='设备型号或告警代码（可选）';model.setAttribute('aria-label','设备型号或告警代码');body.append(model);const fields=[];for(const name of ['PV灯','并网灯','通信灯','告警灯']){const label=el('label','mm-field',name),select=el('select');for(const s of ['无法确认','绿色常亮','绿色闪烁','红色常亮','红色闪烁','熄灭']){const o=el('option','',s);o.value=s;select.append(o);}label.append(select);body.append(label);fields.push([name,select]);}body.append(button('生成初步排查建议',()=>{const text='你补充的现场观察：'+fields.map(([n,s])=>n+' '+s.value).join('；')+(model.value?'。型号/代码：'+model.value:'')+'。请按对应型号说明书核对灯语，并联系安装商确认原因。';box.append(el('p','mm-section',text));body.append(el('p','mm-note','已更新对话卡片，可关闭此窗口继续。'));record(ctx,text);},'mm-primary'));});}
 function install(ctx,container){const box=el('div','mm-card');heading(box,'⌂','安装空间初步评估',ctx);const positive=ctx.demo||ctx.result?.site?.verdict==='possible';const verdict=ctx.caseId==='doorway-right-wall'?'建议采用右侧墙面布置（Demo）':positive?'具备初步安装条件':ctx.result?.site?.verdict==='unsuitable'?'当前方案不建议安装':'待补充尺寸与现场条件';box.append(el('div','mm-verdict '+(positive?'positive':'pending'),verdict),el('p','',ctx.result?.answer||'照片可用于初筛，净尺寸、承重、散热间距与配电条件需要实测确认。'));
  if(ctx.demo){ctx.measure={width:2.6,height:2.8,depth:1.8};box.append(metrics(ctx.measure));}if(ctx.caseId==='doorway-right-wall'){const preview=el('figure','mm-doorway-preview'),img=el('img');img.src='/images/doorway-storage-concept.png';img.alt='门洞右侧墙面安装逆变器与储能效果示意';preview.append(img,el('figcaption','','设备位置示意 · 保持门洞通行'));box.append(preview);}
  const facts=ctx.demo?['样例设定：独立设备墙，不占用通道与门窗开启区域。','样例设定：墙体、通风与配电条件已完成初步核查。']:ctx.result?.observations?.length?ctx.result.observations:['请提供正面、侧面与周边环境照片；视频会转成关键帧分析。'];box.append(list(facts));const hazards=ctx.result?.site?.hazards?.length?ctx.result.site.hazards:['是否为疏散通道或门的开启区域','墙体承重、潮湿积水和易燃物','通风散热、线缆路径与配电接入'];box.append(el('strong','','关键核查项'),list(hazards),el('small','mm-note','本结论是演示初筛，不能替代安装商勘察或最终安装许可。照片中的门窗不能作为可靠比例尺。'));
  const actions=el('div','mm-actions');if(ctx.caseId==='doorway-right-wall')actions.append(button('查看安装建议图纸',()=>drawing(ctx),'mm-primary'));else actions.append(button('补充实测尺寸',()=>measureForm(ctx,box),'mm-primary'),button('查看安装建议图纸',()=>drawing(ctx),'mm-secondary'));box.append(actions);container.append(box);record(ctx,'安装空间初筛：'+verdict+'。需要核验净尺寸、疏散、承重、通风和配电条件。');lastScene=ctx;}
 function metrics(m){const grid=el('div','mm-metrics');for(const [label,key]of [['净宽','width'],['净高','height'],['净深','depth']]){const d=el('div');d.append(el('strong','',m?.[key]?m[key]+' m':'待实测'),el('small','',label));grid.append(d);}return grid;}
 function doorwayDrawing(ctx){modal('安装建议图纸',body=>{
  const tabs=el('div','mm-tabs'),visual=el('div','mm-doorway-sheet');let dimension=false;
  function paint(){const image=visual.querySelector('img')||el('img');if(!image.src)image.src='/images/doorway-storage-concept.png';visual.replaceChildren(image);image.alt=dimension?'门洞右侧安装尺寸方案示意':'门洞右侧逆变器与户用储能现场效果示意';visual.append(image);const overlay=document.createElementNS('http://www.w3.org/2000/svg','svg');overlay.setAttribute('viewBox','0 0 600 900');overlay.setAttribute('aria-hidden','true');
   overlay.innerHTML='<defs><marker id="mm-plan-arrow" markerWidth="7" markerHeight="7" refX="4" refY="3.5" orient="auto-start-reverse"><path d="M0 0L7 3.5L0 7z" fill="#4b9ee6"/></marker></defs><g font-family="sans-serif"><rect x="120" y="430" width="205" height="66" rx="12" fill="#f3f8ff" fill-opacity=".94"/><text x="134" y="455" fill="#34465a" font-size="20" font-weight="bold">逆变器</text><text x="134" y="478" fill="#63748a" font-size="14">示例 525 × 470 × 185 mm</text><path d="M325 461H431" stroke="#4b9ee6" stroke-width="2" marker-end="url(#mm-plan-arrow)"/><rect x="105" y="658" width="220" height="66" rx="12" fill="#f3f8ff" fill-opacity=".94"/><text x="119" y="683" fill="#34465a" font-size="20" font-weight="bold">户用储能</text><text x="119" y="706" fill="#63748a" font-size="14">示例 680 × 600 × 180 mm</text><path d="M325 691H425" stroke="#4b9ee6" stroke-width="2" marker-end="url(#mm-plan-arrow)"/></g>';
   if(dimension)overlay.innerHTML+='<g font-family="sans-serif" font-size="17" fill="#34546c"><path d="M550 220V800M425 818H535M475 330V410" fill="none" stroke="#4b9ee6" stroke-width="2" stroke-dasharray="5 4" marker-start="url(#mm-plan-arrow)" marker-end="url(#mm-plan-arrow)"/><rect x="393" y="289" width="186" height="31" rx="6" fill="#fff" fill-opacity=".95"/><text x="405" y="311">预留高 ≥ 2.8 m</text><rect x="363" y="826" width="216" height="31" rx="6" fill="#fff" fill-opacity=".95"/><text x="375" y="848">设备区预留宽 ≥ 1.2 m</text><rect x="377" y="344" width="202" height="31" rx="6" fill="#fff" fill-opacity=".95"/><text x="389" y="366">维护间距示例 ≥ 0.5 m</text></g>';
   overlay.innerHTML+='<rect x="15" y="865" width="570" height="25" rx="5" fill="#fff" fill-opacity=".88"/><text x="300" y="883" text-anchor="middle" font-size="14" fill="#44556a">Demo方案示意 · 非按比例绘制 · 尺寸待现场复核</text>';visual.append(overlay);[...tabs.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(dimension===!!i)));
  }
  tabs.append(button('现场效果图',()=>{dimension=false;paint();}),button('安装尺寸图',()=>{dimension=true;paint();}));
  body.append(tabs,visual,el('div','mm-section'));
  const advice=body.lastElementChild;advice.append(el('strong','','⚒ 安装建议'),list(['安装位置：门洞右侧墙面，上方逆变器，下方户用储能。','方案预留示例：设备区宽 ≥ 1.2 m、高 ≥ 2.8 m、设备深 ≥ 0.3 m；不是照片实测结果。','散热与维护：图示间距为 ≥ 0.5 m 的方案示例，最终按所选设备说明书核验。','布线建议：从配电柜沿固定线槽引出；裸露线头由安装商处理。','选型示例：逆变器 5–10 kW、户用储能 5–20 kWh，实际按负载需求选型。','保持通道及门扇开启区域畅通。实际墙面尺寸、承重、环境与配电由安装商确认。']));paint();
 });}
 function measureForm(ctx,box){modal('安装条件补充',body=>{body.append(el('p','mm-note','请填写实际测量值。没有尺寸时保持空白，不会自动估算。'));const fields={};for(const [label,key]of [['可用净宽（m）','width'],['可用净高（m）','height'],['可用净深（m）','depth']]){const l=el('label','mm-field',label),input=el('input');input.type='number';input.step='.01';input.min='.1';input.max='50';input.value=ctx.measure?.[key]||'';l.append(input);body.append(l);fields[key]=input;}const checks={};for(const [label,key]of [['不占用疏散通道、不阻挡门窗','passage'],['承重与固定方式已由安装商核验','wall'],['无积水、可燃物，具备通风条件','env'],['设备说明书要求的维护散热间距可满足','clearance'],['配电与线缆路径可由安装商落实','electric']]){const l=el('label','mm-check'),input=el('input');input.type='checkbox';input.checked=ctx.conditions?!!ctx.conditions[key]:!!ctx.demo;l.append(input,el('span','',label));checks[key]=input;body.append(l);}const result=el('div','mm-section');body.append(button('更新初步结论',()=>{const m=Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,Number(i.value)]));if(Object.values(m).some(v=>!Number.isFinite(v)||v<=0||v>50)){result.textContent='请填写合理的三项实测尺寸（0–50米之间）。';return;}ctx.measure=m;ctx.conditions=Object.fromEntries(Object.entries(checks).map(([k,i])=>[k,i.checked]));const all=Object.values(checks).every(i=>i.checked),tooSmall=m.width<1.2||m.height<2||m.depth<.8,blocked=ctx.result?.site?.verdict==='unsuitable'||tooSmall;const text=tooSmall?'该空间小于本演示组合的筛选尺寸（净宽1.2m、净高2m、净深0.8m），当前演示方案不建议安装。此为样例筛选边界，非通用安装规范。':blocked?'画面存在安装风险，当前方案不建议安装，请安装商复核。':all?'根据你补充的尺寸与条件，具备初步安装条件，仍需安装商确认设备尺寸、固定和接线方案。':'尺寸已记录，部分安装条件尚未确认，暂不能判断可以安装。';result.replaceChildren(metrics(m),el('p','',text),button('查看安装建议图纸',()=>drawing(ctx),'mm-primary'));const verdict=box.querySelector('.mm-verdict');verdict.textContent=all&&!blocked?'具备初步安装条件':'待现场核验';verdict.classList.toggle('positive',all&&!blocked);verdict.classList.toggle('pending',!all||blocked);box.querySelector('.mm-metrics')?.replaceWith(metrics(m));record(ctx,text);},'mm-primary'),result);});}
 function drawing(ctx){if(ctx.caseId==='doorway-right-wall'){doorwayDrawing(ctx);return;}modal('安装建议图纸',body=>{body.append(el('p','mm-note',ctx.demo?'内置演示尺寸示意，非真实现场测量或施工图。':'基于补充信息的通用布局示意，未测量项标注“待实测”；非施工图。'));const tabs=el('div','mm-tabs'),visual=el('div','mm-drawing');let mode='效果示意';function paint(){visual.replaceChildren();const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 320 345');svg.setAttribute('role','img');svg.setAttribute('aria-label',mode+'：逆变器与户用储能布局示意');svg.innerHTML='<rect x="12" y="12" width="296" height="320" rx="12" fill="#f2eee7"/><path d="M30 300V30h260v270" fill="none" stroke="#c7beb1" stroke-width="4"/><rect x="48" y="62" width="80" height="236" rx="3" fill="#ddd8cd"/><path d="M60 298V74h56v224" fill="#a6b4b8"/><rect x="172" y="84" width="86" height="63" rx="8" fill="white" stroke="#aabdc6"/><rect x="170" y="190" width="91" height="108" rx="8" fill="white" stroke="#aabdc6"/><path d="M215 147v43M180 222h70M180 255h70" stroke="#b4c7d0" stroke-width="2"/><text x="215" y="120" text-anchor="middle" font-size="12" fill="#3d5969">逆变器</text><text x="215" y="248" text-anchor="middle" font-size="12" fill="#3d5969">户用储能</text><path d="M140 72V300" stroke="#2886d5" stroke-dasharray="5 4"/><text x="47" y="320" font-size="11" fill="#5d6670">通行与门窗开启空间须保持畅通</text>';
  if(mode==='尺寸示意'){const label=(x,y,text)=>{const t=document.createElementNS(svg.namespaceURI,'text');t.setAttribute('x',x);t.setAttribute('y',y);t.setAttribute('font-size','12');t.setAttribute('fill','#1669b0');t.textContent=text;svg.append(t);};label(145,52,'净高 '+(ctx.measure?.height?ctx.measure.height+' m':'待实测'));label(150,174,'散热间距按型号核验');label(144,287,'净宽 '+(ctx.measure?.width?ctx.measure.width+' m':'待实测'));}visual.append(svg,metrics(ctx.measure));for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.textContent===mode));}
 for(const name of ['效果示意','尺寸示意'])tabs.append(button(name,()=>{mode=name;paint();}));body.append(tabs,visual,el('strong','','安装建议'),list(['设备安装在独立、承重可靠的区域，避免疏散通道和门窗开启区。','设备型号、数量与尺寸待选型确认；图中位置仅演示布局。','通风、维护、消防与电气条件由安装商结合设备说明书和当地要求核验。']));paint();});}
 async function analyze(ctx,container){if(generating){toast('正在分析，请稍候');return;}const started=performance.now();const waiting=el('div','mm-pending','正在分析照片 / 视频关键帧…');container.append(waiting);const controller=new AbortController(),conversation=convoId;abortCtl=controller;setGenerating(true);try{const response=await fetch('/api/vision',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({task:ctx.task,question:ctx.question,images:ctx.images,videoHashes:ctx.videoHashes||[],photoHashes:ctx.photoHashes||[],photoSignatures:ctx.photoSignatures||[],videoFrames:ctx.videoFrames||0}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(24000)])});const value=await response.json();if(!response.ok)throw Error(value.error?.message||'视觉服务暂不可用');ctx.result=value;}catch{ctx.result={source:'unavailable',answer:'已收到素材，当前视觉服务暂不可用。可以继续补充现场信息，或使用下方内置案例演示。'};}finally{waiting.remove();if(conversation===convoId){setGenerating(false);abortCtl=null;}}
 if(conversation!==convoId||!container.isConnected)return;
 if(ctx.result.caseId)ctx.caseId=ctx.result.caseId;if(ctx.result.source==='annotated-site')ctx.demo=true;if(['indicator','installation'].includes(ctx.result.task))ctx.task=ctx.result.task;if(ctx.task==='indicator')lamps(ctx,container);else if(ctx.task==='installation')install(ctx,container);else{const box=el('div','mm-card');heading(box,'◈','图片 / 视频初步分析',ctx);box.append(el('p','',ctx.result.answer),list(ctx.result.observations||[]));container.append(box);choose(ctx,container);} if(ctx.result.source!=='unavailable'){showAnswerTime(container.parentElement,started);globalThis.SolarCredits?.answer(container.parentElement,ctx.result.creditUsage);} }
 function choose(ctx,container){const actions=el('div','mm-actions');actions.append(button('识别指示灯',()=>analyze({...ctx,task:'indicator'},container),'mm-primary'),button('评估安装空间',()=>analyze({...ctx,task:'installation'},container),'mm-secondary'));container.append(actions,el('small','mm-note','可选择分析方向，也可继续发送文字、照片或视频。'));}
 function handleBill(question,images){
  const sample=images?.length===1 && media.get(images[0])?.hash==='33f377b06b7e82466c9505493eef8b2e629f110f494f223a83fc4dc373c32c25';
  if(sample || (!images?.length && /^演示电费账单[。！]?$/.test(question))){
   offerBillTariff(question,{currency:'SEK',retail:1.462,period:'2022 年 1 月',items:[
    '用电量 329 kWh。按量单价 116.96 öre/kWh（未税），折合 1.1696 SEK/kWh，电量费 384.81 SEK。',
    '固定费用为环保套餐 36.00 SEK/月和月费 47.20 SEK/月。',
    '增值税 25%，税额 117.00 SEK。账单合计 585.01 SEK，舍入后应付 585.00 SEK。'
   ]},performance.now(),'Fortum 账单样例');
   return true;
  }
  if(!images?.length || !/电费|账单|账单电价/.test(question)) return false;
  if(images.some(url=>media.get(url)?.kind==='video')){
   addMsg('ai','请上传电费账单的照片，包含用电明细和购电单价。');
   return true;
  }
  void recognizeBill(question,images);
  return true;
 }
 async function recognizeBill(question,images){
  const started=performance.now(), conversation=convoId, controller=new AbortController();
  const row=addMsg('ai','正在读取账单中的电价和费用明细…');
  abortCtl=controller;
  setGenerating(true);
  try{
   const response=await fetch('/api/vision',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({task:'bill',images}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(24000)])});
   const result=await response.json();
   if(conversation!==convoId)return;
   if(!response.ok || !result.bill)throw Error('无法确认账单明细，请上传清晰的费用明细页后重试。');
   row.remove();
   offerBillTariff(question,result.bill,started,'账单图片识别',result.creditUsage);
  }catch(error){
   if(conversation===convoId)setBubbleText(row,controller.signal.aborted?'已停止识别。':'无法确认账单明细，请上传清晰的费用明细页后重试。');
  }finally{
   if(abortCtl===controller){abortCtl=null;setGenerating(false);}
  }
 }
 function handle(question,images){if(handleBill(question,images))return true;if(!images?.length){if(/(?:多模态|图片识别|视频识别).*演示|打开.*多模态/.test(question)){workbench();return true;}if(lastScene&&/查看.*安装.*图|安装建议图纸/.test(question)){drawing(lastScene);return true;}return false;}
  openChat();const row=addMsg('ai',''),container=row.querySelector('.bubble'),frames=images.map(url=>media.get(url)).filter(Boolean),video=frames.filter(f=>f.kind==='video');if(video.length)container.append(el('p','mm-note','已收到视频 · '+durationText(video[0].duration)));else container.append(el('p','mm-note','已收到 '+images.length+' 张图片。'));
  const task=/安装|空间|装.*逆变器|装.*储能|墙面|场地/.test(question)?'installation':/指示灯|灯语|灯闪|绿灯|红灯|故障|亮灯/.test(question)?'indicator':'general';const ctx={task,question:question||'请自动识别素材内容，一次给出结论和处理建议。',images,photoSignatures:frames.filter(f=>f.kind==='photo'&&f.signature).map(f=>f.signature),photoHashes:[...new Set(frames.filter(f=>f.kind==='photo').map(f=>f.hash).filter(Boolean))],videoFrames:video.length,videoHashes:[...new Set(video.map(f=>f.hash).filter(Boolean))]};lastScene=ctx;void analyze(ctx,container);return true;
 }
 function sample(task){openChat();const row=addMsg('ai','内置多模态案例演示'),ctx={task,demo:true,question:task==='indicator'?'示例：识别指示灯':'示例：评估安装空间',images:[]};if(task==='indicator')lamps(ctx,row.querySelector('.bubble'));else install(ctx,row.querySelector('.bubble'));}
 function workbench(){modal('多模态识别演示',(body,close)=>{body.append(el('p','','可上传照片或视频进行视觉初筛；也可以用内置案例稳定演示两种流程。'));for(const [task,title,desc]of [['indicator','指示灯识别与故障建议','灯态表格 → 补充型号 → 初步排查建议'],['installation','安装空间评估','实测尺寸 → 条件核验 → 安装建议示意图']]){const box=el('div','mm-card');box.append(el('strong','',title),el('p','',desc),button('演示此案例',()=>{close();sample(task);},'mm-primary'));body.append(box);}body.append(button('上传照片或视频',()=>{close();openChat();pickFrom('gal');},'mm-secondary'),el('p','mm-note','上传失败或视觉服务不可用时也会返回说明，不会把演示样例冒充识别结果。'));});}
 const menu=el('a');menu.href='#multimodal';menu.setAttribute('role','menuitem');menu.textContent='◈ 多模态识别演示 ›';menu.addEventListener('click',e=>{e.preventDefault();closeAppMenu();workbench();});document.getElementById('app-more-menu')?.append(menu);
 const gallery=document.querySelector('#pick-mask [onclick="pickFrom(\'gal\')"]');if(gallery){const span=gallery.querySelector('span');if(span)span.textContent='照片 / 视频';}
 global.MultimodalDemo=Object.freeze({handle,pickFiles,renderUserMedia,renderAttachments,clearMedia,isPreparing:()=>preparing,open:workbench});
})(globalThis);
