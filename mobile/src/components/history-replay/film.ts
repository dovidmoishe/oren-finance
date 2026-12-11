import type { historyReplay } from '@/lib/history-replay'

// One canvas drives both the preview and the exported video. The controls live outside it.
export function filmHtml(replay: ReturnType<typeof historyReplay>, painting: string) {
  const data = JSON.stringify(replay).replaceAll('<', '\\u003c')
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<style>body{margin:0;background:#fff}canvas{display:block;width:100%}</style></head>
<body><canvas width="720" height="900"></canvas><script>
const film = ${data}
const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d')
const art = new Image()
const ink = '#231f2d', purple = '#7255be', muted = '#686275'
const points = film.points
const values = points.flatMap(p => [p.value, p.hold])
const high = Math.max(...values), low = Math.min(...values)
const x = i => 48 + 624 * i / (points.length - 1)
const y = value => high === low ? 518 : 615 - 194 * (value - low) / (high - low)

function text(label, left, top, size, weight, color, width, align = 'left') {
  ctx.font = weight + ' ' + size + 'px -apple-system, system-ui, sans-serif'
  ctx.textAlign = align
  ctx.fillStyle = color
  ctx.fillText(label, left, top, width)
}

function curve(key, position, color, dashed) {
  const i = Math.floor(position)
  const a = points[i], b = points[i+1] || a
  const end = y(a[key]) + (position-i) * (y(b[key])-y(a[key]))
  ctx.beginPath()
  for (let j = 0; j <= i; j++) ctx.lineTo(x(j), y(points[j][key]))
  ctx.lineTo(x(position), end)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.setLineDash(dashed ? [8,10] : [])
  ctx.lineWidth = dashed ? 4 : 6
  ctx.strokeStyle = color
  ctx.stroke()
  ctx.setLineDash([])
  if (!dashed) {
    ctx.lineTo(x(position), 648)
    ctx.lineTo(48, 648)
    const shade = ctx.createLinearGradient(0,410,0,648)
    shade.addColorStop(0,'rgba(128,97,208,.24)')
    shade.addColorStop(1,'rgba(128,97,208,0)')
    ctx.fillStyle = shade
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x(position),end,10,0,Math.PI*2)
    ctx.fillStyle = purple
    ctx.fill()
  }
}

function draw(ms) {
  const progress = Math.max(0, Math.min(1, (ms-650)/film.duration))
  const position = progress * (points.length-1)
  const index = Math.floor(position)
  const point = points[index]
  ctx.fillStyle = '#fff'
  ctx.fillRect(0,0,720,900)
  if (art.naturalWidth) {
    const width = 720 + progress * 32
    ctx.drawImage(art,(720-width)/2,-50,width,width*art.height/art.width)
    const fade = ctx.createLinearGradient(0,95,0,270)
    fade.addColorStop(0,'rgba(255,255,255,0)')
    fade.addColorStop(1,'#fff')
    ctx.fillStyle = fade
    ctx.fillRect(0,95,720,300)
  }
  text('Oren',44,63,36,750,ink,130)
  text('Try on history',676,61,26,600,ink,300,'right')
  text(film.assets,46,240,32,650,ink,628)
  text(point.amount,42,326,76,700,ink,630)
  text(point.change,46,374,31,650,purple,240)
  text(point.date,674,374,27,500,muted,368,'right')
  curve('hold', position, '#aaa5b2', true)
  curve('value', position, purple, false)
  let event = index
  while (event > 0 && !points[event].action) event--
  const elapsed = ms - 650 - event * film.duration / (points.length-1)
  const final = elapsed >= 1300 && progress === 1
  const recent = event > 0 && elapsed < 1300
  const caption = final ? film.summary : recent ? points[event].action + ' · ' + points[event].date : 'The rules'
  ctx.fillStyle = purple
  ctx.fillRect(46,674,36,5)
  text(caption,98,687,27,600,ink,576)
  ctx.fillStyle = '#aaa5b2'
  ctx.fillRect(46,731,13,4)
  ctx.fillRect(69,731,13,4)
  text('Buy and hold',98,743,27,500,muted,250)
  text(point.benchmark,674,743,28,600,muted,320,'right')
  ctx.fillStyle = '#e9e6ef'
  ctx.fillRect(46,780,628,2)
  text(film.disclosure,46,830,24,550,ink,628)
  text(film.range,46,868,22,450,muted,420)
  text(film.attribution || 'oren.finance',674,868,22,600,muted,285,'right')
}

${playback}
art.onload = art.onerror = start
art.src = 'data:image/webp;base64,${painting}'
</script></body></html>`
}

const playback = `
const send = value => window.ReactNativeWebView.postMessage(value)
let recorder, frame, last, elapsed = 0, paused = false
function record() {
  const type = ['video/mp4;codecs=avc1.42E01F','video/mp4','video/webm'].find(t => MediaRecorder.isTypeSupported(t))
  if (!type) throw Error('No encoder')
  const stream = canvas.captureStream(30)
  const chunks = []
  recorder = new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:3000000})
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
  let failed = false
  recorder.onerror = () => {
    failed = true
    send('unsupported')
  }
  recorder.onstop = () => {
    stream.getTracks().forEach(track => track.stop())
    if (failed) return
    const file = new Blob(chunks,{type:type.split(';')[0]})
    if (!file.size) return send('unsupported')
    const reader = new FileReader()
    reader.onload = () => send(reader.result)
    reader.onerror = () => send('unsupported')
    reader.readAsDataURL(file)
  }
  recorder.start()
}

function tick(now) {
  elapsed += now - last
  last = now
  draw(elapsed)
  if (elapsed >= film.duration + 3500) {
    if (recorder?.state === 'recording') recorder.stop()
    send('ended')
  } else frame = requestAnimationFrame(tick)
}

function start() {
  draw(0)
  try { record() } catch { send('unsupported') }
  last = performance.now()
  frame = requestAnimationFrame(tick)
  send('playing')
}

window.toggle = () => {
  if (elapsed >= film.duration + 3500) {
    elapsed = 0
  } else if (!paused) {
    cancelAnimationFrame(frame)
    if (recorder?.state === 'recording') recorder.pause()
    paused = true
    return send('paused')
  }
  if (recorder?.state === 'paused') recorder.resume()
  paused = false
  last = performance.now()
  frame = requestAnimationFrame(tick)
  send('playing')
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !paused && elapsed < film.duration + 3500) window.toggle()
})
`
