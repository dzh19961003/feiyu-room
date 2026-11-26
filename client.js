// Whale room — browser half.
//
// One <img> for the girl, one src. The Host decides the mode and serves the
// files; this module cannot show her in two places because there is only one
// element and its src is one of typing / sleeping / waking.
//
// The Host owns the wake-up sequence (a user message while she is asleep plays
// waking.apng once, then falls through to typing), so the client needs no
// timers for it: the mode simply arrives as 'waking' for the animation's
// duration.
//
// A small GM panel (bottom-left) pins one state and scales the scene 1x-3x.
// Nothing in the panel is persisted — it is a debug tool.

window.__ModuleLoader__.load({
  id: 'feiyu-room',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const BASE_SIZE = 320 // css px of the square scene at 1x

    // ---- window by the clock ------------------------------------------------
    // Both images are 1254x1254 canvases that already contain the window frame,
    // so they go straight over the room in the same coordinates. Daytime needs no
    // overlay: the room art itself is the day version.
    const WINDOW_THEMES = {
      sunset: '/whale-room/window-sunset.png',
      night: '/whale-room/window-night.png',
    }
    // 06:00-16:00 day · 16:01-19:00 sunset · 19:01-05:59 night
    function windowTheme(date) {
      const minutes = date.getHours() * 60 + date.getMinutes()
      if (minutes >= 6 * 60 && minutes <= 16 * 60) return null
      if (minutes > 16 * 60 && minutes <= 19 * 60) return 'sunset'
      return 'night'
    }

    // monitor screens: one for work, a pool that rotates while she is parked
    const MON_WORK = '/whale-room/monitor.apng'
    // idle screens: each entry carries its own loop length so the rotation can
    // guarantee a whole number of plays. Add new screens here.
    const MON_IDLE = [
      { src: '/whale-room/monitor-bili.apng', loopMs: 2375 },
      { src: '/whale-room/monitor-claude.apng', loopMs: 2000 },
      { src: '/whale-room/monitor-liang.apng', loopMs: 2000 },
      { src: '/whale-room/monitor-dragon.apng', loopMs: 1800 },
    ]
    const MON_MIN_LOOPS = 3          // at least 3 full plays before switching

    // ---- things that fly past the window ------------------------------------
    // The pane is a parallelogram, so one step along its axis is (1, -slope).
    // Anything that moves that way keeps its place inside the glass instead of
    // sliding out through the top or bottom edge, which is why every flyer is
    // animated along it. All numbers are room units on the 1254 canvas; the
    // pane fit behind them comes from art/window_measure.py.
    const PANE = {
      path: 'M 146.1 523.5 Q 146.0 506.5 160.7 497.9 L 389.8 363.0 Q 404.4 354.4 404.5 371.4'
        + ' L 404.9 439.4 Q 405.0 456.4 390.3 465.0 L 161.3 597.8 Q 146.6 606.3 146.5 589.3 Z',
      slope: 0.5894,                 // K: the pane's long axis rises this per px
      left: 148, right: 403,         // glass ends, horizontally
      midC: 642.5,                   // y + K*x on the pane's centre line
      halfBand: 49.1,                // half the pane's height, measured the same way
      mullionX: 278,                 // the divider stays in front of everything
      mullionTop: 380,
      mullionBottom: 570,
    }

    // One row per object that crosses the window. Adding something new is:
    // drop the PNG in assets/, list it in index.js, add a row here.
    //   w, h   the slot the art is fitted into (never stretched). Keep
    //          h + slope*w  under ~99 (how tall the pane is along that
    //          measure) or the object clips on the top/bottom frame.
    //   lift   px above the pane's centre line, + is higher (it is clamped so a
    //          tall object cannot poke out of the band)
    //   dur    seconds to cross the window — this is the speed
    //   delay  seconds before its first pass
    //   gap    quiet seconds before it starts again (default: ~55% of dur)
    //   dir    +1 left to right (default), -1 right to left
    //          (art that faces the way it travels is pre-flipped by hand)
    //   opacity  0..1, for things that should read as further away
    const SKY_FLYERS = [
      // { src: '/whale-room/flyer-x.png', w: 60, h: 40, lift: 0, dur: 58, delay: 0 },
    ]

    const SKY_GAP = (dur) => Math.max(18, dur * 0.55)   // quiet time before the next pass

    // Where a flyer starts and how far it travels: derived, never hand-tuned.
    // The box is centred on the pane's mid line at its own centre, because the
    // band is sheared: a box of width w sits (slope*w) lower at its right edge.
    function flight(thing) {
      const dir = thing.dir === -1 ? -1 : 1
      const margin = 24
      const span = (PANE.right - PANE.left) + thing.w + margin * 2
      const loose = PANE.halfBand - (thing.h + PANE.slope * thing.w) / 2
      const lift = loose > 0 ? Math.max(-loose, Math.min(loose, thing.lift || 0)) : 0
      const x = dir === 1 ? PANE.left - thing.w - margin : PANE.right + margin
      const y = PANE.midC - PANE.slope * (x + thing.w / 2) - thing.h / 2 - lift
      return { x: x, y: y, dx: dir * span, dy: -PANE.slope * dir * span }
    }

    // Slide it along the pane axis, let it sit out of sight for a while, then
    // start over. Both ends of the run are outside the glass, so the jump back
    // at the loop point is never visible.
    function startFlight(el, thing) {
      if (!el || el.dataset.moving === '1' || !el.animate) return
      el.dataset.moving = '1'
      const f = flight(thing)
      const cycle = thing.dur + (thing.gap === undefined ? SKY_GAP(thing.dur) : thing.gap)
      const end = 'translate(' + f.dx.toFixed(1) + 'px, ' + f.dy.toFixed(1) + 'px)'
      el.animate([
        { transform: 'translate(0px, 0px)', offset: 0 },
        { transform: end, offset: thing.dur / cycle },
        { transform: end, offset: 1 },
      ], {
        duration: cycle * 1000,
        delay: (thing.delay || 0) * 1000,
        iterations: Infinity,
        easing: 'linear',
      })
    }

    // ---- notebook blanks ----------------------------------------------------
    // Measured off the baked notebook art (art/notebook_build.py): each number is
    // right-aligned on these x values and sits on these baselines, in the same
    // 1635x962 units the background is drawn in.
    const NOTE = {
      x: 720, lastY: 153, todayY: 225, totalY: 297,
      riceX: 610, riceY: 746,
      size: 50, riceSize: 40,
    }
    const money = (v) => (Number.isFinite(v) ? v : 0).toFixed(2)
    const bowls = (v) => ((Number.isFinite(v) ? v : 0) / 2).toFixed(1)
    // a total that keeps growing must not run over the ¥ or the 碗
    const fitSize = (text, base) => (text.length <= 6 ? base : Math.max(Math.round(base * 0.6), Math.round(base * 6 / text.length)))

    // dream bubble over her head while she sleeps
    const BUBBLE_POP_MS = 745        // the pop animation runs once
    const BUBBLE_HOLD_MS = 5000      // then the finished bubble stays this long
    const BUBBLE_GAP_MS = 180000     // auto bubble: one every 3 minutes
    const BUBBLE_FIRST_MS = 180000    // first auto bubble: 3 minutes after falling asleep
    // what can appear inside the bubble; each entry carries its own box because
    // the 9:1 text strip needs a much wider slot than the square rice bowls
    const BUBBLE_ICONS = [
      { src: '/whale-room/bubble-icon-rice.apng', left: 21.7, top: 11, w: 44, h: 44,
        kind: 'loop' },
      // a typed line: plays one pass, then the bubble disappears with it
      { src: '/whale-room/bubble-icon-text.apng', left: 14.7, top: 21, w: 58, h: 24,
        kind: 'once', durMs: 1585 },
      // three lines of Token: the asset carries no loop of its own, so it plays
      // exactly two passes (860ms each) and the bubble closes with it
      { src: '/whale-room/bubble-icon-token-text.apng', left: 18.7, top: 15, w: 50, h: 36,
        kind: 'once', durMs: 1720 },
    ]
    const MON_EXTRA_MS = 1500        // plus up to this much random slack
    const MON_WORK_TAIL_MS = 5000    // keep the working screen this long after work stops
    const POLL_MS = 400

    // every animation the bundle ships; adding one is a single entry here
    const STATES = [
      { id: 'typing', label: '打字（电脑前）', src: '/whale-room/typing.apng' },
      { id: 'sleeping', label: '睡觉（床上）', src: '/whale-room/sleeping.apng' },
      { id: 'waking', label: '起床（床上，单次）', src: '/whale-room/waking.apng' },
      // whole-scene render, not a sprite: it brings its own room framing
      { id: 'eating', label: '吃饭（电脑前）', src: '/whale-room/eating.apng' },
    ]

    // percentage box of the 1254x1254 room art
    // typing is anchored on the hand: its lower hand (122,232 in the 512 canvas)
    // is pinned to the keyboard centre (285,658 in the room).
    // waking was dialled in with the GM panel: trim 1.01, x +0.1%, y -0.4% on top
    // of the fitted box, so the swap from sleeping does not read as a size jump.
    const PLACEMENT = {
      typing: { left: 16.4, top: 40.45, width: 26.56, transform: 'none' },
      sleeping: { left: 60.34, top: 36.88, width: 22.86, transform: 'rotate(10deg)' },
      waking: { left: 58.09, top: 34.69, width: 25.76, transform: 'rotate(10deg)' },
      // dialled in with the GM sliders: base 24.2% at (17.68, 42.65), then
      // scale 1.10 / x +0.1% / y -1.2% baked on top
      eating: { left: 16.57, top: 40.24, width: 26.62, transform: 'none' },
    }

    // scale a percentage box about its own centre (width == height here)
    function scaleBox(box, k) {
      if (!box || k === 1) return box
      const cx = box.left + box.width / 2
      const cy = box.top + box.width / 2
      const w = box.width * k
      return { left: cx - w / 2, top: cy - w / 2, width: w, transform: box.transform }
    }

    // ---- lifting cutscene -------------------------------------------------
    // hand-open.png, hand-pinch.png and feiyu-lift.png are drawn on the SAME
    // 1109x1419 canvas, so stacking them at one position registers the pinch
    // point onto the collar tip for free (verified offline).
    const ROOM = 1254
    const CUT = {
      width: 26,                       // % of the room width, gives ~317px body height
      aspect: 1419 / 1109,             // canvas h/w
      cx: 0.4797,                      // content centre x, fraction of canvas width
      cy: 0.6117,                      // content centre y, fraction of canvas height
      startX: 900, startY: 620,        // room px: where she is grabbed, on the bed
      liftDy: -70,                     // room px: the first tug upward
      carryX: 395, carryY: 420,        // room px: above the desk chair
      fallDy: 130,                     // room px: let go and drop onto the seat
      t: { wait: 1000, handIn: 320, lift: 380, carry: 760, handOut: 180, fall: 480 },
    }
    const CUT_H = CUT.width * CUT.aspect                    // % of room width
    const CUT_LEFT = (CUT.startX - CUT.cx * CUT.width * ROOM / 100) / ROOM * 100
    const CUT_TOP = (CUT.startY - CUT.cy * CUT_H * ROOM / 100) / ROOM * 100

    // desk and bed are two different places: crossing them gets a fade, while a
    // change inside one zone (typing<->eating, sleeping<->waking) is instant
    function zoneOf(id) {
      if (id === 'typing' || id === 'eating') return 'desk'
      if (id === 'sleeping' || id === 'waking') return 'bed'
      return 'none'
    }

    // src -> Promise resolved once that animation is decoded. Detached Image
    // objects are never inserted into the document, so pre-decoding does not
    // put a second whale on screen; it only makes the later src swap instant.
    const decoded = new Map()
    function preload(srcUrl) {
      const hit = decoded.get(srcUrl)
      if (hit) return hit
      const img = new Image()
      img.src = srcUrl
      const done = (typeof img.decode === 'function'
        ? img.decode().catch(() => { /* decode may reject on abort; src still set */ })
        : Promise.resolve()).then(() => img)
      decoded.set(srcUrl, done)
      return done
    }

    const CARD = {      background: 'rgba(18, 26, 38, 0.94)',
      color: '#e8eef8',
      border: '1px solid rgba(150, 180, 220, 0.35)',
      borderRadius: 10,
      boxShadow: '0 8px 28px rgba(0, 0, 0, 0.28)',
      font: '12px/1.5 ui-sans-serif, system-ui, "Segoe UI", sans-serif',
    }

    const BTN = {
      display: 'block', width: '100%', textAlign: 'left', padding: '5px 8px', marginBottom: 4,
      borderRadius: 6, cursor: 'pointer', font: 'inherit', color: '#e8eef8',
      background: 'rgba(255, 255, 255, 0.06)', border: '1px solid rgba(255, 255, 255, 0.12)',
    }

    function GmPanel(props) {
      const { auto, detail, override, setOverride, scale, setScale, reset, close, playWake, playCut } = props
      const stateBtn = (id, label) => h('button', {
        key: id,
        onClick: () => setOverride(id),
        style: Object.assign({}, BTN, override === id ? {
          background: 'rgba(96, 165, 250, 0.30)',
          border: '1px solid rgba(147, 197, 253, 0.9)',
        } : null),
      }, label)

      return h('div', {
        style: Object.assign({ pointerEvents: 'auto', width: 236, padding: '10px 12px', marginBottom: 8, maxHeight: '72vh', overflowY: 'auto' }, CARD),
      },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } },
      h('strong', { style: { fontSize: 12, letterSpacing: 0.3 } }, '鲸鱼娘 GM'),
      h('button', {
        onClick: close, title: '关闭',
        style: { cursor: 'pointer', font: 'inherit', color: '#cfe0f5', background: 'transparent', border: 'none', padding: '0 2px' },
      }, '×')),
      stateBtn('auto', '自动（跟随 Harness 状态）'),
      STATES.map((s) => stateBtn(s.id, s.label)),
      stateBtn('hidden', '只显示房间（隐藏角色）'),
      h('div', { style: { height: 1, background: 'rgba(255,255,255,0.12)', margin: '8px 0' } }),
      h('button', {
        onClick: playWake,
        style: Object.assign({}, BTN, { textAlign: 'center', background: 'rgba(250, 204, 21, 0.18)', border: '1px solid rgba(250, 204, 21, 0.5)' }),
      }, '试播起床序列（Host 真实时序）'),
      h('button', {
        onClick: playCut,
        style: Object.assign({}, BTN, { textAlign: 'center', background: 'rgba(96,165,250,0.18)', border: '1px solid rgba(96,165,250,0.5)' }),
      }, '试播提溜序列（跳过等待）'),
      h('div', { style: { display: 'flex', justifyContent: 'space-between', margin: '8px 0 4px' } },
      h('span', null, '尺寸'),
      h('span', { style: { opacity: 0.85 } }, scale.toFixed(1) + '×')),
      h('input', {
        type: 'range', min: 1, max: 3, step: 0.1, value: scale,
        onChange: (event) => setScale(Number(event.target.value)),
        style: { width: '100%', accentColor: '#60a5fa' },
      }),
      h('div', {
        style: { marginTop: 4, fontSize: 11, opacity: 0.7, lineHeight: 1.5 },
            }, '鼠标移到场景上：右下角 ⠿ 拖动、左上角 ◢ 缩放（1–3×），或按住 Shift 在场景任意处拖动；Alt+R 复位'),
      h('div', { style: { marginTop: 6, fontSize: 11, opacity: 0.75, lineHeight: 1.6 } },
      'host: ' + auto + ' · busy ' + (detail ? detail.busySessions : '?') +
        ' · idle ' + (detail && detail.idleForMs !== null ? Math.round(detail.idleForMs / 100) / 10 + 's' : '—') +
        ' · 阈值 ' + (detail ? Math.round(detail.idleThresholdMs / 1000) : '?') + 's' +
        (detail && detail.wakingLeftMs > 0 ? ' · 起床剩 ' + (Math.round(detail.wakingLeftMs / 100) / 10) + 's' : '')),
      h('button', {
        onClick: reset,
        style: Object.assign({}, BTN, { marginTop: 8, textAlign: 'center', background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.16)' }),
      }, '重置（自动 + 1.0×）'))
    }

    function Scene() {
      const [auto, setAuto] = React.useState('sleeping')
      const [detail, setDetail] = React.useState(null)
      const [override, setOverride] = React.useState('auto')
      const [scale, setScale] = React.useState(1)
      const [wakeTrim, setWakeTrim] = React.useState(1)
      const [wakeDx, setWakeDx] = React.useState(0)
      const [wakeDy, setWakeDy] = React.useState(0)
      const [open, setOpen] = React.useState(false)
      const [displayed, setDisplayed] = React.useState('sleeping')   // what is on screen right now
      const [cue, setCue] = React.useState(null)                     // lifting cutscene, null = off
      const [hover, setHover] = React.useState(false)                // show the drag/resize handles
      const [fading, setFading] = React.useState(false)              // true while crossing desk <-> bed
      const [bubblePhase, setBubblePhase] = React.useState('off')   // off | pop | hold
      const [bookOpen, setBookOpen] = React.useState(false)         // notebook UI
      const [spend, setSpend] = React.useState({ last: 0, today: 0, total: 0 })  // CNY, per turn
      const [bubbleIcon, setBubbleIcon] = React.useState(BUBBLE_ICONS[0])
      // screen overlay, dialled in and baked: 1.07 on both axes, then
      // +1.1% x / -0.4% y
      const MON_SX = 1.07
      const MON_SY = 1.07
      const MON_X = 1.1
      const MON_Y = -0.4
      const sceneRef = React.useRef(null)
      const dragMovedRef = React.useRef(false)   // true once the pointer really moved
      const cutScale = 0.9                                           // baked lifting scale
      const [pos, setPos] = React.useState(null)                     // {left, top} px, null = bottom-right
      const [dragging, setDragging] = React.useState(false)          // cursor feedback for the drag surface
      const [viewport, setViewport] = React.useState({ w: window.innerWidth, h: window.innerHeight })
      // the window art changes at night / dusk, so keep a slowly ticking clock
      const [clock, setClock] = React.useState(() => new Date())
      React.useEffect(() => {
        const id = setInterval(() => setClock(new Date()), 30000)
        return () => clearInterval(id)
      }, [])
      const dragRef = React.useRef(null)

      React.useEffect(() => {
        const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight })
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
      }, [])

      React.useEffect(() => {
        let alive = true
        let timer
        // Pre-decode every animation in the background (detached Image objects
        // are never displayed) so a later swap can be a single instantaneous
        // src change instead of a visible reload.
        const warm = () => {
          STATES.forEach((state) => preload(state.src))
          preload(MON_WORK)
          MON_IDLE.forEach((screen) => preload(screen.src))
        }
        const warmTimer = setTimeout(warm, 1200)
        const tick = async () => {
          try {
            const res = await fetch('/whale-room/state', { cache: 'no-store' })
            const info = await res.json()
            if (!alive) return
            if (info && info.mode) setAuto(info.mode)
            // the host only rewrites these when a turn ends, so the notebook
            // shows one settled figure per piece of work, never a live ticker
            if (info && info.spending) setSpend(info.spending)
            setDetail(info)
          } catch { /* keep the last mode */ }
          if (alive) timer = setTimeout(tick, POLL_MS)
        }
        tick()
        return () => { alive = false; clearTimeout(timer); clearTimeout(warmTimer) }
      }, [])

      const playWake = async () => {
        setOverride('auto')
        try { await fetch('/whale-room/gm/wake', { cache: 'no-store' }) } catch { /* ignore */ }
      }

      // `mode` is only the TARGET. What is drawn follows `displayed`, which
      // advances only when the incoming animation is decoded. Rendering from
      // `mode` was the bug behind the "suddenly bigger, then smaller" flash: the
      // placement box (and the room background) jumped to the next state's
      // geometry while the previous animation was still the one on screen, so
      // the old sprite got drawn ~13% larger for the length of the preload.
      const workVariant = detail && detail.workVariant === 'eating' ? 'eating' : 'typing'
      const mode = override === 'auto' ? auto : override
      // the work state has two looks; the Host owns which one and how often it may change
      const target = (mode === 'typing' && workVariant === 'eating') ? 'eating' : mode
      const size = Math.round(BASE_SIZE * scale)
      const wakeEffective = (() => {
        const box = scaleBox(PLACEMENT.waking, wakeTrim)
        return { left: box.left + wakeDx, top: box.top + wakeDy, width: box.width, transform: box.transform }
      })()
      // Bubble content node. Entries may be an <img> APNG, an alpha <video> (a
      // 153-frame meme only fits as VP9), and may ask to be clipped by the oval.
      const bubbleIconNode = (() => {
        if (bubblePhase !== 'hold' || !bubbleIcon) return null
        const icon = bubbleIcon
        if (icon.clip) {
          return h('div', {
            key: 'bubbleIcon',
            style: {
              position: 'absolute',
              left: icon.left + '%', top: icon.top + '%',
              width: icon.w + '%', height: icon.h + '%',
              borderRadius: 0, overflow: 'hidden',
            },
          }, icon.video
            ? h('video', {
              src: icon.src, autoPlay: true, loop: true, muted: true, playsInline: true,
              ref: (el) => { if (el) { el.muted = true; const p = el.play(); if (p && p.catch) p.catch(() => {}) } },
              style: { width: '100%', height: '108%', objectFit: 'contain', objectPosition: 'center top', display: 'block' },
            })
            : h('img', {
              alt: '', draggable: false, src: icon.src,
              style: { width: '100%', height: '108%', objectFit: 'contain', objectPosition: 'center top', display: 'block' },
            }))
        }
        const box = {
          position: 'absolute',
          left: icon.left + '%', top: icon.top + '%',
          width: icon.w + '%', height: icon.h + '%',
          objectFit: 'contain', display: 'block',
        }
        return icon.video
          ? h('video', {
            key: 'bubbleIcon', src: icon.src, autoPlay: true, loop: true, muted: true, playsInline: true,
            ref: (el) => { if (el) { el.muted = true; const p = el.play(); if (p && p.catch) p.catch(() => {}) } },
            style: box,
          })
          : h('img', { key: 'bubbleIcon', alt: '', draggable: false, src: icon.src, style: box })
      })()

      const place = displayed === 'waking' ? wakeEffective : (PLACEMENT[displayed] || PLACEMENT.sleeping)
      const shown = STATES.find((s) => s.id === displayed) || null

      // --- free placement + resize -------------------------------------------
      const maxLeft = Math.max(8, viewport.w - size - 8)
      const maxTop = Math.max(8, viewport.h - size - 8)
      const left = pos ? Math.min(Math.max(8, pos.left), maxLeft) : Math.max(8, viewport.w - 16 - size)
      const top = pos ? Math.min(Math.max(8, pos.top), maxTop) : Math.max(8, viewport.h - 16 - size)

      const startDrag = (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* ignore */ }
        dragMovedRef.current = false
        setDragging(true)
        dragRef.current = { kind: 'move', x: event.clientX, y: event.clientY, left, top }
      }
      const startResize = (event) => {
        event.preventDefault()
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* ignore */ }
        dragMovedRef.current = false
        dragRef.current = { kind: 'size', x: event.clientX, y: event.clientY, size, left, top }
      }
      const onPointerMove = (event) => {
        const d = dragRef.current
        if (!d) return
        const dx = event.clientX - d.x
        const dy = event.clientY - d.y
        // anything past a few pixels is a drag, not a click: the sleeping girl
        // uses this to tell "pick her up" from "poke her for a dream"
        if (Math.abs(dx) + Math.abs(dy) > 3) dragMovedRef.current = true
        if (d.kind === 'move') {
          setPos({
            left: Math.min(Math.max(8, d.left + dx), Math.max(8, viewport.w - size - 8)),
            top: Math.min(Math.max(8, d.top + dy), Math.max(8, viewport.h - size - 8)),
          })
        } else {
          // the handle sits on the TOP-LEFT corner, so the bottom-right corner stays put:
          // growing pushes left/top up-left by the same amount
          const grown = d.size - (dx + dy) / 2
          const clamped = Math.min(Math.max(BASE_SIZE, grown), BASE_SIZE * 3)
          setScale(Math.round((clamped / BASE_SIZE) * 100) / 100)
          const delta = d.size - clamped
          setPos({ left: d.left + delta, top: d.top + delta })
        }
      }
      const endDrag = () => {
        if (dragRef.current && dragRef.current.kind === 'move') setDragging(false)
        dragRef.current = null
      }

      // the resize handle only shows while the pointer is over the scene, so the
      // room stays uncluttered when the cursor is somewhere else on screen
      React.useEffect(() => {
        const onMove = (event) => {
          const el = sceneRef.current
          if (!el) return
          const r = el.getBoundingClientRect()
          const inside = event.clientX >= r.left && event.clientX <= r.right &&
            event.clientY >= r.top && event.clientY <= r.bottom
          setHover(inside)
        }
        window.addEventListener('pointermove', onMove, { passive: true })
        return () => window.removeEventListener('pointermove', onMove)
      }, [])

      // cutscene box, scaled by the 提溜缩放 slider
      const cw = CUT.width * cutScale
      const ch = cw * CUT.aspect
      const cleft = (CUT.startX - CUT.cx * cw * ROOM / 100) / ROOM * 100
      const ctop = (CUT.startY - CUT.cy * ch * ROOM / 100) / ROOM * 100

      // --- cutscene visuals, derived from the current phase -------------------
      const cut = (() => {
        if (!cue) return null
        const p = cue.phase
        const px = size / ROOM                       // scene px per room px
        const past = p === 'grab' || p === 'lift' || p === 'carry' || p === 'release' || p === 'done'
        const pinched = past
        let dx = 0
        let dy = 0
        let dur = 0
        let ease = 'linear'
        if (p === 'lift') {
          dy = CUT.liftDy * px; dur = CUT.t.lift; ease = 'cubic-bezier(.2,.7,.3,1)'
        } else if (p === 'carry') {
          dx = (CUT.carryX - CUT.startX) * px
          dy = (CUT.carryY - CUT.startY) * px
          dur = CUT.t.carry; ease = 'cubic-bezier(.4,0,.2,1)'
        } else if (p === 'release' || p === 'done') {
          dx = (CUT.carryX - CUT.startX) * px
          dy = (CUT.carryY - CUT.startY) * px
        }
        const falling = p === 'release' || p === 'done'
        return {
          hideState: past,          // from the grab on, the hoisted pose replaces her
          showFeiyu: past,
          handSrc: pinched ? '/whale-room/hand-pinch.png' : '/whale-room/hand-open.png',
          handOpacity: p === 'wait' ? 0 : (falling ? 0 : 1),
          handFade: p === 'handIn' ? CUT.t.handIn : CUT.t.handOut,
          dx, dy, dur, ease,
          fallY: falling ? CUT.fallDy * px : 0,
        }
      })()

      React.useEffect(() => {
        if (target === displayed) return undefined
        // leaving the wake-up loop starts the lifting cutscene instead of a
        // plain swap: wait 1s, drop a hand in, grab her and carry her to the desk
        if (displayed === 'waking' && !cue) {
          setCue({ phase: 'wait' })
          return undefined
        }
        if (cue) return undefined
        const nextState = STATES.find((s) => s.id === target)
        if (!nextState) {                    // 'hidden': nothing to preload
          setDisplayed('hidden')
          return undefined
        }
        // crossing desk <-> bed fades her out first, so she disappears where she
        // was and reappears where she is going instead of teleporting
        const crossZones = zoneOf(displayed) !== zoneOf(target) && zoneOf(target) !== 'none'
        const FADE = 260
        if (crossZones) setFading(true)
        let cancelled = false
        const done = () => {
          if (cancelled) return
          setDisplayed(target)   // the [displayed] effect clears `fading` for us
        }
        if (crossZones) {
          // wait for BOTH the fade out and the preload, so she never reappears
          // before the new animation is decoded
          let timer
          const faded = new Promise((resolve) => { timer = setTimeout(resolve, FADE) })
          Promise.all([preload(nextState.src), faded]).then(done)
          return () => { cancelled = true; clearTimeout(timer) }
        }
        preload(nextState.src).then(done)
        return () => { cancelled = true }
      }, [target, displayed, cue])

      // Escape hatch: dragging the scene under the window controls used to leave
      // the drag handle unreachable. Alt+R always puts it back bottom-right.
      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape') { setBookOpen(false); return }
          if (!event.altKey || (event.key !== 'r' && event.key !== 'R')) return
          event.preventDefault()
          setPos(null)
          setScale(1)
          setOverride('auto')
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [])
      // Dream bubble: only while she sleeps. Clicking her pops one immediately;
      // otherwise one auto-spawns every BUBBLE_GAP_MS. A bubble must finish
      // before the next click is accepted.
      const bubblePhaseRef = React.useRef('off')
      React.useEffect(() => { bubblePhaseRef.current = bubblePhase }, [bubblePhase])
      // The content of the dream bubble follows ONE shuffled order drawn at
      // startup: it walks that sequence item by item and only starts over at the
      // end. Randomising every pop kept some entries on screen constantly while
      // others never showed up at all; a fixed deck gives each of them the same
      // number of turns for the whole session.
      const deckRef = React.useRef({ order: null, at: 0 })
      const nextBubbleIcon = () => {
        const deck = deckRef.current
        if (!deck.order) {
          const order = BUBBLE_ICONS.slice()
          for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            const swap = order[i]
            order[i] = order[j]
            order[j] = swap
          }
          deck.order = order
        }
        const icon = deck.order[deck.at % deck.order.length]
        deck.at += 1
        return icon
      }
      const spawnBubbleRef = React.useRef(null)
      React.useEffect(() => {
        if (displayed !== 'sleeping') {
          setBubblePhase('off')
          bubblePhaseRef.current = 'off'
          spawnBubbleRef.current = null      // clicks go dead outside the bed
          return undefined
        }
        let cancelled = false
        let timer = null
        const later = (fn, ms) => { timer = setTimeout(fn, ms) }
        const spawn = () => {
          if (cancelled || bubblePhaseRef.current !== 'off') return
          bubblePhaseRef.current = 'pop'     // synchronous guard: blocks double clicks
          const icon = nextBubbleIcon()
          setBubbleIcon(icon)
          setBubblePhase('pop')
          later(() => {
            if (cancelled) return
            setBubblePhase('hold')
            // 'once' content (a typed line) plays a single pass and then the
            // bubble goes away with it; looping content stays BUBBLE_HOLD_MS
            const holdMs = icon.kind === 'once' ? Math.max(400, icon.durMs - 100) : BUBBLE_HOLD_MS
            later(() => {
              if (cancelled) return
              setBubblePhase('off')
              bubblePhaseRef.current = 'off'
              later(spawn, BUBBLE_GAP_MS)
            }, holdMs)
          }, BUBBLE_POP_MS)
        }
        spawnBubbleRef.current = spawn
        later(spawn, BUBBLE_FIRST_MS)
        return () => {
          cancelled = true
          clearTimeout(timer)
          spawnBubbleRef.current = null
        }
      }, [displayed])
      // Whatever swap happened, ending up on a stable display state always ends
      // the fade. This lives in its own effect on purpose: the swap effect's
      // cleanup cancels its own callbacks, which is what left her invisible.
      React.useEffect(() => { setFading(false) }, [displayed])

      // while she is parked at the desk, rotate through the idle screens on a
      // random 8-15s timer; the work screen is fixed
      const workActive = !!(detail && detail.workActive)
      const deskZone = zoneOf(displayed) === 'desk'

      // After work stops the screen keeps showing the working screen for a few
      // seconds before it falls back to the idle pool, so the switch does not
      // look like a reaction to the last keystroke.
      const [screenMode, setScreenMode] = React.useState('work')     // work | idle
      const [idleOrder, setIdleOrder] = React.useState([])           // shuffled indices
      const [idlePos, setIdlePos] = React.useState(0)
      const shuffled = () => {
        const list = MON_IDLE.map((_, i) => i)
        for (let i = list.length - 1; i > 0; i -= 1) {
          const j = Math.floor(Math.random() * (i + 1))
          const tmp = list[i]; list[i] = list[j]; list[j] = tmp
        }
        return list
      }
      React.useEffect(() => {
        if (workActive) {
          setScreenMode('work')
          return undefined
        }
        const timer = setTimeout(() => {
          // start this round at a random point in a freshly shuffled order
          const order = shuffled()
          setIdleOrder(order)
          setIdlePos(Math.floor(Math.random() * order.length))
          setScreenMode('idle')
        }, MON_WORK_TAIL_MS)
        return () => clearTimeout(timer)
      }, [workActive])

      React.useEffect(() => {
        if (!deskZone || screenMode !== 'idle' || idleOrder.length < 2) return undefined
        const current = MON_IDLE[idleOrder[idlePos % idleOrder.length]]
        const ms = MON_MIN_LOOPS * current.loopMs + Math.floor(Math.random() * MON_EXTRA_MS)
        const timer = setTimeout(() => {
          const next = idlePos + 1
          if (next % idleOrder.length === 0) {
            // finished a full pass: reshuffle for the next round
            const order = shuffled()
            setIdleOrder(order)
            setIdlePos(Math.floor(Math.random() * order.length))
          } else {
            setIdlePos(next)
          }
        }, ms)
        return () => clearTimeout(timer)
      }, [deskZone, screenMode, idleOrder, idlePos])

      // cutscene timeline: one phase at a time, each schedules the next.
      // NOTE: an effect may only return a cleanup FUNCTION (or undefined).
      // Returning the setTimeout id directly made React call a number on cleanup
      // ("destroy is not a function"), which crashed the slot entry — that was the
      // bug behind the panel vanishing.
      React.useEffect(() => {
        if (!cue) return undefined
        const t = CUT.t
        const schedule = (phase, ms) => {
          const id = setTimeout(() => setCue({ phase }), ms)
          return () => clearTimeout(id)
        }
        switch (cue.phase) {
          case 'wait': return schedule('handIn', t.wait)
          case 'handIn': return schedule('grab', t.handIn)
          case 'grab': return schedule('lift', 60)
          case 'lift': return schedule('carry', t.lift)
          case 'carry': return schedule('release', t.carry)
          case 'release': return schedule('done', t.fall)
          case 'done':
            setCue(null)
            setDisplayed(target)
            return undefined
          default: return undefined
        }
      }, [cue && cue.phase])

      const lastText = money(spend.last)
      const todayText = money(spend.today)
      const totalText = money(spend.total)
      const bowlText = bowls(spend.total)
      const theme = windowTheme(clock)
      // the debug panel is opt-in: the host reports whether the config enabled it
      const gmOn = !!(detail && detail.gm)

      return h('div', { style: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 40 } },
      h('div', {
        key: 'scene',
        ref: sceneRef,
        'data-whale-room': displayed,
        'data-whale-target': mode,
        title: detail ? 'whale room: ' + displayed + ' (host ' + auto + ', busy ' + detail.busySessions + ')' : 'whale room',
        style: {
          position: 'absolute', left: left, top: top, width: size, height: size,
          pointerEvents: 'none', userSelect: 'none',
          filter: 'drop-shadow(0 8px 24px rgba(15, 32, 64, 0.18))',
        },
      },
      // Drag surface: grabbing the room anywhere moves the whole widget. It is
      // the first child, so the interactive bits drawn later (the sleeping girl,
      // the book bubble) still get their own clicks. The notebook is a sibling
      // of the scene and covers the screen, so dragging is impossible while the
      // book is open — which is exactly what was asked for.
      h('div', {
        key: 'dragSurface',
        title: '拖动移动',
        onPointerDown: startDrag,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        style: {
          position: 'absolute', inset: 0, display: 'block',
          cursor: dragging ? 'grabbing' : 'grab',
          pointerEvents: 'auto', touchAction: 'none', userSelect: 'none',
        },
      }),
      // bed room (has the desk chair): always underneath, fades out while she is
      // one room and one chair layer: the room has no chair, so the desk states
      // hide only the chair instead of swapping a whole background
      // the flat blue backdrop lives on its own layer, so the plugin can be a
      // transparent room on the desktop and only turn into a panel on hover.
      // Anything else that belongs on the backdrop (future UI) uses the same rule.
      h('div', {
        key: 'backdrop',
        style: {
          position: 'absolute', inset: 0,
          backgroundColor: '#DBE5FD',
          opacity: hover ? 1 : 0,
          transition: 'opacity 200ms ease',
          pointerEvents: 'none',
        },
      }),
      h('img', {
        key: 'room', alt: '', draggable: false, src: '/whale-room/room-cut.png',
        style: { position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' },
      }),
      // dusk / night pane, switched by the local clock. It sits under the sky
      // layer, so anything that flies past the window still shows at night.
      theme ? h('img', {
        key: 'windowTheme', alt: '', draggable: false, src: WINDOW_THEMES[theme],
        'data-window-theme': theme,
        style: {
          position: 'absolute', inset: 0, width: '100%', height: '100%',
          display: 'block', pointerEvents: 'none',
        },
      }) : null,
      // drifting sky: drawn straight over the room and under everything else,
      // so the monitor and the desk still occlude the sill. The mask is the
      // pane itself minus the mullion, which therefore stays in front.
      h('svg', {
        key: 'sky', viewBox: '0 0 1254 1254', preserveAspectRatio: 'none',
        style: {
          position: 'absolute', inset: 0, width: '100%', height: '100%',
          display: 'block', pointerEvents: 'none',
        },
      },
      h('defs', {},
        h('mask', {
          id: 'whale-sky-mask', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 1254, height: 1254,
        },
        h('path', { d: PANE.path, fill: '#ffffff' }),
        h('rect', {
          x: PANE.mullionX - 1.8, y: PANE.mullionTop, width: 3.6,
          height: PANE.mullionBottom - PANE.mullionTop, fill: '#000000',
        }))),
      h('g', { mask: 'url(#whale-sky-mask)' },
      SKY_FLYERS.map((thing, i) => {
        const f = flight(thing)
        return h('image', {
          key: 'flyer-' + i, href: thing.src, x: f.x, y: f.y,
          width: thing.w, height: thing.h,
          // the slot is w x h and the art is fitted inside it, never stretched,
          // so a PNG that is not exactly that aspect still looks right
          preserveAspectRatio: 'xMidYMid meet',
          opacity: thing.opacity === undefined ? 1 : thing.opacity,
          ref: (el) => startFlight(el, thing),
        })
      }))),
      h('img', {
        key: 'chair', alt: '', draggable: false, src: '/whale-room/chair.png',
        // the desk sprites carry their own chair, so this one hides while she
        // is at the desk and comes back on the bed states
        style: {
          // dialled in with the GM sliders: 0.79 scale, +5.05% x, +7.7% y
          position: 'absolute', left: '16.68%', top: '40.65%', width: '26.33%', height: '26.33%',
          display: 'block', pointerEvents: 'none',
          opacity: (zoneOf(displayed) === 'desk' && !cut) ? 0 : 1,
          transition: 'opacity 260ms ease',
        },
      }),
      // the desk monitor's screen: an 82x95 loop mapped onto the screen quad
      // (5.98% wide, skewed by the isometric tilt). Layer order matters —
      // background, then this, then the girl on top.
      h('img', {
        key: 'monitor', alt: '', draggable: false,
        src: screenMode === 'work' || idleOrder.length === 0
          ? MON_WORK
          : MON_IDLE[idleOrder[idlePos % idleOrder.length]].src,
        style: {
          // the asset sits on the 1254 room canvas; the GM sliders scale it about
          // the screen panel's centre and nudge it in room percentages
          position: 'absolute',
          left: MON_X + '%', top: MON_Y + '%', width: '100%', height: '100%',
          transform: 'scale(' + MON_SX + ',' + MON_SY + ')',
          transformOrigin: '20.57% 47.49%',   // centre of the screen panel
          display: 'block', pointerEvents: 'none',
          opacity: (zoneOf(displayed) === 'desk' && !cut) ? 1 : 0,
          transition: 'opacity 200ms ease',
        },
      }),
      cut && cut.showFeiyu ? h('div', {
        key: 'cut',
        style: {
          position: 'absolute',
          left: cleft + '%', top: ctop + '%',
          width: cw + '%', height: ch + '%',
          transform: 'translate(' + cut.dx.toFixed(2) + 'px,' + cut.dy.toFixed(2) + 'px)',
          transition: cut.dur ? 'transform ' + cut.dur + 'ms ' + cut.ease : 'none',
          pointerEvents: 'none',
        },
      },
      h('img', {
        key: 'feiyu', alt: '', draggable: false, src: '/whale-room/feiyu-lift.png',
        style: {
          position: 'absolute', inset: 0, width: '100%', height: '100%',
          transform: 'translateY(' + cut.fallY.toFixed(2) + 'px)',
          transition: cut.fallY ? 'transform ' + CUT.t.fall + 'ms cubic-bezier(.4,0,1,1)' : 'none',
        },
      }),
      h('img', {
        key: 'hand', alt: '', draggable: false, src: cut.handSrc,
        style: {
          position: 'absolute', inset: 0, width: '100%', height: '100%',
          opacity: cut.handOpacity,
          transition: 'opacity ' + cut.handFade + 'ms ease-out',
        },
      })) : null,
      cut && !cut.showFeiyu ? h('img', {
        key: 'handonly', alt: '', draggable: false, src: cut.handSrc,
        style: {
          position: 'absolute',
          left: cleft + '%', top: ctop + '%',
          width: cw + '%', height: ch + '%',
          opacity: cut.handOpacity,
          transition: 'opacity ' + cut.handFade + 'ms ease-out',
          pointerEvents: 'none',
        },
      }) : null,
      shown && !(cut && cut.hideState) ? h('img', {
        key: 'girl', alt: '', draggable: false, src: shown.src,
        // clickable only while she sleeps: that is the only state where a click
        // pops a bubble. She is also draggable, so a poke and a pick-up have to
        // be told apart by how far the pointer moved.
        onPointerDown: startDrag,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onClick: () => {
          if (dragMovedRef.current) return
          if (displayed === 'sleeping' && spawnBubbleRef.current) spawnBubbleRef.current()
        },
        style: {
          position: 'absolute',
          // width and height are both set, so the layout never waits for the
          // image's intrinsic size (that is what made the sprite jump in size)
          left: place.left + '%', top: place.top + '%',
          width: place.width + '%', height: place.width + '%',
          objectFit: 'contain',
          transform: place.transform, transformOrigin: '50% 50%',
          display: 'block',
          pointerEvents: displayed === 'sleeping' ? 'auto' : 'none',
          cursor: displayed === 'sleeping' ? (dragging ? 'grabbing' : 'grab') : 'default',
          opacity: fading ? 0 : 1,
          transition: 'opacity 260ms ease',
        },
      }) : null,
      // prompt bubble over the book on the desk: click opens the notebook.
      // It floats gently, so the start of the animation is wired through the ref.
      !cut ? h('img', {
        key: 'bookBubble',
        alt: '', draggable: false, src: '/whale-room/ui-book-bubble.png',
        title: '打开鲸鱼娘的手账',
        // it is a drag surface too: a poke opens the book, a pull moves the room
        onPointerDown: startDrag,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onClick: () => { if (!dragMovedRef.current) setBookOpen(true) },
        ref: (el) => {
          if (!el || el.dataset.floating === '1' || !el.animate) return
          el.dataset.floating = '1'
          el.animate(
            [{ transform: 'translateY(0px)' },
             { transform: 'translateY(-7px)' },
             { transform: 'translateY(0px)' }],
            { duration: 2800, iterations: Infinity, easing: 'ease-in-out' },
          )
        },
        style: {
          // nudged up 2.54 (40.44 -> 37.90) so the bubble clears the pen cup and
          // the monitor edge; rendered check: art/_bookbubble_after.png
          // like the backdrop, the prompt bubble only shows while the pointer is
          // over the room: out of the way when the widget is just sitting there
          position: 'absolute', left: '3.94%', top: '37.90%', width: '18%', height: '18%',
          display: 'block',
          cursor: hover ? 'pointer' : 'default',
          pointerEvents: hover ? 'auto' : 'none',
          opacity: hover ? 1 : 0,
          transition: 'opacity 200ms ease',
        },
      }) : null,
      // the book itself is painted into the room, so give it an invisible hit area
      !cut ? h('div', {
        key: 'bookHit',
        title: '打开鲸鱼娘的手账',
        onPointerDown: startDrag,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onClick: () => { if (!dragMovedRef.current) setBookOpen(true) },
        style: {
          position: 'absolute', left: '13.96%', top: '52.23%', width: '5.98%', height: '4.39%',
          cursor: 'pointer', pointerEvents: 'auto', background: 'transparent',
        },
      }) : null,
      // dream bubble above her head: pop the APNG once, then hold the last frame
      bubblePhase !== 'off' ? h('div', {
        key: 'bubble',
        style: {
          position: 'absolute', left: '45.56%', top: '18.16%', width: '24%', height: '24%',
          pointerEvents: 'none',
        },
      },
      h('img', {
        alt: '', draggable: false,
        src: bubblePhase === 'pop' ? '/whale-room/bubble.apng' : '/whale-room/bubble-idle.png',
        style: { width: '100%', height: '100%', display: 'block' },
      }),
      // icon slot: the dream content sits in the middle of the bubble
      bubbleIconNode) : null),
      // The notebook is a SIBLING of the scene, not a child: the scene carries a
      // drop-shadow filter, and a filter makes the element the containing block
      // for position: fixed children — the book would be pinned to the 320px
      // scene box instead of the viewport. The move/resize handles are siblings
      // too, one layer above the book (z 70 vs 60), so the scene can still be
      // dragged and scaled with the notebook open.
      // Background and the Chinese labels are baked into one image
      // (art/notebook_build.py) so the type can never drift; the four numbers
      // are live text sitting in the blanks.
      bookOpen ? h('div', {
        key: 'bookModal',
        onClick: (event) => { if (event.target === event.currentTarget) setBookOpen(false) },
        style: {
          position: 'fixed', inset: 0, zIndex: 60,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(12, 22, 40, 0.28)',
          pointerEvents: 'auto', cursor: 'default',
        },
      },
      h('div', {
        style: {
          position: 'relative',
          width: 'min(92vw, 1040px)',
          aspectRatio: '1635 / 962',
          filter: 'drop-shadow(0 18px 40px rgba(10, 20, 40, 0.35))',
        },
      },
      h('img', {
        alt: '', draggable: false, src: '/whale-room/ui-notebook.png',
        style: { width: '100%', height: '100%', display: 'block' },
      }),
      h('svg', {
        viewBox: '0 0 1635 962', preserveAspectRatio: 'none',
        style: {
          position: 'absolute', inset: 0, width: '100%', height: '100%',
          display: 'block', pointerEvents: 'none',
        },
      },
      h('g', {
        fill: '#643f30', textAnchor: 'end',
        fontFamily: "'Arial Rounded MT Bold', 'Segoe UI', 'Microsoft YaHei', sans-serif",
      },
      h('text', { x: NOTE.x, y: NOTE.lastY, fontSize: fitSize(lastText, NOTE.size) }, lastText),
      h('text', { x: NOTE.x, y: NOTE.todayY, fontSize: fitSize(todayText, NOTE.size) }, todayText),
      h('text', { x: NOTE.x, y: NOTE.totalY, fontSize: fitSize(totalText, NOTE.size) }, totalText),
      h('text', {
        x: NOTE.riceX, y: NOTE.riceY, textAnchor: 'middle',
        fontSize: fitSize(bowlText, NOTE.riceSize),
      }, bowlText))),
      h('img', {
        alt: '关闭', draggable: false, src: '/whale-room/ui-close.png',
        onClick: () => setBookOpen(false),
        style: {
          position: 'absolute', right: '1.6%', top: '3%', width: '6.4%', height: 'auto',
          display: 'block', cursor: 'pointer',
        },
      }))) : null,
      // resize handle: drag the corner, clamped to 1x..3x
      h('div', {
        key: 'resizer',
        title: '拖动缩放（1–3×）',
        onPointerDown: startResize,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        style: {
          position: 'absolute', zIndex: 70, left: left - 2, top: top - 2, width: 22, height: 22,
          cursor: 'nwse-resize', pointerEvents: hover ? 'auto' : 'none', touchAction: 'none', borderRadius: 4,
          opacity: hover ? 1 : 0, transition: 'opacity 120ms ease',
          transform: 'rotate(180deg)',   // the icon was drawn for a bottom-right corner
          background: 'linear-gradient(135deg, transparent 42%, rgba(96,165,250,0.95) 42%, rgba(96,165,250,0.95) 56%, transparent 56%, transparent 68%, rgba(96,165,250,0.95) 68%, rgba(96,165,250,0.95) 82%, transparent 82%)',
        },
      }),


      // debug panel: only when the plugin config sets  gm: true
      gmOn ? h('div', { key: 'gm', style: { position: 'absolute', left: 16, bottom: 16, pointerEvents: 'auto' } },
      open ? h(GmPanel, {
        auto, detail, override, setOverride, scale, setScale, playWake,
        playCut: () => { setOverride('auto'); setCue({ phase: 'handIn' }) },
        reset: () => { setOverride('auto'); setScale(1); setPos(null); setWakeTrim(1); setWakeDx(0); setWakeDy(0) },
        close: () => setOpen(false),
      }) : null,
      h('button', {
        onClick: () => setOpen((value) => !value),
        title: '临时调试面板',
        style: Object.assign({ pointerEvents: 'auto', padding: '6px 12px', cursor: 'pointer', fontSize: 12, letterSpacing: 0.5, fontWeight: 600 }, CARD),
      }, open ? 'GM ×' : 'GM')) : null)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'whale-room',
          order: 90,
          label: 'Whale room',
        }, Scene))
      },
    }
  },
})
