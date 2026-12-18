import { unit,localDate, day, scanRides,goalsBefore,goalMet,getChallenges } from './db.js'
import { money, brDate, escapeHTML } from './ui.js'
import { premium } from './access.js'
import { catalog, unlocks, periods, localExtra, remember, personalExtra } from './trophies.js'

const titles={rides:'Registros',driver:'Corridas',delivery:'Entregas',revenue:'Faturamento bruto',profit:'Resultado líquido'}
const blank=()=>({rides:0,driver:0,delivery:0,revenue:0,profit:0})
function add(d,row){
  if(row.type==='expense'){d.profit-=row.amount;return}
  if(row.type==='income'){d.revenue+=row.amount;d.profit+=row.amount;return}
  d.rides++
  const kind=row.activity||'driver'
  if(kind!=='both')d[kind]++
  d.revenue+=(row.amount??0)+(row.tip||0)
  d.profit+=(row.amount??0)+(row.tip||0)
}
const hit=goalMet
const ordinal=date=>Date.parse(date)/86400000
// O worker envia apenas máximos e contagens locais.
if(typeof document==='undefined')self.onmessage=async({data:today})=>{
  try{
    const days=new Map(),best={},spend=new Map()
    await scanRides(today,row=>{
      if(!days.has(row.date))days.set(row.date,blank())
      add(days.get(row.date),row)
      if(row.type==='expense')spend.set(row.date,(spend.get(row.date)||0)+row.amount)
    })
    for(const [date,d] of days)for(const k of Object.keys(d)){
      if(d[k]>0&&(!best[k]||d[k]>best[k].value||d[k]===best[k].value&&date>best[k].date))best[k]={date,value:d[k]}
    }
    let streak=0,longest=0,last=-1,hits=0
    const goals=await goalsBefore(today)
    for(const g of goals){
      if(!hit(days.get(g.date),g))continue
      const n=ordinal(g.date)
      hits++;streak=last===n-1?streak+1:1;last=n;longest=Math.max(longest,streak)
    }
    // Totais diários (sem descrições) para troféus, painel de atividades e gráfico.
    const daily=[...days].map(([date,d])=>[date,{...d,expense:spend.get(date)||0}])
    self.postMessage({best,longest,hits,streak:last===ordinal(today)-1?streak:0,days:daily,goals})
  }catch{self.postMessage(null)}
}
let cache, date, announced={}, revision=0
function previous(today,reset) {
  if (!cache || reset || date!==today) {
    if(date!==today) announced={}
    date=today
    cache=new Promise((resolve,reject)=>{
      const worker=new Worker(import.meta.url,{type:'module'})
      const done=value=>{
        worker.terminate()
        if (value) resolve(value)
        else {cache=null;reject(Error('Falha ao consultar os recordes.'))}
      }
      worker.onmessage=e=>done(e.data)
      worker.onerror=()=>done(null)
      worker.postMessage(today)
    })
  }
  return cache
}
async function summary(reset) {
  const today=localDate()
  const [history,{entries,goal}]=await Promise.all([previous(today,reset),day(today)])
  const {best:past}=history,current=blank(),best={...past}
  for(const row of entries)add(current,row)
  const extra=+hit(current,goal),streak=history.streak+extra
  const longest=Math.max(history.longest,streak),hits=history.hits+extra
  for(const key of Object.keys(current))if(current[key]>(past[key]?.value||0))best[key]={value:current[key],date:today}
  const all=new Map(history.days)
  if(entries.length)all.set(today,{...current,expense:entries.reduce((n,e)=>n+(e.type==='expense'?e.amount:0),0)})
  const founder=null
  if(founder)remember('founder',today)
  const sources=localExtra()
  const personal=personalExtra(await getChallenges().catch(()=>[]))
  for(const [id,date] of Object.entries(personal))if(!sources[id]||date<sources[id])sources[id]=date
  const won=unlocks(all,[...history.goals,goal],sources)
  return {today,past,current,best,goal,hits,streak,longest,all,won,founder,per:periods(all,today)}
}
export async function checkRecord(notify,reset) {
  const id=++revision
  if(reset){cache=null;return}
  if(!premium())return
  const {today,best,past,current,won}=await summary(false)
  if(id!==revision || !premium())return
  const wins=[]
  const fresh=catalog().filter(t=>won[t.id]===today&&!announced['t:'+t.id])
  for(const t of fresh)announced['t:'+t.id]=true
  if(fresh.length)notify('Troféu liberado: '+fresh.map(t=>t.title).join(', ')+'!')
  for(const k of Object.keys(current)) {
    if(best[k]?.date===today && past[k] && !announced[k]){
      wins.push(titles[k].toLowerCase())
      announced[k]=true
    }
  }
  if (wins.length) notify('Novo recorde de '+wins.join(' e ')+'!')
}
const dateOf=n=>new Date(n*86400000).toISOString().slice(0,10)
// Painel de atividades: semana, mês e ano; receitas e despesas dos últimos 14 dias; dias recentes.
function activity(today,all,per){
  const many=unit(true),cols=f=>['week','month','year'].map(k=>`<td>${f(per[k])}</td>`).join('')
  const span=[...Array(14)].map((_,i)=>dateOf(ordinal(today)-13+i))
  const max=Math.max(1,...span.map(d=>Math.max(all.get(d)?.revenue||0,all.get(d)?.expense||0)))
  const bars=span.map((d,i)=>{
    const v=all.get(d)||{},h=n=>Math.round((n||0)*78/max)
    return `<rect x="${i*20+3}" y="${86-h(v.revenue)}" width="9" height="${h(v.revenue)}" rx="2" class="bar-in"/><rect x="${i*20+12}" y="${86-h(v.expense)}" width="5" height="${h(v.expense)}" rx="1.5" class="bar-out"/>`
  }).join('')
  const recent=[...all.keys()].filter(d=>d<=today).sort().reverse().slice(0,5)
  return `<section class="stack panel" id="activity"><h2>Painel de atividades</h2>
    <table class="activity-table"><thead><tr><th></th><th>Semana</th><th>Mês</th><th>Ano</th></tr></thead><tbody>
    <tr><th>${many[0].toUpperCase()+many.slice(1)}</th>${cols(t=>t.rides)}</tr>
    <tr><th>Faturamento bruto</th>${cols(t=>money(t.revenue))}</tr><tr><th>Despesas</th>${cols(t=>money(t.expense))}</tr>
    <tr><th>Resultado líquido</th>${cols(t=>money(t.revenue-t.expense))}</tr><tr><th>Dias trabalhados</th>${cols(t=>t.worked)}</tr></tbody></table>
    <svg class="activity-chart" viewBox="0 0 280 100" role="img" aria-label="Receitas e despesas dos últimos 14 dias">${bars}
      <line x1="0" x2="280" y1="86.5" y2="86.5" class="axis"/><text x="2" y="98">${brDate(span[0]).slice(0,5)}</text><text x="278" y="98" text-anchor="end">Hoje</text></svg>
    <p class="muted"><span class="key-in"></span>Receitas <span class="key-out"></span>Despesas</p>
    ${recent.length?'<h3>Últimos dias</h3><ul class="recent">'+recent.map(d=>`<li><span>${brDate(d).slice(0,5)}</span><span>${all.get(d).rides} ${unit(all.get(d).rides!==1)}</span><b>${money(all.get(d).revenue)}</b></li>`).join('')+'</ul>':''}
  </section>`
}
const BADGE='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.2l8.4 4.85v9.7L12 21.6l-8.4-4.85v-9.7z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.4"/><path d="M12 7.6l1.5 3.1 3.4.5-2.5 2.4.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.4 3.4-.5z" fill="currentColor"/></svg>'
function trophies(won,founder){
  const list=catalog(),groups=[...new Set(list.map(t=>t.group))]
  const title=t=>t.id==='founder'&&founder?'Membro Fundador nº '+founder:t.title
  return `<section class="stack panel" id="trophies"><h2>Troféus e conquistas</h2>
    <p>${list.filter(t=>won[t.id]).length} de ${list.length} liberados</p>
    ${groups.map(g=>`<h3>${g}</h3><ul class="trophy-grid">${list.filter(t=>t.group===g).map(t=>
      `<li class="trophy${won[t.id]?' won':''}" data-trophy="${t.id}">${BADGE}<b>${escapeHTML(title(t))}</b><small>${won[t.id]?brDate(won[t.id]):t.need}</small></li>`).join('')}</ul>`).join('')}
    <p class="muted">Troféus são pessoais e não exigem jornadas maiores. Descanse e use o celular só com o veículo parado.</p></section>`
}
export async function open(root,ctx){
  root.className='stack'
  root.textContent='Consultando recordes locais…'
  const {today,best,current,goal,hits,streak,longest,all,won,founder,per}=await summary(true)
  if(!root.isConnected || !premium())return
  const goalHit=goalMet(current,goal)
  const value=(key,n)=>key==='rides'?n+' '+unit(true):['driver','delivery'].includes(key)?String(n):money(n)
  const record=key=>best[key]?value(key,best[key].value)+' · '+brDate(best[key].date):'Sem registro'
  root.innerHTML=`${activity(today,all,per)}${trophies(won,founder)}<section class="stack panel"><h2>Recordes pessoais</h2>
    ${Object.keys(current).map(k=>`<div><h3>${titles[k]}</h3><strong>${record(k)}</strong><p>Hoje · ${value(k,current[k])}</p>
      <p class="muted">${!best[k]?'':best[k].value===current[k]?'Melhor marca alcançada':'Diferença de '+value(k,best[k].value-current[k])}</p></div>`).join('')}
    <p class="muted">Faturamento bruto = receitas registradas, com gorjetas. Resultado líquido = faturamento bruto menos despesas registradas. Serviços marcados como ambas entram só em registros.</p></section>
    <section class="stack panel"><h2>Medalhas e conquistas</h2>
    <p>Metas atingidas · ${hits} dias</p><p>Sequência atual · ${streak} dias. Melhor · ${longest} dias.</p>
    <p>${[[1,'Bronze'],[5,'Prata'],[10,'Ouro']].map(([n,label])=>label+' · '+(hits>=n?'conquistada':n+' dias com meta')).join(' / ')}</p>
    <p class="muted">Totais dos lançamentos manuais. Use o celular apenas com o veículo parado.</p></section>
    <section class="stack panel"><h2>Compartilhar meu dia</h2>
    <label class="check">Incluir faturamento<input id="share-money" type="checkbox"></label>
    <canvas width="900" height="670" role="img" aria-label="Prévia do cartão" style="width:100%;border-radius:14px"></canvas>
    <p class="muted" id="preview"></p><button class="primary" id="share">Compartilhar</button>
    <button class="secondary" id="whatsapp">WhatsApp · enviar texto</button>
    <button class="secondary" id="download">Salvar imagem</button></section>`
  const canvas=root.querySelector('canvas'), g=canvas.getContext('2d')
  const send=root.querySelector('#share'), download=root.querySelector('#download')
  let image,text,version=0
  function draw(){
    const id=++version
    const include=root.querySelector('#share-money').checked
    const lines=[current.rides+' '+unit(true),goalHit?'Meta diária atingida':'Meta em andamento','Recorde · '+record('rides')]
    if(include) lines.push('Hoje · '+money(current.revenue),'Recorde · '+record('revenue'))
    lines.push('Dados manuais · sem verificação das plataformas')
    text=['Alphilla Contador · '+brDate(today),...lines].join('\n')
    root.querySelector('#preview').textContent=text
    g.fillStyle='#121212';g.fillRect(0,0,900,670)
    const line=(s,y,size,color)=>{g.fillStyle=color;g.font='bold '+size+'px system-ui';g.fillText(s,48,y,805)}
    line('ALPHILLA CONTADOR     /     '+brDate(today),75,32,'#a3e635')
    lines.forEach((s,i)=>line(s,i===lines.length-1?615:200+i*81,i===0?76:i===lines.length-1?28:36,i===1?'#a3e635':'#fff'))
    send.disabled=download.disabled=true
    canvas.toBlob(blob=>{
      if(id!==version || !blob)return
      image=new File([blob],'alphilla-'+today+'.png',{type:'image/png'})
      send.disabled=download.disabled=false
    })
  }
  root.querySelector('#share-money').onchange=draw
  download.onclick=()=>{
    if(!premium())return
    const a=document.createElement('a')
    a.href=URL.createObjectURL(image);a.download=image.name;a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  root.querySelector('#whatsapp').onclick=()=>{
    if(premium() && navigator.onLine)window.open('https://wa.me/?text='+encodeURIComponent(text),'_blank','noopener,noreferrer')
    else ctx.notify('Use Salvar imagem para enviar depois.')
  }
  send.onclick=async()=>{
    if(!premium())return
    try{
      if(navigator.share) await navigator.share(navigator.canShare?.({files:[image]})?{files:[image]}:{text})
      else {await navigator.clipboard.writeText(text);ctx.notify('Resumo copiado. Cole no aplicativo desejado.')}
    }catch(e){if(e.name!=='AbortError')ctx.notify('Use Salvar imagem para enviar o cartão.')}
  }
  draw()
}
