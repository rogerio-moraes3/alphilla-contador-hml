import * as storage from './db.js'
const { startup,archived,PLATFORMS, localDate, day, getPrefs, putEntry, configure, BASE, unit, activity, typeName, titleOf, colorOf, restoreEntry, savePrefs, setWritePolicy, sourceName } = storage
import { cloud, canWrite, initAccess, premium } from './access.js'
import { $, icon, money, brDate, parseMoney } from './ui.js'
import { applyTheme } from './theme.js'

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache:'none' })
    .then(reg=>{
      const show=()=>{if(reg.waiting&&navigator.serviceWorker.controller)
        import('./updates.js').then(m=>m.offer(reg)).catch(()=>{})}
      reg.addEventListener('updatefound',()=>{
        const sw=reg.installing
        sw?.addEventListener('statechange',()=>{if(sw.state==='installed')setTimeout(show,0)})
      })
      window.addEventListener('online',()=>reg.update().catch(()=>{}))
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)show()})
      document.addEventListener('update-safe',show)
      setTimeout(show,500)
    })
    .catch(() => notify('Modo offline indisponível. Reconecte e reabra o app.'))
}
let writing=0
function track(task){
  writing++
  document.body.dataset.saving=''
  task.finally(()=>{
    if(!--writing){
      delete document.body.dataset.saving
      document.dispatchEvent(new Event('update-safe'))
    }
  }).catch(()=>{})
}
let prefs, displayedDate, currentGoal, revision = 0, toastTimer, pendingForm = false
const weekday = new Intl.DateTimeFormat('pt-BR', { weekday:'long' })
const percent = new Intl.NumberFormat('pt-BR', { maximumFractionDigits:1 })
const sync = 'BroadcastChannel' in window ? new BroadcastChannel(storage.DB_NAME) : null
const cards = new Map()
setWritePolicy(canWrite)
function writable() {
  if (canWrite()) return true
  if (cloud) showAdmin('account')
  else notify('Somente leitura. Consulte seu acesso em Configurações.')
  return false
}
let copying = false, dayEmpty = false
function scheduleCopy() {
  if (copying) return
  copying = true
  const task = () => import('./backup.js').then(m => m.dailyCopy()).catch(console.warn).finally(() => { copying = false })
  if ('requestIdleCallback' in window) requestIdleCallback(task,{timeout:10000})
  else setTimeout(task,3000)
}

function notify(message) {
  clearTimeout(toastTimer)
  $('toast').textContent = message
  $('toast').hidden = false
  toastTimer = setTimeout(() => { $('toast').hidden = true }, 3200)
}
function undo(data){
  const rows=Array.isArray(data)?data:[data], entry=rows[0]
  const bar=$('restore-row'),button=document.createElement('button')
  button.textContent='DESFAZER'
  bar.replaceChildren(rows.length>1?rows.length+' registros excluídos — '+titleOf(entry.platform):'Registro excluído — '+(entry.type==='income'?sourceName(entry.source):titleOf(entry.platform)||'Despesa')+' — '+(entry.amount==null?'sem valor':money(entry.amount)),button)
  bar.hidden=false
  const hide=()=>{if(button.isConnected){bar.hidden=true;bar.replaceChildren()}}
  const timer=setTimeout(hide,10000)
  button.onclick=async()=>{
    if(button.disabled)return
    button.disabled=true
    try{await restoreEntry(rows);clearTimeout(timer);hide();await changed();admin?.refreshReport();notify('Registro restaurado.')}
    catch(e){report(e);button.disabled=false}
  }
}
function report(error) {
  console.error(error)
  notify(error.name === 'Error' ? error.message : 'Falha no armazenamento local. Confira o espaço disponível e tente de novo.')
}
function prepare() {
  $('settings').innerHTML = icon('gear')
  $('back').innerHTML = icon('back')
}
let layoutKey
function buildCards(){
  const key=JSON.stringify([prefs.catalog,prefs.profile])
  if(layoutKey===key)return
  configure(prefs)
  const next=new Map(),fragment=document.createDocumentFragment()
  for (const name of PLATFORMS) {
    if(archived(name))continue
    const i=BASE.indexOf(name)
    const card = document.createElement('article')
    card.className = 'platform panel'
    card.innerHTML = `<div><span class="platform-name brand-${i}">${name}</span><small hidden></small></div>
      <button data-minus="${name}" aria-label="Remover última corrida de ${name}">${icon('minus')}</button>
      <strong data-count="${name}" aria-live="polite"></strong>
      <button data-plus="${name}" aria-label="Adicionar corrida de ${name}">${icon('plus')}</button>`
    const text=card.querySelector('span')
    text.textContent=titleOf(name)
    text.classList.toggle('long',text.textContent.length>10)
    text.style.color=colorOf(name)
    card.querySelector('[data-minus]').ariaLabel='Corrigir ou excluir registro de '+titleOf(name)
    card.querySelector('[data-plus]').ariaLabel='Adicionar '+unit()+' de '+titleOf(name)
    next.set(name,card)
    fragment.append(card)
  }
  const empty=document.createElement('div')
  empty.id='empty';empty.className='panel empty stack';empty.hidden=true
  empty.innerHTML='<p>Adicione uma plataforma ou reative uma em Minhas plataformas.</p><button class="primary" id="empty-add">Adicionar plataforma</button>'
  fragment.append(empty)
  $('cards').replaceChildren(fragment)
  cards.clear()
  for(const [id,card] of next)cards.set(id,card)
  layoutKey=key
}
function render({ entries, goal }, date) {
  if (date !== displayedDate || (dayEmpty && entries.length)) setTimeout(scheduleCopy,3500)
  dayEmpty = !entries.length
  if (displayedDate && date !== displayedDate) admin?.refreshReport()
  displayedDate = date
  currentGoal = goal
  const dow = weekday.format(new Date(date + 'T12:00:00'))
  $('date').textContent = brDate(date) + ' · ' + dow[0].toUpperCase() + dow.slice(1)
  buildCards()
  const totals = Object.fromEntries(PLATFORMS.map(p => [p,{count:0, amount:0}]))
  let count = 0, income = 0, spent = 0, expenses = 0
  for (const e of entries) {
    if (e.type === 'ride') {
      count++
      totals[e.platform]??={count:0,amount:0}
      totals[e.platform].count++
      totals[e.platform].amount += storage.received(e)
      income += storage.received(e)
    } else if (e.type === 'income') {
      income += e.amount
    } else {
      expenses++
      spent += e.amount
    }
  }
  for (const [name,card] of cards) {
    const n = totals[name].count
    const value = card.querySelector('strong')
    value.textContent = n
    value.className = n >= 1000 ? 'thousands' : n >= 100 ? 'many' : ''
    const subtotal = card.querySelector('small')
    subtotal.textContent = money(totals[name].amount)
  }
  $('spent').textContent = money(spent)
  $('expense-count').textContent = expenses === 1 ? '1 despesa registrada' : expenses + ' despesas registradas'
  for (const [id,amount] of [['total-income',income],['total-expense',spent],['balance',income-spent]]) {
    const block = $(id)
    block.textContent = money(amount)
    if (id === 'balance') block.className = amount < 0 ? 'negative' : amount ? 'lime' : 'zero'
    block.classList.toggle('long',block.textContent.length > 9)
    block.classList.toggle('wide',block.textContent.length > 11)
  }
  // Metas simultâneas: a barra mostra a meta mais atrasada; só conta como atingida com as duas.
  const both = goal.goalType === 'both', financial = goal.goalType === 'revenue'
  const rideRate = count * 100 / goal.rides, moneyRate = income * 100 / goal.revenue
  const rate = both ? Math.min(rideRate, moneyRate) : financial ? moneyRate : rideRate
  const done = storage.goalMet({ rides:count, revenue:income }, goal)
  $('goal').classList.toggle('revenue',financial)
  $('goal').classList.toggle('both',both)
  $('goal-label').textContent = both ? 'Metas do dia' : financial ? 'Meta de faturamento' : 'Total de '+unit(true)+' hoje'
  const ridesDone = count >= goal.rides, moneyDone = income >= goal.revenue
  $('goal-done').textContent = done && !both ? '✓' : ''
  if (both) $('rides-today').innerHTML = `<span class="goal-chip${moneyDone?' done':''}">${moneyDone?'✓ ':''}${money(income)} / ${money(goal.revenue)}</span>`
  else $('rides-today').textContent = financial ? count+' '+unit(count!==1) : ''
  document.querySelector('#goal .figure').classList.toggle('done', both && ridesDone)
  $('current').textContent = financial ? money(income) : count
  $('target').textContent = financial ? money(goal.revenue) : goal.rides
  $('percentage').textContent = percent.format(!done ? Math.min(rate,99.9) : rate) + '%'
  $('bar').value = Math.min(100,rate)
  $('remaining').classList.toggle('achieved',done)
  if (done) {
    $('remaining').textContent = both ? 'METAS DIÁRIAS ATINGIDAS!' : 'META DIÁRIA ATINGIDA!'
  } else {
    const parts = [], left = goal.rides - count
    if (!financial && left > 0) parts.push(left === 1 ? '<b>1</b> '+unit() : '<b>' + left + '</b> '+unit(true))
    if (goal.goalType !== 'rides' && income < goal.revenue) parts.push('<b>' + money(goal.revenue - income) + '</b>')
    $('remaining').innerHTML = (parts.length === 1 && !financial && left === 1 ? 'Falta ' : 'Faltam ') + parts.join(' e ')
  }
  celebrate(goal, date, count, income, ridesDone, moneyDone)
  renderMode()
}
// Celebração: uma vez por meta e por dia; 4 s no centro da tela, um toque dispensa; não bloqueia o registro.
const CELEBRATED = 'alphilla.celebrated'
let celebrationTimer
function celebrate(goal, date, count, income, ridesDone, moneyDone) {
  let shown = []
  try { const saved = JSON.parse(localStorage.getItem(CELEBRATED)); if (saved?.date === date) shown = saved.shown } catch {}
  const met = goal.goalType === 'both' ? { rides:ridesDone, revenue:moneyDone, both:ridesDone && moneyDone }
    : { [goal.goalType]: goal.goalType === 'rides' ? ridesDone : moneyDone }
  const fresh = Object.keys(met).filter(key => met[key] && !shown.includes(key))
  if (!fresh.length) return
  try { localStorage.setItem(CELEBRATED, JSON.stringify({ date, shown:[...shown, ...fresh] })) } catch {}
  const kind = fresh.includes('both') ? 'both' : fresh.at(-1)
  const rides = count + ' de ' + goal.rides + ' ' + unit(true), cash = money(income) + ' de ' + money(goal.revenue)
  $('celebration').classList.toggle('double', kind === 'both')
  $('celebration-title').textContent = kind === 'both' ? 'META DUPLA CONQUISTADA!' : 'META DIÁRIA ATINGIDA!'
  $('celebration-goal').textContent = kind === 'both' ? 'Metas de ' + unit(true) + ' e de faturamento · Troféu Meta Dupla liberado'
    : kind === 'rides' ? 'Meta de ' + unit(true) : 'Meta de faturamento'
  $('celebration-detail').textContent = kind === 'both' ? rides + ' · ' + cash : kind === 'rides' ? rides : cash
  $('celebration').hidden = false
  document.documentElement.classList.add('glow')
  clearTimeout(celebrationTimer)
  celebrationTimer = setTimeout(endCelebration, 4000)
  let sound = true
  try { sound = localStorage.getItem('alphilla.sound') !== 'off' } catch {}
  if (sound) import('./fx.js').then(m => m.victory()).catch(() => {})
}
function endCelebration() {
  clearTimeout(celebrationTimer)
  $('celebration').hidden = true
  document.documentElement.classList.remove('glow')
}
$('celebration').onclick = endCelebration
// Manter tela ativa (opcional): só enquanto o app está visível; o sistema pode recusar.
let wake = null
async function keepAwake() {
  let on = false
  try { on = localStorage.getItem('alphilla.awake') === 'on' } catch {}
  if (!on || document.hidden || !('wakeLock' in navigator)) {
    if (!on && wake) { wake.release().catch(() => {}); wake = null }
    return
  }
  if (wake && !wake.released) return
  try { wake = await navigator.wakeLock.request('screen') } catch { wake = null }
}
document.addEventListener('visibilitychange', keepAwake)
window.addEventListener('awakechange', keepAwake)
document.documentElement.classList.toggle('still', localStorage.getItem('alphilla.motion') === 'off')
function renderMode() {
  for (const button of document.querySelectorAll('[data-values]')) {
    button.setAttribute('aria-pressed', String(button.dataset.values === String(prefs.values)))
  }
  for (const [name,card] of cards) {
    card.hidden = prefs.hidden.includes(name)
    card.querySelector('small').hidden = !prefs.values
  }
  const visible=[...cards.values()].filter(card=>!card.hidden).length
  $('cards').classList.toggle('extra',visible>4)
  $('empty').hidden = visible>0
  $('warning').hidden = prefs.values || !currentGoal || currentGoal.goalType === 'rides'
}
// Categorias da tela principal: refeitas só quando a lista das preferências muda.
let shownCategories = ''
function fillCategories() {
  const list = storage.categoriesOf(prefs), key = JSON.stringify(list), select = $('expense-category')
  if (key === shownCategories) return
  shownCategories = key
  const current = select.value
  select.replaceChildren(new Option('Sem categoria', ''), ...list.map(c => new Option(c, c)))
  select.value = list.includes(current) ? current : ''
}
async function refresh(withPrefs = false) {
  const id = ++revision
  const date = localDate()
  const [data, config] = await Promise.all([day(date), withPrefs ? getPrefs() : null])
  if (revision !== id) return
  if (config) {
    prefs = config
    applyTheme(prefs.theme)
    fillCategories()
  }
  render(data,date)
  personalCheck()
}
// Desafios pessoais em andamento: avalia depois do registro, fora do caminho do toque, e avisa ao encerrar.
let personalTimer
function personalCheck() {
  let on = false
  try { on = localStorage.getItem('alphilla.personal') === '1' } catch {}
  if (!on || !premium()) return
  clearTimeout(personalTimer)
  personalTimer = setTimeout(() => import('./personal.js').then(m => m.check(notify)).catch(() => {}), 600)
}
let recordTimer
function recordsChanged(invalidate = false) {
  if (!premium()) return
  clearTimeout(recordTimer)
  recordTimer = setTimeout(() => import('./records.js')
    .then(m => m.checkRecord(notify,invalidate)).catch(console.warn),350)
}
let scoreTimer
function queueScore(){
  try{
    if(!cloud||!premium()||!localStorage.getItem('alphilla.auto')||!navigator.onLine)return
    clearTimeout(scoreTimer)
    scoreTimer=setTimeout(()=>import('./scores.js').then(m=>m.sync()).catch(()=>{}),650)
  }catch{}
}
function changed() {
  queueScore()
  sync?.postMessage('changed')
  return refresh(true).then(() => recordsChanged(!$('admin').hidden)).catch(report)
}
function checkDate(force = false) {
  if (prefs && (force || localDate() !== displayedDate)) refresh(force).catch(report)
}
function resetRide() {
  $('ride').reset()
  $('ride-total').textContent = ''
  $('ride').hidden = true
  $('register').hidden = false
}
function switchTab(income) {
  if (pendingForm) return
  resetRide()
  $('income-tab').setAttribute('aria-pressed',String(income))
  $('expense-tab').setAttribute('aria-pressed',String(!income))
  $('income').hidden = !income
  $('expense').hidden = income
  checkDate()
}
function rideForm(platform) {
  $('platform').textContent = titleOf(platform)
  $('platform').dataset.id=platform
  $('platform').style.color=colorOf(platform)
  const noun=typeName(activity(platform)).toLowerCase()
  $('ride').querySelector('h2').firstChild.nodeValue=(noun==='registro'?'Novo ':'Nova ')+noun+' '
  $('ride').querySelector('label').firstChild.nodeValue='Valor (R$)'
  $('save-ride').textContent='Salvar '+noun
  $('platform').className = 'brand-' + BASE.indexOf(platform)
  $('register').hidden = true
  $('ride').hidden = false
  $('ride-amount').focus({preventScroll:true})
}
function readAmount(field, expense) {
  const value = parseMoney(field.value)
  if (value === null || (expense && value === 0)) {
    field.focus()
    notify(expense ? 'Informe uma despesa maior que zero.' : 'Informe um valor em reais e centavos.')
    return null
  }
  return value
}
async function saveForm(form, entry) {
  if (pendingForm || !writable()) return
  pendingForm = true
  const buttons = form.querySelectorAll('button')
  buttons.forEach(button => button.disabled = true)
  try {
    await putEntry(entry)
    if (form === $('ride')) resetRide()
    else { form.reset(); document.activeElement?.blur() }
    await changed()
  } catch (error) { report(error) }
  finally {
    pendingForm = false
    document.dispatchEvent(new Event('update-safe'))
    buttons.forEach(button => button.disabled = false)
  }
}
$('income-tab').onclick = () => switchTab(true)
$('expense-tab').onclick = () => switchTab(false)
$('cards').onclick = event => {
  const button = event.target.closest('button')
  if (!button || !writable()) return
  if(button.id==='empty-add')return showAdmin('add-platform')
  const { plus, minus } = button.dataset
  if (plus && prefs.values) return rideForm(plus)
  if(minus){
    const dlg=$('pick')
    if(dlg.open)return
    dlg.returnValue=''
    dlg.onclose=()=>{if(dlg.returnValue==='pick')showAdmin('ride',minus)}
    dlg.showModal()
    return
  }
  const operation = putEntry({type:'ride',platform:plus,amount:null})
  track(operation.then(changed).catch(report))
}
document.querySelector('.switch').onclick = event => {
  const choice = event.target.closest('button')
  if (!choice) return
  const values = choice.dataset.values === 'true'
  if (prefs.values === values) return
  prefs.values = values
  renderMode()
  track(savePrefs({ values }).then(changed).catch(err => { report(err); checkDate(true) }))
}
// Gorjeta opcional no mesmo formulário: vazio = zero; continua sendo uma única corrida.
function readTip() {
  const raw = $('ride-tip').value.trim()
  if (!raw) return 0
  const value = parseMoney(raw)
  if (value === null || value > 999999999) {
    $('ride-tip').focus()
    notify('Confira o valor da gorjeta.')
    return null
  }
  return value
}
function rideTotal() {
  const amount = parseMoney($('ride-amount').value.trim() || '0'), tip = parseMoney($('ride-tip').value.trim() || '0')
  $('ride-total').textContent = tip > 0 && amount !== null ? 'Total recebido: ' + money(amount + tip) : ''
}
$('ride-amount').oninput = $('ride-tip').oninput = rideTotal
const ride = (amount, tip) => ({type:'ride',platform:$('platform').dataset.id,amount,...(tip?{tip}:{})})
$('cancel-ride').onclick = resetRide
$('no-value').onclick = () => {
  const tip = readTip()
  if (tip !== null) saveForm($('ride'), ride(null, tip))
}
$('ride').onsubmit = event => {
  event.preventDefault()
  const amount = readAmount($('ride-amount'), false), tip = amount === null ? null : readTip()
  if (tip !== null) saveForm($('ride'), ride(amount, tip))
}
$('spend').onsubmit = event => {
  event.preventDefault()
  const amount = readAmount($('expense-amount'), true)
  const category = $('expense-category').value
  if (amount !== null) saveForm($('spend'), {type:'expense',description:$('description').value.trim(),amount,...(category?{category}:{})})
}
$('expense-amount').onkeydown = e => {
  if (e.key === 'Enter') { e.preventDefault(); $('description').focus() }
}
// O navegador pode oferecer instalação antes da primeira visita às configurações.
let admin, opening = false
const install = { prompt:null }
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  install.prompt = event
  if($('now'))$('now').hidden=false
  if ($('install')) $('install').hidden = false
})
window.addEventListener('appinstalled', () => {
  install.prompt = null
  if ($('install')) $('install').hidden = true
})
async function showAdmin(reportType = '',filter='',board) {
  if (pendingForm || opening) return
  opening = true
  try {
    admin ??= await import('./settings.js')
    if(board&&!$('admin').hidden)return admin.showChallenge(board)
    if (pendingForm || !$('admin').hidden) return
    history.pushState({settings:true},'')
    admin.openSettings({board,filter,undo,notify,changed,report,install,close:() => history.back()},reportType)
  } catch {
    if(!$('admin').hidden)admin?.closeSettings()
    notify('Configurações indisponíveis. Reconecte e reabra o aplicativo.')
  }
  finally { opening = false }
}
$('settings').onclick = () => showAdmin()
for (const button of document.querySelectorAll('[data-report]')) {
  button.onclick = () => showAdmin(button.dataset.report)
}
$('back').onclick = () => admin?.goBack()
window.addEventListener('popstate', () => {
  if ($('admin').hidden) return
  if (admin.goBack(true)) history.pushState({settings:true},'')
  else { admin.closeSettings(); checkDate(true) }
})
document.addEventListener('pointerdown', () => navigator.storage?.persist?.().catch(()=>{}), {once:true})
document.addEventListener('click', () => checkDate(),true)
document.addEventListener('submit', () => checkDate(),true)
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDate(true) })
for (const event of ['focus','pageshow']) window.addEventListener(event, () => checkDate(true))
if (sync) sync.onmessage = () => { checkDate(true); admin?.refreshReport(); recordsChanged(true) }
document.addEventListener('visibilitychange', () => admin?.refreshReport())
setInterval(() => { if (!document.hidden) checkDate() },1000)
prepare()
// Se app.js faltou no cache V6, o SW antigo pode combinar este arquivo
// com db.js da V6. Não abrir o banco nem gravar com versões misturadas.
if(!startup||!archived){
  location.replace('./recuperar.html')
}else try {
  const [initial]=await Promise.all([startup(),initAccess().catch(report)])
  prefs=initial.config
  applyTheme(prefs.theme)
  fillCategories()
  render(initial.data,initial.date)
  personalCheck()
  navigator.storage?.persist?.().catch(()=>{})
  $('home').inert = false
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add('live')))
  keepAwake()
  // Edição de homologação com banco próprio: oferece copiar o histórico do app anterior deste aparelho.
  if (storage.DB_NAME !== storage.APP_ID) import('./legacy.js').then(m => m.offer({ notify, changed, report })).catch(console.warn)
  try{
    const info=JSON.parse(document.querySelector('meta[name=release]')?.content||'null')
    if(info){
      const old=localStorage.getItem('alphilla.build')
      if(old!==info.build){
        localStorage.setItem('alphilla.build',info.build)
        if(old||initial.upgraded)notify('Atualização concluída · '+info.version)
      }
    }
  }catch{}
  function invitation(resume=false){
    if(!cloud)return false
    const url=new URL(location.href)
    let id=url.searchParams.get('convite')??(url.hash.startsWith('#convite=')?url.hash.slice(9):null)
    try{
      const received=url.searchParams.get('recebido')
      if(received!==null){
        url.searchParams.delete('recebido')
        history.replaceState(history.state,'',url)
        if(localStorage.getItem('alphilla.received')!==received){
          id=received
          localStorage.setItem('alphilla.received',received)
        }
      }
      if(id!==null){
        if(/^[\w-]{32}$/.test(id)){
          localStorage.setItem('alphilla.invite',id)
          if(!received&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches)
            document.querySelector('link[rel=manifest]').href='./api/invite.webmanifest?id='+id
        }
        url.searchParams.delete('convite');url.hash=''
        history.replaceState(history.state,'',url)
      }else if(resume)id=localStorage.getItem('alphilla.invite')
    }catch{}
    if(id===null)return false
    $('guide')?.close()
    import('./challenge.js').then(m=>m.invite(id,{
      account:()=>showAdmin('account'),enter:d=>showAdmin('challenge','',d)
    })).catch(report)
    return true
  }
  // Link de ativação (/ativar#CODIGO → /#ativar=CODIGO): abre Acesso e planos com o código preenchido.
  function activationLink(){
    if(!cloud||!location.hash.startsWith('#ativar'))return false
    let code=''
    try{code=decodeURIComponent(location.hash.slice(8)).replace(/[^A-Za-z0-9-]/g,'').slice(0,14)}catch{}
    try{sessionStorage.setItem('alphilla.activate',code)}catch{}
    const url=new URL(location.href)
    url.hash=''
    history.replaceState(history.state,'',url)
    $('guide')?.close()
    showAdmin('account')
    return true
  }
  window.addEventListener('hashchange',()=>activationLink()||invitation())
  window.addEventListener('accesschange',()=>{queueScore();if(premium()&&!$('invitation'))invitation(true)})
  window.addEventListener('challenge-end',()=>notify('Desafio encerrado. Confira o resultado em Jogos e desafios.'))
  window.addEventListener('online',queueScore)
  window.addEventListener('pageshow',queueScore)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)queueScore()})
  queueScore()
  try{
    if(!activationLink()&&!invitation(true)&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches&&!localStorage.getItem('install-guide')){
      import('./help.js').then(m=>{if($('admin').hidden&&!document.querySelector('dialog[open]'))m.guide(install)}).catch(()=>{})
    }
  }catch{}
} catch (error) {
  console.error(error)
  $('home').inert = false
  $('home').innerHTML = '<div class="panel stack"><h2>Armazenamento indisponível</h2><p>Não apague os dados. Feche outras abas do app e tente novamente.</p><button class="primary">Tentar de novo</button></div>'
  $('home').querySelector('button').onclick = () => location.reload()
}
