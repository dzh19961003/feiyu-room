// Whale room — Host half.
//
// Owns the scene state machine and serves the images, so the browser half only
// has to render one image. Keeping the decision on the Host means it reads the
// real harness state (turns, session events) instead of guessing from the UI.
//
// Scene rules:
//   * wake-up sequence running                                  -> waking
//   * a session has an open turn (turn/start .. turn/end)       -> typing
//   * nothing open, last activity younger than idleMs           -> typing
//   * otherwise                                                 -> sleeping
//
// Waking is a one-shot transition: a user message that arrives while she is
// sleeping starts the wake animation for its exact duration (wakeMs), and only
// then does the scene fall through to typing.
//
// A cold start has no activity, so it sleeps immediately.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
// Diagnostics are opt-in so a plain install leaves nothing behind on the
// machine: set DSH_WHALE_ROOM_DIAG=1 to trace into the temp directory, or set
// it to a file path to trace somewhere of your own.
const DIAG = process.env.DSH_WHALE_ROOM_DIAG
  ? process.env.DSH_WHALE_ROOM_DIAG === '1'
    ? join(tmpdir(), 'whale-room-host.log')
    : process.env.DSH_WHALE_ROOM_DIAG
  : null
const diag = (message) => {
  if (DIAG === null) return
  try { appendFileSync(DIAG, new Date().toISOString() + ' ' + message + '\n') } catch { /* diagnostics only */ }
}

diag('module loaded')

const ASSETS = {
  'chair.png': ['assets/chair.png', 'image/png'],
  // the room with its flat blue backdrop cut out; the backdrop is a separate
  // layer that only shows while the pointer is over the plugin
  'room-cut.png': ['assets/whale-room-cut.png', 'image/png'],
  // the pane painted by the clock: full 1254 canvases that already carry the
  // window frame, so they drop straight onto the room at the same coordinates
  'window-night.png': ['assets/ui-window-night.png', 'image/png'],
  'window-sunset.png': ['assets/ui-window-sunset.png', 'image/png'],
  // the pane is painted empty in whale-room-cut.png: everything that flies past
  // the window is its own transparent PNG, listed here and in SKY_FLYERS
  // notebook UI: the prompt bubble, the opened notebook, and its close button
  'ui-book-bubble.png': ['assets/ui-book-bubble.png', 'image/png'],
  'ui-notebook.png': ['assets/ui-notebook.png', 'image/png'],
  'ui-close.png': ['assets/ui-close.png', 'image/png'],
  // dream bubble over her head while sleeping: pop animation + its held frame
  'bubble.apng': ['assets/bubble.apng', 'image/png'],
  'bubble-idle.png': ['assets/bubble-idle.png', 'image/png'],
  // dream content shown inside the bubble
  'bubble-icon-rice.apng': ['assets/bubble-icon-rice.apng', 'image/png'],
  'bubble-icon-text.apng': ['assets/bubble-icon-text.apng', 'image/png'],
  'bubble-icon-token-text.apng': ['assets/bubble-icon-token-text.apng', 'image/png'],
  'typing.apng': ['assets/typing.apng', 'image/png'],
  'sleeping.apng': ['assets/sleeping.apng', 'image/png'],
  'waking.apng': ['assets/waking.apng', 'image/png'],
  // whole-scene render (1254x1254, its own room): used only for the eating variant
  'eating.apng': ['assets/eating.apng', 'image/png'],
  // 82x95 loop that replaces what the desk monitor is showing
  'monitor.apng': ['assets/monitor.apng', 'image/png'],
  // idle screen pool: the first of a series, rotated while she is parked at the desk
  'monitor-bili.apng': ['assets/monitor-bili.apng', 'image/png'],
  'monitor-claude.apng': ['assets/monitor-claude.apng', 'image/png'],
  'monitor-liang.apng': ['assets/monitor-liang.apng', 'image/png'],
  'monitor-dragon.apng': ['assets/monitor-dragon.apng', 'image/png'],
  // lifting cutscene: all three share one 1109x1419 canvas, so the pinch point
  // registers onto the collar tip when they are stacked at the same position
  'feiyu-lift.png': ['assets/feiyu-lift.png', 'image/png'],
  'hand-open.png': ['assets/hand-open.png', 'image/png'],
  'hand-pinch.png': ['assets/hand-pinch.png', 'image/png'],
}

export const name = 'feiyu-room'
export const inject = ['webServer']

// ---- pricing ---------------------------------------------------------------
// DeepSeek bills two windows. Beijing time Monday to Friday, 09:00-12:00 and
// 14:00-18:00 is 高峰 (peak, full list price); everything else — the rest of the
// clock, weekends, and Chinese statutory holidays all day — is 空闲 (off-peak,
// half price). A message is priced by the period its own timestamp fell in, so a
// turn that straddles the boundary is billed correctly per message.
//
// The numbers below are the published peak list prices in CNY per million
// tokens (deepseek-flash / deepseek-v4-pro). `price` and `models` in the plugin
// config override them; `offPeak.ratio`, `offPeak.windows`, `offPeak.holidays`
// and `offPeak.timeZone` tune the calendar.
export const DEFAULT_PEAK_PRICES = {
  'deepseek-flash': { input: 2, cacheWrite: 2, cacheRead: 0.04, output: 8 },
  'deepseek-v4-pro': { input: 9, cacheWrite: 9, cacheRead: 0.3, output: 27 },
}
export const DEFAULT_PEAK_WINDOWS = [
  { days: '1-5', from: '09:00', to: '12:00' },
  { days: '1-5', from: '14:00', to: '18:00' },
]
const RATE_KEYS = ['input', 'cacheWrite', 'cacheRead', 'output']
const WEEKDAYS = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }

const asNumber = (value) => {
  if (value === undefined || value === null || value === '') return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

/** `HH:MM` as minutes past midnight; undefined when the text is not a time. */
const clockMinutes = (text) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? '').trim())
  if (match === null) return undefined
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return undefined
  return hours * 60 + minutes
}

/** `1-5`, `1,2,3` or `6-7` as a set of ISO weekday numbers (Mon = 1). */
const weekdaySet = (text) => {
  const days = new Set()
  for (const piece of String(text ?? '1-5').split(',')) {
    const range = /^(\d)\s*-\s*(\d)$/.exec(piece.trim())
    if (range !== null) {
      const from = Number(range[1])
      const to = Number(range[2])
      for (let day = Math.max(1, Math.min(from, to)); day <= Math.max(from, to); day += 1) days.add(day)
      continue
    }
    const day = Number(piece.trim())
    if (Number.isInteger(day) && day >= 1 && day <= 7) days.add(day)
  }
  return days
}

/** A wall clock in the pricing time zone, as the numbers the calendar needs. */
const clockParts = (when, formatter) => {
  const parts = {}
  for (const part of formatter.formatToParts(new Date(when))) parts[part.type] = part.value
  return {
    // en-US short names are Mon..Sun; the slice keeps a stray dot or narrow form from breaking the map
    weekday: WEEKDAYS[String(parts.weekday).slice(0, 3)] ?? 1,
    minutes: (Number(parts.hour) % 24) * 60 + Number(parts.minute),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  }
}

/**
 * Build the price book for one plugin instance: which period a timestamp falls
 * in, what a million tokens cost in that period, and what one usage costs.
 * @param config - the plugin config (`price`, `models`, `offPeak`).
 */
export function createPricing(config) {
  const offPeak = config?.offPeak ?? {}
  const timeZone = typeof offPeak.timeZone === 'string' && offPeak.timeZone !== ''
    ? offPeak.timeZone
    : 'Asia/Shanghai'
  const ratio = offPeak.ratio ?? 0.5
  // weekends are off-peak all day unless the config says otherwise
  const weekendsOffPeak = offPeak.weekends !== false
  const holidays = new Set(
    (Array.isArray(offPeak.holidays) ? offPeak.holidays : [])
      .filter((day) => typeof day === 'string')
      .map((day) => day.trim()),
  )
  const windows = (Array.isArray(offPeak.windows) ? offPeak.windows : DEFAULT_PEAK_WINDOWS)
    .map((window) => ({
      days: weekdaySet(window?.days),
      from: clockMinutes(window?.from),
      to: clockMinutes(window?.to),
    }))
    .filter((window) => window.from !== undefined && window.to !== undefined && window.days.size > 0)

  const options = {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }
  let formatter
  try {
    formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone })
  } catch {
    // an unknown time zone must not take the scene down: fall back to local time
    formatter = new Intl.DateTimeFormat('en-US', options)
  }

  const peakRateCache = new Map()
  /** Peak list rates for one model, after the config's own overrides. */
  const peakRates = (model) => {
    const key = typeof model === 'string' ? model : ''
    const cached = peakRateCache.get(key)
    if (cached !== undefined) return cached
    const rates = { ...(DEFAULT_PEAK_PRICES[key] ?? DEFAULT_PEAK_PRICES['deepseek-flash']) }
    const general = config?.price
    if (general !== null && typeof general === 'object') {
      for (const name of RATE_KEYS) {
        const value = asNumber(general[name])
        if (value !== undefined) rates[name] = value
      }
    }
    const perModel = config?.models?.[key]
    if (perModel !== null && typeof perModel === 'object') {
      for (const name of RATE_KEYS) {
        const value = asNumber(perModel[name])
        if (value !== undefined) rates[name] = value
      }
    }
    peakRateCache.set(key, rates)
    return rates
  }

  /** Whether a timestamp is peak time: a weekday inside a window, not a holiday. */
  const isPeak = (when) => {
    const clock = clockParts(Number.isFinite(when) ? when : Date.now(), formatter)
    if (weekendsOffPeak && clock.weekday >= 6) return false
    if (holidays.has(clock.date)) return false
    return windows.some((window) => window.days.has(clock.weekday)
      && (window.from <= window.to
        ? clock.minutes >= window.from && clock.minutes < window.to
        : clock.minutes >= window.from || clock.minutes < window.to))
  }

  /** Off-peak is a share of the peak rate, per bucket when the config is an object. */
  const ratioOf = (name) => {
    if (typeof ratio === 'number') return Number.isFinite(ratio) ? ratio : 0.5
    if (ratio !== null && typeof ratio === 'object') return asNumber(ratio[name]) ?? 0.5
    return 0.5
  }

  /** Effective rates per million tokens for one model at one instant. */
  const ratesAt = (model, when) => {
    const peak = peakRates(model)
    if (isPeak(when)) return peak
    return {
      input: peak.input * ratioOf('input'),
      cacheWrite: peak.cacheWrite * ratioOf('cacheWrite'),
      cacheRead: peak.cacheRead * ratioOf('cacheRead'),
      output: peak.output * ratioOf('output'),
    }
  }

  /** Cost in CNY of one usage record, priced by the period it occurred in. */
  const cost = (usage, model, when) => {
    if (usage === null || typeof usage !== 'object') return 0
    const rates = ratesAt(model, when)
    return (
      (asNumber(usage.inputTokens) ?? 0) * rates.input
      + (asNumber(usage.cacheWriteTokens) ?? 0) * rates.cacheWrite
      + (asNumber(usage.cacheReadTokens) ?? 0) * rates.cacheRead
      + (asNumber(usage.outputTokens) ?? 0) * rates.output
    ) / 1e6
  }

  return {
    isPeak,
    ratesAt,
    cost,
    /** What the browser may show about the current window. */
    describe: (when = Date.now()) => ({
      peak: isPeak(when),
      ratio: {
        input: ratioOf('input'),
        cacheWrite: ratioOf('cacheWrite'),
        cacheRead: ratioOf('cacheRead'),
        output: ratioOf('output'),
      },
      timeZone,
      windows: windows.map((window) => ({
        days: [...window.days].join(','),
        from: window.from,
        to: window.to,
      })),
    }),
  }
}

export function apply(ctx, config) {
  diag('apply start')
  const idleMs = Number(config?.deskMs ?? config?.idleMs ?? 300000)   // 5 min parked at the desk
  const wakeMs = Number(config?.wakeMs ?? 5800)   // 174 frames x 33.33ms
  // Debug panel, off unless the profile says so: config.gm = true
  const gmEnabled = config?.gm === true
  const busy = new Set()
  let lastActiveAt = 0
  let lastReason = 'boot'
  let wakeUntil = 0
  let lastWakeReason = null
  let hits = 0
  // what the browser was last told, so the wake trigger does not depend on
  // whether turn/start or user/message happens to be appended first
  let lastShownMode = 'sleeping'

  // ---- spending ------------------------------------------------------------
  // Money comes from the token usage the harness records on every assistant
  // message, priced at that message's own timestamp, so peak and off-peak
  // rates follow the wall clock (see createPricing above).
  const pricing = createPricing(config)
  const SPEND_FILE = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'storages', 'whale-room-spending.json')
  const dayKey = (t) => {
    const d = new Date(t === undefined ? Date.now() : t)
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  }
  const spend = { day: dayKey(), today: 0, total: 0, last: 0, turns: 0 }
  // cost of the turn that is still running, per session
  const pendingCost = new Map()

  try {
    const saved = JSON.parse(readFileSync(SPEND_FILE, 'utf8'))
    spend.total = Number(saved.total) || 0
    spend.last = Number(saved.last) || 0
    spend.turns = Number(saved.turns) || 0
    if (saved.day === spend.day) spend.today = Number(saved.today) || 0
    diag('spend loaded: total ' + spend.total.toFixed(4) + ' from ' + SPEND_FILE)
  } catch { /* first run, or an unreadable file: start from zero */ }

  const saveSpend = () => {
    try {
      mkdirSync(dirname(SPEND_FILE), { recursive: true })
      writeFileSync(SPEND_FILE, JSON.stringify(spend), 'utf8')
    } catch (error) {
      diag('spend save failed: ' + String(error?.message ?? error))
    }
  }

  // cost of one assistant message's usage, in CNY, at the price of its own minute
  const costOf = (usage, model, when) => pricing.cost(usage, model, when)

  const rollDay = () => {
    const today = dayKey()
    if (spend.day !== today) {
      spend.day = today
      spend.today = 0
    }
  }

  // A reload (install / update / disable) disposes this instance in the middle
  // of a turn: bank what that turn already cost, so the next instance — which
  // never sees those messages — does not quietly lose the money.
  ctx.effect(() => ctx.on('dispose', () => {
    let carried = 0
    for (const cost of pendingCost.values()) carried += cost
    pendingCost.clear()
    if (carried <= 0) return
    rollDay()
    spend.last = carried
    spend.today += carried
    spend.total += carried
    spend.turns += 1
    saveSpend()
    diag('spend: +' + carried.toFixed(4) + ' banked on dispose  total ' + spend.total.toFixed(4))
  }))

  // ---- work variant: typing at the desk vs eating rice at the desk ----------
  // While work is running: a tool call in flight means "working" (typing),
  // otherwise "thinking" (eating), with a 3s minimum hold and a 5-10s random
  // rotation as the fallback when there is no tool signal at all.
  // With work stopped she stays at the desk: an eating loop already playing is
  // allowed to finish (EAT_LOOP_MS), then she types until the desk hold expires.
  const MIN_HOLD = 3000
  const NO_SIGNAL_MS = 60000
  const EAT_LOOP_MS = 1100            // one full pass of eating.apng (8 x ~137ms)
  let inTool = false
  let lastToolSignalAt = 0
  let variant = 'typing'
  let variantSince = Date.now()
  let candidate = 'typing'
  let candidateSince = Date.now()
  let rotateAt = Date.now() + 5000
  let eatGraceUntil = 0
  let forceIdleUntil = 0      // GM test hook: pretend no work is running
  let variantReason = 'boot'

  const tickVariant = (now, mode, workActive) => {
    if (mode !== 'typing') {
      // leaving the desk resets the clock so the next work burst starts clean
      variant = 'typing'
      variantSince = now
      candidate = 'typing'
      candidateSince = now
      rotateAt = now + 5000
      eatGraceUntil = 0
      variantReason = 'idle'
      return
    }
    if (!workActive) {
      // parked at the desk: finish the eating loop that is already playing, then
      // settle on typing and stay there (no rotation while idle)
      if (variant === 'eating') {
        if (eatGraceUntil === 0) eatGraceUntil = now + EAT_LOOP_MS
        if (now < eatGraceUntil) return
        variant = 'typing'
        variantSince = now
        candidate = 'typing'
        candidateSince = now
        variantReason = 'eat-finished'
        return
      }
      eatGraceUntil = 0
      variantReason = variantReason === 'boot' ? 'boot' : 'desk-idle'
      return
    }
    eatGraceUntil = 0
    const want = inTool ? 'typing' : 'eating'
    if (want !== candidate) {
      candidate = want
      candidateSince = now
    }
    const held = now - variantSince >= MIN_HOLD && now - candidateSince >= MIN_HOLD
    if (now - lastToolSignalAt > NO_SIGNAL_MS) {
      // no tool information: rotate on a 5-10s timer, still respecting the hold
      if (now >= rotateAt && now - variantSince >= MIN_HOLD) {
        variant = variant === 'typing' ? 'eating' : 'typing'
        variantSince = now
        rotateAt = now + 5000 + Math.floor(Math.random() * 5000)
        variantReason = 'rotate'
      }
    } else if (held && want !== variant) {
      variant = want
      variantSince = now
      rotateAt = now + 5000 + Math.floor(Math.random() * 5000)
      variantReason = inTool ? 'tool' : 'thinking'
    }
  }

  const bump = (reason) => {
    lastActiveAt = Date.now()
    lastReason = reason
  }

  const workActive = (now = Date.now()) => {
    if (now < forceIdleUntil) return false
    return busy.size > 0 || (inTool && now - lastToolSignalAt < 10 * 60 * 1000)
  }

  const computeMode = (now = Date.now()) => {
    if (wakeUntil > now) return 'waking'
    // a tool call in flight counts as working even when no session event arrives
    // for a while (a 60s build would otherwise let her fall asleep mid-task);
    // the 10 min guard keeps a lost tool/result from pinning her awake forever
    if (workActive(now)) return 'typing'
    if (lastActiveAt !== 0 && now - lastActiveAt < idleMs) return 'typing'
    return 'sleeping'
  }

  const startWake = (reason) => {
    wakeUntil = Date.now() + wakeMs
    lastWakeReason = reason
    diag('wake started by ' + reason + ' for ' + wakeMs + 'ms')
  }

  ctx.effect(() => ctx.on('session/event', (session, event) => {
    const id = session?.id ?? 'unknown'
    const type = event?.type
    if (type === 'turn/start') {
      busy.add(id)
      bump('turn/start')
      return
    }
    if (type === 'turn/end') {
      busy.delete(id)
      bump('turn/end')
      // the books are only written when a piece of work finishes: the numbers in
      // the notebook move once per turn, never mid-turn
      const cost = pendingCost.get(id) || 0
      pendingCost.delete(id)
      if (cost > 0) {
        rollDay()
        spend.last = cost
        spend.today += cost
        spend.total += cost
        spend.turns += 1
        saveSpend()
        diag('spend: +' + cost.toFixed(4) + '  today ' + spend.today.toFixed(4) + '  total ' + spend.total.toFixed(4))
      }
      return
    }
    if (type === 'user/message') {
      // A human just typed. Use what the scene was last showing rather than the
      // current computed mode: turn/start may already have flipped it to typing
      // a moment before this event is appended.
      diag('user/message: lastShownMode=' + lastShownMode)
      if (lastShownMode === 'sleeping') startWake('user/message')
      bump('user/message')
      return
    }
    if (type === 'tool/call') {
      inTool = true
      lastToolSignalAt = Date.now()
      bump('tool/call')
      return
    }
    if (type === 'tool/result') {
      inTool = false
      lastToolSignalAt = Date.now()
      bump('tool/result')
      return
    }
    // Any other committed event (session header, delivery bookkeeping, job
    // registration, title generation) is NOT work: bumping on those made simply
    // opening a new conversation wake her up and walk to the desk.
    if (type === 'assistant/message') {
      bump('assistant/message')
      // price by the message's own timestamp and model, not by "now"
      const when = Number(event?.time) || Date.now()
      const model = event?.data?.message?.source?.model
      const cost = costOf(event?.data?.usage, model, when)
      if (cost > 0) pendingCost.set(id, (pendingCost.get(id) || 0) + cost)
    }
  }))

  ctx.effect(() => ctx.on('agent/status', (payload) => {
    const id = String(payload?.agent?.id ?? 'unknown')
    if (payload?.status === 'running') {
      busy.add(id)
      bump('agent/status:running')
      return
    }
    // going idle is the END of work, not activity: bumping here meant that
    // merely creating a conversation (agent created -> status idle) woke her up
    busy.delete(id)
  }))

  ctx.effect(() => ctx.on('agent/disposed', (payload) => {
    busy.delete(String(payload?.agent?.id ?? 'unknown'))
  }))

  ctx.effect(() => ctx.on('tools/result', () => bump('tools/result')))
  ctx.effect(() => ctx.on('subagent/start', () => bump('subagent/start')))
  ctx.effect(() => ctx.on('subagent/end', () => bump('subagent/end')))

  const snapshot = () => {
    const now = Date.now()
    rollDay()                       // a new day starts at zero even with no turn
    const idleFor = lastActiveAt === 0 ? null : now - lastActiveAt
    const mode = computeMode(now)
    lastShownMode = mode
    tickVariant(now, mode, workActive(now))
    return {
      mode,
      workVariant: variant,
      workActive: workActive(now),
      variantReason,
      variantSinceMs: now - variantSince,
      inTool,
      busySessions: busy.size,
      wakingLeftMs: wakeUntil > now ? wakeUntil - now : 0,
      idleForMs: idleFor,
      idleThresholdMs: idleMs,
      wakeDurationMs: wakeMs,
      lastWakeReason,
      lastReason,
      hits,
      at: now,
      gm: gmEnabled,
      // money in CNY; the client formats it (2 decimals, rice = total / 2)
      spending: {
        last: Math.round(spend.last * 10000) / 10000,
        today: Math.round(spend.today * 10000) / 10000,
        total: Math.round(spend.total * 10000) / 10000,
        turns: spend.turns,
        day: spend.day,
      },
      // which price window is in force for this minute (peak vs off-peak)
      pricing: pricing.describe(now),
    }
  }

  const json = (value, status = 200) => new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

  const resource = async (request) => {
    hits += 1
    const url = new URL(request.url)
    const path = url.pathname.replace(/^\/whale-room\//, '')
    if (path === '' || path === 'state') return json(snapshot())
    if (path.startsWith('gm/') && !gmEnabled) return json({ error: 'gm disabled' }, 404)
    if (path === 'gm/idle') {
      // GM: pretend work stopped for 8s; eat=1 also parks her in the eating loop
      forceIdleUntil = Date.now() + 8000
      if (url.searchParams.get('eat') === '1') {
        variant = 'eating'
        variantSince = Date.now()
        eatGraceUntil = 0
        variantReason = 'gm:eat'
      }
      return json(snapshot())
    }
    if (path === 'gm/wake') {
      startWake('gm')
      return json(snapshot())
    }
    if (path === 'gm/sleep') {
      wakeUntil = 0
      busy.clear()
      lastActiveAt = 0
      lastReason = 'gm:sleep'
      return json(snapshot())
    }
    const hit = ASSETS[path]
    if (!hit) return json({ error: 'not found', path }, 404)
    const [file, type] = hit
    try {
      const body = await readFile(join(HERE, file))
      return new Response(body, {
        // no-store on purpose: assets get swapped while the bundle is live, and a
      // day-long max-age kept serving the previous picture after a plain refresh
      headers: { 'content-type': type, 'cache-control': 'no-store, must-revalidate' },
      })
    } catch (error) {
      diag('asset read failed: ' + file + ': ' + String(error?.message ?? error))
      return json({ error: String(error?.message ?? error), file }, 500)
    }
  }

  try {
    ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: '/whale-room/state', resource }))
    // prefix paths must NOT end with '/': the matcher tests `pathname.startsWith(path + '/')`
    ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/whale-room', resource }))

    // The standalone desktop-pet window is a separate process with no way to
    // know which port the app bound this run, so it can be told where to look.
    // Opt-in by config: a plain install writes no file anywhere.
    try {
      const endpointFile = typeof config?.endpointFile === 'string' ? config.endpointFile : null
      if (endpointFile !== null && existsSync(dirname(endpointFile))) {
        writeFileSync(endpointFile, ctx.webServer.getOrigin(), 'utf8')
        diag('endpoint published: ' + ctx.webServer.getOrigin())
      }
    } catch (error) {
      diag('endpoint publish failed: ' + (error && error.message))
    }
    diag('routes registered')
  } catch (error) {
    diag('route register FAILED: ' + String(error?.stack ?? error))
    throw error
  }

  diag('apply done (idleMs=' + idleMs + ', wakeMs=' + wakeMs + ')')
}
