// Execute python tools/version.py a cada publicação após alterar o aplicativo.
const VERSION = 'hml-1893df864d07-fa0e83355933a862'
const RELEASE={"version":"PRIME 1.0-hml.1","date":"18/12/2026","news":"Nova interface PRIME, celebração de meta com som, faróis de LED e opção de manter a tela ativa.","fix":"Edição de teste com dados separados; o app anterior continua intacto.","build":"1893df864d07"}
const HASHES={"access.js":"c67966a7874796b2153a320cf992bd095d07c43ba1ee6303f9b470ade6815566","app.js":"54a549bc78a4188284103bfc63dabc1d8f48ba3e6f3bc24306fa3d4334b87a97","backup.js":"b6bfbac26ba34fc3dfe052e1af9f1c0575047cc734a9d9d031592fc32ddd5c09","car.svg":"f8a8cfc4c47fd54fb01b41ea96298dfcf2d4485ecf670c0b4087b5098484e1b5","db.js":"776600dcf6e05ac012c76e91ced25c7ddc5904e0d4c11ec90c96e30f7d3970f2","fx.js":"9cf107262a7c6f1ebe7fd317f2a05e774272720eed3f23aa617bb6b56040f2e8","help.js":"8c0faaf2498b4ef16235c9cbc706f029a02e87b9674776aa8745993375c3e033","history.css":"01d367e20680822853f6b07f4f425d1e827d5e04c0376d725b318434a5a4d444","history.js":"c7a3e4192cb07cfd5145a18e133776e998159e4b900b4c754f22eca2ab5c63a4","icon-192.png":"8eefec4d1a049179c115115ab7a1bcdfe7bb46e78fd78712c9a6c279404bd03b","icon-512.png":"2be0455a1f6fe8e1a09ece8ef5c699ebf81ec95961a0f5666c0fc53e2d2116f0","./":"6f50f481337b84279f4dd9263ee03da927fcaf874735b95a3991bf1b1b565aa1","legacy.js":"6d69252ab1a76ebf34bb2b52624cc73bb1d3c53eb1c363ad94b0e39324dfa450","manifest.webmanifest":"d08214cec426801d5d2fedbaee1e70ab2daa813e26856b92b2dd483b8e85a60d","maskable.png":"142c7021ab341b980099cf7d3400ae5130fb89040a6dee038ffd0395fb3d09e4","pdf.js":"f629dc734cbd066add99a97bc0b2d01b7f8d81719e6a33d8ef63ef9b80cecfda","personal.js":"51113ea5df698297df2e6cad5173f0685ffaeb330025314ad5a443452eb03d8e","platforms.js":"4e0541b6dbb26a4bdc80f0d966873d482bb7da62d6b5b73de542f4498e997a07","records.js":"031308cb8143a905d396332f9e269c2c4a82e7cfa307028fd5efc99f90648d47","recuperar.html":"70e02203e67c0239d8683dcedb1dcfaf4d3f86bdddc6db4937a1d94d6545f8d8","recuperar.js":"26f673606cb04c24565485b02718d3523db1d30e1d6b07f1f10a809d8747bb1a","settings.js":"ef33ccb8b612933a4ad1ecc75624107e33b85a9f68669998373c5535113dc91a","shifts.js":"f34ecffb597f7b3d875fbe3e2787635bd4a4fda584a41f19d25feec207cdbd9e","style.css":"11ee763f66309b21748ae610bb092aca115bcef5bf114a0a5a64b8d95086d0dc","theme.js":"20ce43fe0fb01f111533fedd822a44e50689305822e02ce560dba66a78f2019f","trophies.js":"6cf788647ef29ee5422bc43a9f4ec26ede1c4180b43622a3f44bbdb224d2576b","ui.js":"3c69c092f4d3a77b42fc2c6e5fa4bd5f37131a1aa1d4a82ccf2d6f2e8ff9e371","updates.js":"bd3b2da22b9723b7e5de56b36ba0341d91a3cd6474e825fc160837f3aba80d29"}
async function validAsset(url,response){
  if(!response?.ok||response.redirected||(url.endsWith('.js')&&!/javascript/.test(response.headers.get('content-type'))))return false
  const hash=HASHES[url.slice(base.length)||'./']
  if(!hash)return true
  const bytes=await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer())
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')===hash
}
const PREFIX = 'alphilla-contador-prime-hml-shell-'
const CACHE = PREFIX + VERSION
const FILES = [
  './','app.js','ui.js','db.js','theme.js','history.js','settings.js','style.css','history.css',
  'manifest.webmanifest','icon-192.png','icon-512.png','maskable.png','car.svg',
  'access.js','backup.js','shifts.js','platforms.js','help.js','updates.js','fx.js','legacy.js'
]
// Somente o servidor de ensaio injeta este prefixo e o acesso simulado.
FILES.push('records.js','trophies.js','personal.js','pdf.js')
if (VERSION.startsWith('dev-') || VERSION.startsWith('preview-')) FILES.push('account.js','lease.js','records.js','trophies.js','plans.js','pdf.js','challenge.js','scores.js','personal.js')
const base = self.registration.scope
const paths = new Set(FILES.map(path => new URL(path,base).href))

self.addEventListener('install', event => {
  // Instala somente quando todos os recursos da versão estiverem disponíveis.
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE)
    await cache.addAll([...paths].map(url=>new Request(url,{cache:'reload'})))
    for(const url of paths){
      const response=await cache.match(url,{ignoreVary:true})
      if(!await validAsset(url,response)){
        await caches.delete(CACHE)
        throw Error('Atualização incompleta')
      }
    }
  })())
})
// A página de recuperação pode substituir a versão travada sem limpar dados.
self.addEventListener('message',event=>{
  if(event.data==='release')event.ports[0]?.postMessage(RELEASE)
  if(event.data==='install-now'&&event.ports[0])event.waitUntil((async()=>{
    const tabs=(await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(t=>t.url.startsWith(base))
    const ok=tabs.length===1&&tabs[0].id===event.source.id
    event.ports[0].postMessage(ok)
    if(ok)await self.skipWaiting()
  })())
  if(event.data==='activate-repair'&&event.source?.url?.startsWith(base+'recuperar'))
    event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', event => {
  // A versão anterior continua até a última janela aberta ser fechada.
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const {request} = event
  if (request.method !== 'GET' || !request.url.startsWith(base)) return
  const url = new URL(request.url)
  url.search = ''
  // Pages redireciona index.html. Navegações offline exigem a resposta final sem redirecionamento.
  const key = url.href === base + 'index.html' ? base : url.href
  if (!paths.has(key)) return
  event.respondWith((async()=>{
    let cache
    try{
      cache=await caches.open(CACHE)
      const hit=await cache.match(key,{ignoreVary:true})
      if(hit?.ok&&!hit.redirected)return hit
    }catch{/* A rede ainda pode suprir uma falha de leitura do cache. */}
    const response=await fetch(key,{cache:'reload'})
    if(!await validAsset(key,response)){
      if(request.mode==='navigate')return response
      return Response.error()
    }
    if(cache){
      try{await cache.put(key,response.clone())}catch{/* A resposta continua utilizável. */}
    }
    return response
  })())
})
