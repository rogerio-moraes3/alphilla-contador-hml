import { recentShifts, changeShift, getPrefs, savePrefs, pauseShift, worked, paused, shiftStats, range, localDate, unit } from './db.js'
import { brDate, money } from './ui.js'
import { canWrite } from './access.js'

const instant = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',hourCycle:'h23'})
const duration = ms => {
  const seconds = Math.max(0,Math.floor(ms/1000))
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
}
const hm = ms => { const m = Math.floor(ms/60000); return Math.floor(m/60) + 'h ' + String(m%60).padStart(2,'0') + 'min' }
const rate = (v, monetary) => v == null ? '—' : monetary ? money(Math.round(v)) + '/h' : v.toFixed(1).replace('.', ',') + '/h'
function stats(s, entries) {
  const st = shiftStats(s, entries), many = unit(true)
  const pauses = (s.pauses || []).length
  return `<p class="muted">Trabalhado ${hm(st.ms)}${pauses ? ' · ' + pauses + (pauses === 1 ? ' pausa' : ' pausas') : ''}</p>
    <dl class="shift-stats">
      <div><dt>${many[0].toUpperCase() + many.slice(1)}</dt><dd>${st.rides}</dd></div>
      <div><dt>Receitas</dt><dd>${money(st.revenue)}</dd></div>
      <div><dt>Resultado</dt><dd>${money(st.result)}</dd></div>
      <div><dt>Receita por hora</dt><dd>${rate(st.perHour.revenue, true)}</dd></div>
      <div><dt>Resultado por hora</dt><dd>${rate(st.perHour.result, true)}</dd></div>
      <div><dt>${many[0].toUpperCase() + many.slice(1)} por hora</dt><dd>${rate(st.perHour.rides)}</dd></div>
    </dl>`
}
export async function openShifts(root,ctx) {
  let active, busy = false
  root.className = 'stack'
  async function draw() {
    const [rows,prefs] = await Promise.all([recentShifts(),getPrefs()])
    const plan = prefs.schedule || {enabled:false,start:'06:00',end:'15:00'}
    const first = rows.length ? rows.reduce((d,s) => s.date < d ? s.date : d, localDate()) : localDate()
    const {entries} = await range(first, localDate())
    if (!root.isConnected) return
    active = rows.find(s => s.end === null)
    const completed = rows.filter(s=>s.end !== null)
    const resting = active && paused(active)
    root.innerHTML = `<section class="panel stack">
      <h2>${!active ? 'Nenhuma jornada aberta' : resting ? 'Jornada em pausa' : 'Jornada em andamento'}</h2>
      ${active ? '<p>Início em ' + instant.format(active.start) + '</p><h2 class="lime" id="elapsed"></h2>' + stats(active, entries) : ''}
      ${active ? `<button class="secondary" id="shift-pause">${resting ? 'Retomar jornada' : 'Pausar'}</button>` : ''}
      <button class="primary" id="shift-action">${active ? 'Encerrar jornada' : 'Iniciar jornada'}</button>
      <p class="muted">A jornada é opcional. Ela continua depois da meia-noite e com o app fechado. Os totais diários seguem o calendário. Pausas não contam no tempo trabalhado nem nos valores por hora.</p>
      </section>
      <form id="schedule" class="panel stack">
        <label class="check">Jornada prevista<input type="checkbox" role="switch" name="enabled" ${plan.enabled?'checked':''}></label>
        <div class="stack" id="hours">
          <div class="pair"><label>Início previsto<input type="time" name="start" required value="${plan.start}"></label>
          <label>Fim previsto<input type="time" name="end" required value="${plan.end}"></label></div>
          <output id="planned"></output>
        </div>
        <p class="muted">O planejamento não inicia o cronômetro nem restringe os registros.</p>
        <button class="primary">Salvar previsão</button>
      </form>
      <h3>Jornadas recentes</h3>
      ${completed.map(s => `<article class="panel stack">
        <h3>${brDate(s.date)} <span class="lime">(${duration(s.end-s.start)})</span></h3>
        <p>Início em ${instant.format(s.start)}<br>Fim em ${instant.format(s.end)}</p>${stats(s, entries)}</article>`).join('')
        || '<p class="muted">Nenhuma jornada encerrada.</p>'}`
    const form=root.querySelector('#schedule')
    const {start,end,enabled}=form.elements
    form.oninput=()=>{
      form.querySelector('#hours').hidden=!enabled.checked
      start.disabled=end.disabled=!enabled.checked
      const diff=(end.valueAsNumber-start.valueAsNumber)/60000
      const minutes=(diff+1440)%1440
      form.querySelector('output').textContent=minutes ?
        'Duração prevista · '+Math.floor(minutes/60)+'h '+minutes%60+'min'+(diff<0?' · dia seguinte':'') :
        'Informe horários diferentes.'
    }
    form.oninput()
    form.onsubmit=async e=>{
      e.preventDefault()
      try {
        const schedule=enabled.checked ? {enabled:true,start:start.value,end:end.value} : {...plan,enabled:false}
        await savePrefs({schedule})
        await ctx.changed()
        ctx.notify('Previsão salva.')
        await draw()
      } catch(err){ctx.report(err)}
    }
    tick()
    const pause = root.querySelector('#shift-pause')
    if (pause) pause.onclick = async () => {
      if (busy) return
      if (!canWrite()) return ctx.notify('Somente leitura. Confira seu acesso.')
      busy = true
      try { ctx.notify(await pauseShift(active.id) ? 'Jornada pausada.' : 'Jornada retomada.'); await ctx.changed() }
      catch (error) { ctx.report(error) }
      finally { busy = false; await draw() }
    }
    root.querySelector('#shift-action').onclick = async () => {
      if (busy) return
      if (!canWrite()) return ctx.notify('Somente leitura. Confira seu acesso.')
      busy = true
      try { await changeShift(active?.id); await ctx.changed() }
      catch (error) { ctx.report(error) }
      finally { busy = false; await draw() }
    }
  }
  function tick() {
    if (!active) return
    const diff = Date.now()-active.start
    root.querySelector('#elapsed').textContent = diff < 0 ? 'Confira a hora do aparelho' : duration(worked(active))
  }
  await draw()
  const timer = setInterval(() => {
    if (!root.isConnected) clearInterval(timer)
    else if (!document.hidden) tick()
  },1000)
}
