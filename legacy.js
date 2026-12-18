// Cópia do histórico do app anterior instalado na MESMA origem (ex.: GitHub Pages).
// Usado só quando esta edição tem banco próprio (DB_NAME diferente de APP_ID, ver tools/hml.mjs).
// Regra de ouro: o banco anterior é aberto SEM versão e só para leitura. Nunca é criado,
// atualizado, alterado ou apagado, e a conexão é fechada logo após a leitura.
import { APP_ID, DB_NAME, defaults, backup } from './db.js'
import { escapeHTML } from './ui.js'

const FLAG = DB_NAME + '.legacy'
const flag = () => { try { return JSON.parse(localStorage.getItem(FLAG)) } catch { return null } }
const setFlag = value => { try { localStorage.setItem(FLAG, JSON.stringify(value)) } catch {} }

function request(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
}
export async function readLegacy() {
  if (DB_NAME === APP_ID) return null
  if (indexedDB.databases) {
    const list = await indexedDB.databases().catch(() => null)
    if (list && !list.some(d => d.name === APP_ID)) return null
  }
  const db = await new Promise(resolve => {
    const r = indexedDB.open(APP_ID)
    // Sem versão, o upgrade só ocorre se o banco não existir: cancela para não criar nada.
    r.onupgradeneeded = () => { try { r.transaction.abort() } catch {} }
    r.onsuccess = () => resolve(r.result)
    r.onerror = r.onblocked = () => resolve(null)
  })
  if (!db) return null
  try {
    const names = [...db.objectStoreNames]
    if (!['entries','goals','settings'].every(n => names.includes(n))) return null
    const stores = names.filter(n => ['entries','goals','settings','shifts'].includes(n))
    const tx = db.transaction(stores, 'readonly')
    const [entries, goals, prefs, challenges, shifts] = await Promise.all([
      request(tx.objectStore('entries').getAll()), request(tx.objectStore('goals').getAll()),
      request(tx.objectStore('settings').get('prefs')), request(tx.objectStore('settings').get('challenges')),
      stores.includes('shifts') ? request(tx.objectStore('shifts').getAll()) : undefined
    ])
    return { version: db.version, entries, goals, prefs, challenges, shifts }
  } finally { db.close() }
}
// Converte a leitura no formato de backup 1 (o mesmo do botão Exportar JSON do app anterior).
export function asBackup(old) {
  const prefs = old.prefs || defaults
  const goals = [...old.goals]
  const known = new Set(goals.map(g => g.date))
  const base = { goalType: prefs.goalType || defaults.goalType, rides: prefs.rides || defaults.rides, revenue: prefs.revenue || defaults.revenue }
  // Dias com registro e sem meta salva recebem a meta das preferências (mesma regra do app).
  for (const e of old.entries) if (!known.has(e.date)) { known.add(e.date); goals.push({ date: e.date, ...base }) }
  return { app: APP_ID, version: 1, exportedAt: new Date().toISOString(), start: null, end: null,
    entries: old.entries, goals, prefs, ...(old.shifts ? { shifts: old.shifts } : {}),
    ...(Array.isArray(old.challenges) && old.challenges.length ? { challenges: old.challenges } : {}) }
}
function ask(html, yes, no) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog')
    dlg.id = 'legacy'
    dlg.innerHTML = `<form method="dialog" class="stack">${html}
      ${yes ? `<button class="primary" value="yes">${yes}</button>` : ''}<button class="secondary" value="no">${no}</button></form>`
    document.body.append(dlg)
    dlg.onclose = () => { resolve(dlg.returnValue === 'yes'); dlg.remove() }
    dlg.showModal()
  })
}
const count = (list, type) => list.filter(e => e.type === type).length
// Copia usando a mesma restauração protegida do Backup (prévia, cópia de desfazer e checagem de concorrência).
export async function copy(ctx, confirm) {
  const old = await readLegacy()
  if (!old || !old.entries.length) { ctx.notify('Nenhum histórico do app anterior encontrado neste aparelho.'); return false }
  const blob = new Blob([JSON.stringify(asBackup(old))], { type: 'application/json' })
  const { restoreFile } = await import('./backup.js')
  const done = await restoreFile(blob, confirm)
  if (done) {
    setFlag({ at: new Date().toISOString(), entries: old.entries.length })
    await ctx.changed()
    ctx.notify('Histórico copiado: ' + old.entries.length + ' registros. O app anterior não foi alterado.')
  }
  return done
}
const idle = () => new Promise(resolve => {
  // Espera o guia de instalação ou outra janela fechar antes de perguntar.
  const check = () => document.querySelector('dialog[open]') || !document.getElementById('admin').hidden ? setTimeout(check, 400) : resolve()
  setTimeout(check, 600)
})
export async function offer(ctx) {
  const state = flag()
  if (state) return
  await idle()
  const mine = await backup()
  if (mine.entries.length || mine.shifts?.length) return
  const old = await readLegacy().catch(() => null)
  if (!old || !old.entries.length) {
    setFlag({ checked: new Date().toISOString(), found: false })
    await ask(`<h2>Versão PRIME de teste</h2><p>Esta versão guarda os dados separados do app anterior, que continua instalado e intacto.</p>
      <p>Para trazer seus registros: no app anterior, abra Configurações → Backup e exportação → Exportar backup JSON. Depois, aqui, abra Configurações → Backup e exportação → Escolher arquivo JSON.</p>`, '', 'Entendi')
    return
  }
  const rides = count(old.entries, 'ride'), spent = count(old.entries, 'expense'), other = old.entries.length - rides - spent
  const first = old.entries.reduce((a, e) => e.date < a ? e.date : a, old.entries[0].date)
  const last = old.entries.reduce((a, e) => e.date > a ? e.date : a, old.entries[0].date)
  const br = d => d.split('-').reverse().join('/')
  const yes = await ask(`<h2>Trazer seu histórico?</h2>
    <p>Encontramos o Alphilla Contador anterior neste aparelho: <b>${rides}</b> corridas ou entregas, <b>${spent}</b> despesas${other ? ', <b>' + other + '</b> outras receitas' : ''}, de ${escapeHTML(br(first))} a ${escapeHTML(br(last))}.</p>
    <p>Copiar para a versão PRIME? O app anterior não é alterado e continua funcionando.</p>`, 'Copiar histórico', 'Agora não')
  if (!yes) { setFlag({ declined: new Date().toISOString() }); return }
  await copy(ctx, async question => ask(`<h2>Confira antes de copiar</h2><p style="white-space:pre-line">${escapeHTML(question)}</p>`, 'Confirmar cópia', 'Cancelar'))
    .catch(ctx.report)
}
