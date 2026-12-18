// Desafios pessoais: metas próprias com período, calculadas a partir dos registros já feitos
// (sem lançamento duplicado), 100% no aparelho e offline.
import { unit, localDate, range, received, goalMet, getChallenges, addChallenge, cancelChallenge, removeChallenge,
  freezeChallenges, restDays } from './db.js'
import { money, brDate, parseMoney, escapeHTML } from './ui.js'
import { canWrite } from './access.js'

const ordinal = date => Date.parse(date + 'T00:00:00Z') / 86400000
const fromOrdinal = n => new Date(n * 86400000).toISOString().slice(0, 10)
const addDays = (date, n) => fromOrdinal(ordinal(date) + n)
const monday = date => addDays(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7))
const cap = s => s[0].toUpperCase() + s.slice(1)
export const MONEY_TYPES = ['revenue', 'result', 'expenses', 'ticket']
export const TYPES = {
  rides: { name: () => cap(unit(true)) + ' no período', title: c => c.target + ' ' + unit(true) },
  revenue: { name: () => 'Faturamento bruto no período', title: c => money(c.target) + ' de faturamento bruto' },
  result: { name: () => 'Resultado líquido no período', title: c => money(c.target) + ' de resultado líquido' },
  goals: { name: () => 'Dias com meta diária atingida', title: c => c.target + (c.target === 1 ? ' dia' : ' dias') + ' com meta atingida' },
  expenses: { name: () => 'Despesas até um limite', title: c => 'Despesas até ' + money(c.target) },
  ticket: { name: () => 'Ticket médio mínimo', title: c => 'Ticket médio de ' + money(c.target) }
}
const show = (type, v) => v == null ? '—' : MONEY_TYPES.includes(type) ? money(v) : String(v)

export function periodOf(kind, today = localDate()) {
  if (kind === 'today') return [today, today]
  if (kind === 'week') { const s = monday(today); return [s, addDays(s, 6)] }
  if (kind === 'month') { const s = today.slice(0, 8) + '01'; return [s, addDays(addDays(s, 31).slice(0, 8) + '01', -1)] }
  return [today, addDays(today, 6)] // próximos 7 dias
}

// Situação do desafio a partir dos registros do período ({entries, goals} de range(start, min(end, hoje))).
// status: scheduled | active | done | failed | cancelled. `close` traz o resultado a congelar.
export function progress(c, data, today = localDate()) {
  if (c.cancelled) return { status: 'cancelled', value: c.result?.value ?? null }
  if (c.result) return { status: c.result.done ? 'done' : 'failed', value: c.result.value, date: c.result.date, frozen: true }
  if (today < c.start) return { status: 'scheduled', value: 0, pct: 0 }
  const last = today < c.end ? today : c.end
  const days = new Map()
  for (const e of data.entries) {
    if (e.date < c.start || e.date > last) continue
    if (!days.has(e.date)) days.set(e.date, { rides: 0, revenue: 0, expense: 0, fares: 0, valued: 0 })
    const d = days.get(e.date)
    if (e.type === 'expense') { d.expense += e.amount; continue }
    d.revenue += received(e)
    if (e.type !== 'ride') continue
    d.rides++
    if (e.amount != null) { d.fares += e.amount; d.valued++ }
  }
  const goals = new Map(data.goals.filter(g => g.date >= c.start && g.date <= last).map(g => [g.date, g]))
  const step = { rides: d => d.rides, revenue: d => d.revenue, result: d => d.revenue - d.expense, expenses: d => d.expense,
    goals: (d, date) => goals.has(date) && goalMet(d, goals.get(date)) ? 1 : 0 }
  let value = 0, reached = null, exceeded = null, fares = 0, valued = 0
  for (const date of [...days.keys()].sort()) {
    const d = days.get(date)
    fares += d.fares; valued += d.valued
    if (c.type === 'ticket') continue
    value += step[c.type](d, date)
    if (!reached && c.type !== 'expenses' && value >= c.target) reached = date
    if (!exceeded && c.type === 'expenses' && value > c.target) exceeded = date
  }
  if (c.type === 'ticket') value = valued ? Math.round(fares / valued) : null
  const ended = today > c.end
  const pct = value == null ? 0 : Math.max(0, Math.min(1, value / c.target))
  const base = { value, pct, reached, left: ordinal(c.end) - ordinal(today) + 1 }
  if (c.type === 'expenses') {
    if (exceeded) return { ...base, status: 'failed', close: { value, done: false, date: exceeded } }
    return ended ? { ...base, status: 'done', close: { value, done: true, date: c.end } } : { ...base, status: 'active' }
  }
  if (c.type === 'ticket') {
    const done = value != null && value >= c.target
    return ended ? { ...base, status: done ? 'done' : 'failed', close: { value: value ?? 0, done, date: c.end } } : { ...base, status: 'active' }
  }
  if (reached && (c.criterion === 'reach' || ended)) return { ...base, status: 'done', close: { value, done: true, date: c.criterion === 'reach' ? reached : c.end } }
  if (ended) return { ...base, status: 'failed', close: { value, done: false, date: c.end } }
  return { ...base, status: 'active' }
}

// Avalia os desafios em andamento, congela os encerrados e devolve [desafio, progresso].
export async function evaluate(today = localDate()) {
  const list = await getChallenges()
  const open = list.filter(c => !c.result && !c.cancelled && c.start <= today)
  const out = new Map(list.map(c => [c.id, progress(c, { entries: [], goals: [] }, today)]))
  if (open.length) {
    const start = open.reduce((m, c) => c.start < m ? c.start : m, today)
    const end = open.reduce((m, c) => { const e = c.end < today ? c.end : today; return e > m ? e : m }, start)
    const data = await range(start, end)
    const freeze = {}
    for (const c of open) {
      const p = progress(c, data, today)
      out.set(c.id, p)
      if (p.close) freeze[c.id] = p.close
    }
    if (Object.keys(freeze).length) {
      const saved = await freezeChallenges(freeze)
      for (const c of saved) if (freeze[c.id]) out.set(c.id, { ...progress(c, data, today), justClosed: true })
      return { list: saved, progress: out, closed: saved.filter(c => freeze[c.id]) }
    }
  }
  return { list, progress: out, closed: [] }
}

// Chamado pela tela principal depois de cada registro: avisa uma única vez quando um desafio termina.
export async function check(notify) {
  const { list, closed } = await evaluate()
  try { localStorage.setItem('alphilla.personal', list.some(c => !c.result && !c.cancelled) ? '1' : '0') } catch {}
  for (const c of closed) notify(c.result.done ? 'Desafio pessoal concluído: ' + TYPES[c.type].title(c) + '!' : 'Desafio pessoal encerrado: ' + TYPES[c.type].title(c) + '.')
}

const span = c => c.start === c.end ? brDate(c.start) : brDate(c.start) + ' a ' + brDate(c.end)
const STATUS = { scheduled: 'Agendado', active: 'Em andamento', done: 'Concluído ✓', failed: 'Não concluído', cancelled: 'Cancelado' }
function card(c, p) {
  const open = p.status === 'active' || p.status === 'scheduled'
  const time = p.status === 'scheduled' ? 'Começa em ' + brDate(c.start) : p.left === 1 ? 'Último dia' : 'Faltam ' + p.left + ' dias'
  const expense = c.type === 'expenses'
  const line = c.type === 'ticket' ? 'Ticket médio atual: ' + show(c.type, p.value)
    : expense ? show(c.type, p.value) + ' de ' + money(c.target) + ' usados'
    : show(c.type, p.value) + ' de ' + show(c.type, c.target) + ' (' + Math.floor(p.pct * 100) + '%)'
  return `<article class="panel stack personal ${p.status}" data-challenge="${c.id}">
    <h3>${escapeHTML(TYPES[c.type].title(c))}</h3>
    <p class="muted">${span(c)} · <b class="personal-status">${STATUS[p.status]}</b>${open ? ' · ' + time : ''}</p>
    ${open ? `<progress max="1" value="${expense ? 1 - p.pct : p.pct}" aria-label="Progresso"></progress><p>${line}</p>
      ${p.reached && c.criterion === 'end' ? '<p class="lime">Meta atingida! O total segue contando até o fim do período.</p>' : ''}
      <button type="button" class="secondary" data-cancel="${c.id}">Cancelar desafio</button>`
    : `<p>Resultado final: <b>${show(c.type, p.value)}</b>${p.date ? ' · ' + brDate(p.date) : ''}</p>
      <button type="button" class="secondary" data-remove="${c.id}">Excluir do histórico</button>`}
  </article>`
}

export async function openPersonal(root, ctx) {
  let busy = false
  async function act(fn, text) {
    if (busy) return
    if (!canWrite()) return ctx.notify('Somente leitura. Confira seu acesso.')
    busy = true
    try { await fn(); if (text) ctx.notify(text) } catch (error) { ctx.report(error) } finally { busy = false; await draw() }
  }
  async function draw() {
    const today = localDate()
    const { list, progress: prog } = await evaluate(today)
    if (!root.isConnected) return
    try { localStorage.setItem('alphilla.personal', list.some(c => !c.result && !c.cancelled) ? '1' : '0') } catch {}
    const current = list.filter(c => !c.result && !c.cancelled), past = list.filter(c => c.result || c.cancelled).reverse()
    const done = list.filter(c => c.result?.done).length, finished = list.filter(c => c.result).length
    const badges = [1, 5, 10, 25].map(n => `<li class="trophy${done >= n ? ' won' : ''}"><b>${n === 1 ? '1º desafio' : n + ' desafios'}</b>
      <small>${done >= n ? 'Conquistado' : 'Concluir ' + n}</small></li>`).join('')
    root.className = 'stack'
    root.innerHTML = `<section class="stack">
        <h2>Em andamento</h2>
        ${current.map(c => card(c, prog.get(c.id))).join('') || '<p class="panel muted">Nenhum desafio em andamento. Crie o primeiro abaixo.</p>'}
      </section>
      <form id="personal-form" class="panel stack" autocomplete="off">
        <h2>Novo desafio</h2>
        <label>Tipo<select name="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t.name()}</option>`).join('')}</select></label>
        <label><span data-target-label>Meta</span><input name="target" required inputmode="decimal" maxlength="12"></label>
        <label>Período<select name="period">
          <option value="today">Hoje</option><option value="week" selected>Esta semana (segunda a domingo)</option>
          <option value="month">Este mês</option><option value="next7">Próximos 7 dias</option><option value="custom">Escolher datas</option></select></label>
        <div class="pair" data-custom hidden><label>Início<input type="date" name="start"></label><label>Fim<input type="date" name="end"></label></div>
        <label data-criterion>Critério de conclusão<select name="criterion">
          <option value="reach">Concluir assim que atingir a meta</option><option value="end">Contar até o fim do período</option></select></label>
        <p class="muted" data-hint></p>
        <button class="primary">Criar desafio</button>
        <p class="muted">Os desafios usam só o que você já registra. Não pedem pressa, horas extras nem dias sem descanso:
          respeite as leis de trânsito e os seus limites.</p>
      </form>
      <section class="panel stack"><h2>Conquistas</h2>
        <p>${done} concluído${done === 1 ? '' : 's'}${finished ? ' de ' + finished + ' encerrado' + (finished === 1 ? '' : 's') : ''}</p>
        <ul class="trophy-grid">${badges}</ul></section>
      <section class="stack"><h2>Histórico</h2>
        ${past.map(c => card(c, prog.get(c.id))).join('') || '<p class="panel muted">Os desafios encerrados aparecem aqui com o resultado final.</p>'}</section>`
    const form = root.querySelector('#personal-form'), f = form.elements
    const sync = () => {
      const type = f.type.value, isMoney = MONEY_TYPES.includes(type)
      root.querySelector('[data-target-label]').textContent = type === 'expenses' ? 'Limite de despesas (R$)' : isMoney ? 'Meta (R$)' : 'Meta (quantidade)'
      f.target.inputMode = isMoney ? 'decimal' : 'numeric'
      f.target.placeholder = isMoney ? '0,00' : '0'
      const fixed = type === 'expenses' || type === 'ticket'
      root.querySelector('[data-criterion]').hidden = fixed
      if (fixed) f.criterion.value = 'end'
      const custom = f.period.value === 'custom'
      root.querySelector('[data-custom]').hidden = !custom
      f.start.required = f.end.required = custom
      const [s, e] = custom ? [f.start.value, f.end.value] : periodOf(f.period.value, today)
      const days = s && e && e >= s ? ordinal(e) - ordinal(s) + 1 : 0
      root.querySelector('[data-hint]').textContent = !days ? '' : (s === e ? brDate(s) : brDate(s) + ' a ' + brDate(e)) + ' · ' + days + (days === 1 ? ' dia' : ' dias') +
        (type === 'rides' ? ' · até ' + 45 * days + ' ' + unit(true) : type === 'goals' ? ' · até ' + restDays(days) + ' dias (um de descanso por semana)' : '') +
        (type === 'expenses' ? ' · conclui no fim do período se as despesas ficarem dentro do limite' : type === 'ticket' ? ' · avaliado no fim do período' : '')
    }
    form.oninput = sync
    f.start.value = today
    f.end.value = periodOf('next7', today)[1]
    sync()
    form.onsubmit = event => {
      event.preventDefault()
      const type = f.type.value
      const target = MONEY_TYPES.includes(type) ? parseMoney(f.target.value) : Number(f.target.value.trim())
      if (!Number.isSafeInteger(target) || target < 1) return ctx.notify('Informe uma meta maior que zero.')
      const [start, end] = f.period.value === 'custom' ? [f.start.value, f.end.value] : periodOf(f.period.value, today)
      if (!start || !end || end < start) return ctx.notify('Confira as datas do desafio.')
      act(() => addChallenge({ type, target, start, end, criterion: f.criterion.value }), 'Desafio criado.')
    }
    for (const b of root.querySelectorAll('[data-cancel]')) b.onclick = async () => {
      if (await ctx.confirm('Cancelar este desafio? Ele vai para o histórico como cancelado.')) act(() => cancelChallenge(b.dataset.cancel), 'Desafio cancelado.')
    }
    for (const b of root.querySelectorAll('[data-remove]')) b.onclick = async () => {
      if (await ctx.confirm('Excluir este desafio do histórico? Os seus registros não mudam.')) act(() => removeChallenge(b.dataset.remove), 'Desafio excluído.')
    }
  }
  await draw()
}
