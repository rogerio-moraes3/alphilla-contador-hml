// Troféus e conquistas calculados a partir dos registros locais: nada extra é gravado,
// então restaurar um backup recompõe as datas. Desafios e Fundador vêm de outras fontes locais.
export const DRIVER = [15, 20, 25, 30, 35, 40, 45]
export const DELIVERY = [10, 15, 20, 25, 30, 40]
// Faixas financeiras pelo RESULTADO LÍQUIDO do dia (decisão do CEO, 18/12/2026):
// receitas registradas, com gorjetas, menos despesas registradas. Não é o faturamento bruto.
export const RESULT = [150, 200, 250, 300, 350, 400, 500]
export const net = d => d.profit ?? (d.revenue || 0) - (d.expense || 0)
const SPECIAL = [
  ['first-goal', 'Primeira meta', 'Atingir a meta do dia'],
  ['goal-revenue', 'Meta financeira', 'Atingir uma meta de faturamento'],
  ['goal-rides', 'Meta de corridas', 'Atingir uma meta de quantidade'],
  ['goal-double', 'Meta dupla', 'Atingir as duas metas no mesmo dia'],
  ['record', 'Recorde pessoal', 'Superar o seu melhor dia'],
  ['week', 'Semana organizada', 'Registrar em 5 dias da mesma semana'],
  ['month', 'Mês organizado', 'Registrar em 20 dias do mesmo mês'],
  ['constancy', 'Constância', '7 dias seguidos com meta atingida'],
  ['challenge-done', 'Primeiro desafio concluído', 'Concluir um desafio pessoal ou terminar um desafio com amigos'],
  ['challenge-won', 'Primeiro desafio vencido', 'Vencer um desafio'],
  ['founder', 'Membro Fundador', 'Entre os 1.000 primeiros compradores']
]
const brl = n => 'R$ ' + n
export const catalog = () => [
  ...DRIVER.map(n => ({ id: 'driver-' + n, group: 'Corridas no dia', title: n + ' corridas', need: n + ' corridas em um dia' })),
  ...DELIVERY.map(n => ({ id: 'delivery-' + n, group: 'Entregas no dia', title: n + ' entregas', need: n + ' entregas em um dia' })),
  ...RESULT.map(n => ({ id: 'result-' + n, group: 'Resultado líquido no dia', title: brl(n), need: brl(n) + ' de resultado (receitas − despesas) em um dia' })),
  ...SPECIAL.map(([id, title, need]) => ({ id, group: 'Conquistas especiais', title, need }))
]
// Desafios pessoais concluídos (guardados com o backup): primeira data de conclusão.
export function personalExtra(list) {
  const first = list.filter(c => c.result?.done).map(c => c.result.date).sort()[0]
  return first ? { 'challenge-done': first } : {}
}
const ordinal = date => Date.parse(date + 'T00:00:00Z') / 86400000
export function weekStart(date) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7)
  return d.toISOString().slice(0, 10)
}
// days: Map data → {rides, driver, delivery, revenue, profit|expense}; goals: metas diárias; extra: {id: data} de outras fontes.
export function unlocks(days, goals, extra = {}) {
  const won = {}
  const unlock = (id, date) => { if (date && (!won[id] || date < won[id])) won[id] = date }
  for (const [id, date] of Object.entries(extra)) unlock(id, date)
  let bestRides = 0, bestRevenue = 0
  const weeks = new Map(), months = new Map()
  for (const date of [...days.keys()].sort()) {
    const d = days.get(date)
    for (const n of DRIVER) if (d.driver >= n) unlock('driver-' + n, date)
    for (const n of DELIVERY) if (d.delivery >= n) unlock('delivery-' + n, date)
    for (const n of RESULT) if (net(d) >= n * 100) unlock('result-' + n, date)
    if ((bestRides && d.rides > bestRides) || (bestRevenue && d.revenue > bestRevenue)) unlock('record', date)
    bestRides = Math.max(bestRides, d.rides)
    bestRevenue = Math.max(bestRevenue, d.revenue)
    const w = weekStart(date), m = date.slice(0, 7)
    weeks.set(w, (weeks.get(w) || 0) + 1)
    months.set(m, (months.get(m) || 0) + 1)
    if (weeks.get(w) === 5) unlock('week', date)
    if (months.get(m) === 20) unlock('month', date)
  }
  let streak = 0, last = null
  for (const g of [...goals].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) {
    const d = days.get(g.date)
    if (!d) continue
    const rides = d.rides >= g.rides, revenue = d.revenue >= g.revenue
    if (g.goalType !== 'revenue' && rides) unlock('goal-rides', g.date)
    if (g.goalType !== 'rides' && revenue) unlock('goal-revenue', g.date)
    if (g.goalType === 'both' && rides && revenue) unlock('goal-double', g.date)
    const met = g.goalType === 'both' ? rides && revenue : g.goalType === 'rides' ? rides : revenue
    if (!met) continue
    unlock('first-goal', g.date)
    streak = last && ordinal(g.date) - ordinal(last) === 1 ? streak + 1 : 1
    last = g.date
    if (streak >= 7) unlock('constancy', g.date)
  }
  return won
}
// Totais da semana (segunda a domingo), do mês e do ano que contêm `today`.
export function periods(days, today) {
  const starts = { week: weekStart(today), month: today.slice(0, 8) + '01', year: today.slice(0, 5) + '01-01' }
  const out = {}
  for (const [key, start] of Object.entries(starts)) {
    const t = out[key] = { rides: 0, revenue: 0, expense: 0, worked: 0 }
    for (const [date, d] of days) {
      if (date < start || date > today) continue
      t.rides += d.rides
      t.revenue += d.revenue
      t.expense += d.expense || 0
      if (d.rides || d.revenue) t.worked++
    }
  }
  return out
}
// Desafios: guardados neste aparelho quando o resultado final é exibido.
const KEY = 'alphilla.trophies'
export function localExtra() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} }
}
export function remember(id, date) {
  const saved = localExtra()
  if (saved[id] && saved[id] <= date) return
  try { localStorage.setItem(KEY, JSON.stringify({ ...saved, [id]: date })) } catch {}
}
