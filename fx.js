// Assinatura sonora original do Alphilla (≈ 4 s), sintetizada no aparelho: sem arquivo de áudio.
// Motivo próprio em Ré maior: arpejo ascendente, suspensão curta e acorde final que se apaga.
// Carregado só na celebração; nunca na abertura nem no caminho do toque.
let ctx
const NOTES = [
  // [início s, frequência Hz, duração s, volume relativo]
  [0.00, 587.33, 0.20, 0.9], [0.15, 739.99, 0.20, 0.9], [0.30, 880.00, 0.22, 0.95], [0.47, 1174.66, 0.55, 1],
  [1.02, 987.77, 0.24, 0.75], [1.24, 1108.73, 0.28, 0.8],
  [1.52, 1174.66, 2.3, 0.9], [1.52, 880.00, 2.3, 0.55], [1.52, 739.99, 2.3, 0.5], [1.52, 587.33, 2.3, 0.45], [1.52, 293.66, 2.3, 0.35]
]
function voice(out, t, freq, dur, level) {
  const tone = ctx.createOscillator(), shine = ctx.createOscillator(), env = ctx.createGain(), shineGain = ctx.createGain()
  tone.type = 'triangle'; tone.frequency.value = freq
  shine.type = 'sine'; shine.frequency.value = freq * 2; shineGain.gain.value = 0.18
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(level, t + 0.02)
  env.gain.exponentialRampToValueAtTime(level * 0.55, t + Math.min(0.25, dur * 0.5))
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  tone.connect(env); shine.connect(shineGain).connect(env); env.connect(out)
  for (const o of [tone, shine]) { o.start(t); o.stop(t + dur + 0.05) }
}
export async function victory() {
  const Audio = window.AudioContext || window.webkitAudioContext
  if (!Audio) return false
  // Em navegadores que expõem a sessão de áudio (iOS), respeita a chave silenciosa.
  try { if (navigator.audioSession) navigator.audioSession.type = 'ambient' } catch {}
  ctx ??= new Audio({ latencyHint: 'playback' })
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
  if (ctx.state !== 'running') return false
  const t0 = ctx.currentTime + 0.05
  const master = ctx.createGain(), comp = ctx.createDynamicsCompressor()
  master.gain.setValueAtTime(0.0001, t0)
  master.gain.exponentialRampToValueAtTime(0.14, t0 + 0.04)
  master.gain.setValueAtTime(0.14, t0 + 3.3)
  master.gain.exponentialRampToValueAtTime(0.0001, t0 + 3.95)
  master.connect(comp).connect(ctx.destination)
  for (const [at, freq, dur, level] of NOTES) voice(master, t0 + at, freq, dur, level * 0.5)
  return true
}
