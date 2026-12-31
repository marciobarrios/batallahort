import '@fontsource/jersey-10/400.css'
import './style.css'
import { drawWeapon } from './art.ts'
import { installCursors } from './cursors.ts'
import { Duel } from './duel.ts'
import { Keys } from './keys.ts'
import { call, fingerprint, holdSeat, keepSeat, keptSeat, Live, type Seat } from './net.ts'
import { type Press, Pads, START } from './pads.ts'
import { drawQr } from './qr.ts'
import { Ev, type GameEvent, Input, Phase, Sim, Weapon } from './sim.ts'
import { drawPostcard, SCENES } from './scenery.ts'
import { Sound } from './sound.ts'
import { drawVeggie } from './veggies.ts'
import { VEGGIE_COLOR, View } from './view.ts'

/** In the order of the weapons of sim/. */
const WEAPONS = [
  { name: 'Cogombre', tip: 'vola i explota', bit: Input.Rocket },
  { name: 'Magrana', tip: 'rebota fins que s’acaba la metxa', bit: Input.Grenade },
  { name: 'Carbassa', tip: 'roda fins que troba algú', bit: Input.Pumpkin },
  { name: 'Regadora', tip: 'empeny i no fa mal', bit: Input.Water },
  { name: 'Talp', tip: 'excava cap on apuntes', bit: Input.Mole },
  { name: 'Mongetera', tip: 'llança-la i gronxa’t', bit: Input.Rope },
]
const TICK_MS = 1000 / 60
/** In the order of the kinds in veggies.ts. */
const VEGGIES = [
  { name: 'Naps', all: 'els naps', units: ['Napoleó', 'Canapè', 'Sinapsi', 'Napolitana'] },
  { name: 'Pastanagues', all: 'les pastanagues', units: ['Safanòria', 'Carota', 'Pèl-roja', 'Pastanagueta'] },
  { name: 'Calçots', all: 'els calçots', units: ['Romesco', 'Teula', 'Ceballot', 'Calçotet'] },
]
const INTRO = 'Jugueu per torns. Trieu els equips!'

const find = <T extends Element>(selector: string) => {
  const element = document.querySelector<T>(selector)
  if (!element) throw new Error(`${selector} is missing`)
  return element
}

const hud = find<HTMLElement>('#hud')
const menu = find<HTMLDialogElement>('#menu')
const picker = find<HTMLElement>('#picker')
const mineSet = find<HTMLFieldSetElement>('#mine')
const sceneSet = find<HTMLFieldSetElement>('#scenes')
const menuText = find<HTMLElement>('#menu-text')
const playButton = find<HTMLButtonElement>('#play')
const twoPhonesButton = find<HTMLButtonElement>('#two-phones')
const SEND = 'Envia l’enllaç'
const sendButton = find<HTMLButtonElement>('#send')
const leaveButton = find<HTMLButtonElement>('#leave')
const enterForm = find<HTMLFormElement>('#enter')
const typed = find<HTMLInputElement>('#typed')
const banner = find<HTMLElement>('.banner')
const clock = find<HTMLElement>('.clock')
const gauge = find<HTMLElement>('.gauge i')
const fuseButton = find<HTMLButtonElement>('.fuse')
const fuseSeconds = find<HTMLElement>('.fuse b')
const muteButton = find<HTMLButtonElement>('#mute')
const pauseButton = find<HTMLButtonElement>('#pause')
const padButtons = document.querySelectorAll<HTMLButtonElement>('[data-key]')
const bars = [0, 1].map((team) => find<HTMLElement>(`.team-${team} .bar i`))

installCursors()
const response = await fetch(`${import.meta.env.BASE_URL}sim.wasm`)
if (!response.ok) throw new Error('The rules did not arrive')
const bytes = await response.arrayBuffer()
const version = fingerprint(bytes)
const { instance, module } = await WebAssembly.instantiate(bytes)
const sim = new Sim(instance)
const view = await View.create(find('#stage'))
const keys = new Keys()
const pads = new Pads()

const weaponButtons = WEAPONS.map(({ name, bit }, i) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.dataset.weapon = String(i + 1)
  button.setAttribute('aria-label', name)
  const canvas = document.createElement('canvas')
  canvas.width = 27
  canvas.height = 18
  const ctx = canvas.getContext('2d')
  if (ctx) drawWeapon(ctx, i + 1)
  const label = document.createElement('span')
  label.textContent = name
  const key = document.createElement('kbd')
  key.textContent = String(i + 1)
  button.append(canvas, label, key)
  button.addEventListener('click', () => keys.tap(bit))
  fuseButton.before(button)
  return button
})
const sound = new Sound()

type Step = 'title' | 'paused' | 'over' | 'setup' | 'join' | 'wait' | 'online-pause' | 'online-over'
let state: Step | 'playing' = 'title'
/** What the big button of the menu does. */
let primary = play
let overIn = 0
let bannerUntil = 0

const randomSeed = () => 1 + Math.floor(Math.random() * 2_000_000_000)
/** `?seed=5` plays a chosen map. */
const chosenSeed = Number(new URLSearchParams(location.search).get('seed')) || undefined

function nameOf(index: number) {
  const units = sim.units
  const { team } = units[index]
  return VEGGIES[view.teams[team]].units[units.slice(0, index).filter((u) => u.team === team).length]
}

function say(text: string, team?: number) {
  banner.textContent = text
  banner.style.color = team === undefined ? '' : `var(--team-${team})`
  bannerUntil = performance.now() + 2600
}

function newGame() {
  view.scene = chosenScene()
  sim.newGame(chosenSeed ?? randomSeed())
  view.newGame(sim)
  react(sim.events)
}

function openMenu(next: Step, text: string, button = '', action = play) {
  state = next
  primary = action
  keys.clear()
  for (const part of menu.querySelectorAll<HTMLElement>('[data-on]')) part.hidden = !part.dataset.on?.split(' ').includes(next)
  menuText.textContent = text
  playButton.textContent = button
  playButton.hidden = !button
  playButton.disabled = false
  leaveButton.textContent = next === 'setup' || next === 'join' ? 'Torna' : next === 'wait' ? 'Cancel·la' : 'Surt de la partida'
  if (!menu.open) menu.showModal()
  if (button) playButton.focus()
  menu.scrollTop = 0
}

function pause() {
  if (state !== 'playing') return
  if (duel) openMenu('online-pause', 'La partida continua a l’altre mòbil.', 'Continua', resume)
  else openMenu('paused', 'Partida en pausa.', 'Continua')
}

function play() {
  sound.wake()
  if (state !== 'paused') newGame()
  resume()
}

function resume() {
  sound.wake()
  menu.close()
  hud.hidden = false
  measure()
  state = 'playing'
  keys.clear()
  pads.clear()
}

function toggleSound() {
  sound.muted = !sound.muted
  muteButton.setAttribute('aria-pressed', String(sound.muted))
  say(sound.muted ? 'Sense so' : 'Amb so')
}

/** Tells the view how much of the window is under the buttons for fingers. */
function measure() {
  const touch = document.documentElement.className === 'touch' && !hud.hidden
  const tops = [...document.querySelectorAll('.pad, .weapons')].map((element) => element.getBoundingClientRect().top)
  view.covered = touch ? { top: find('.wind').getBoundingClientRect().bottom, bottom: innerHeight - Math.min(...tops) } : { top: 0, bottom: 0 }
}

/** Shows the help for what the players use. Many devices have more than one, so the last one used counts. */
function showControls(kind: 'keys' | 'touch' | 'gamepad') {
  if (document.documentElement.className === kind) return
  document.documentElement.className = kind
  measure()
}

/** The landscape that the menu asks for. Nothing means a surprise. */
function chosenScene() {
  const value = sceneSet.querySelector<HTMLInputElement>('input:checked')?.value
  return value ? Number(value) : undefined
}

/** Shows the chosen landscape behind the menu. */
function showScene() {
  view.scene = chosenScene()
  view.travel(sim)
  find('#scenes b').textContent = SCENES[view.scene ?? -1]?.name ?? 'Sorpresa'
}

function stepScene(step: number) {
  const inputs = [...sceneSet.querySelectorAll('input')]
  const next = inputs[(inputs.findIndex((input) => input.checked) + step + inputs.length) % inputs.length]
  next.checked = true
  showScene()
  return next
}

/** Gives a team its vegetable. Two teams of the same one would look alike, so the other team swaps. */
function choose(team: number, kind: number) {
  if (view.teams[1 - team] === kind) view.teams[1 - team] = view.teams[team]
  view.teams[team] = kind
  showTeams()
}

function onPad({ player, bits }: Press) {
  showControls('gamepad')
  if (state === 'playing') {
    if (bits & START) pause()
    else view.follow()
    return
  }
  if (bits & (START | Input.Jump)) return playButton.click()
  if (state === 'setup' || state === 'join') {
    const step = bits & Input.Right ? 1 : bits & Input.Left ? -1 : 0
    const free = [...mineSet.querySelectorAll<HTMLInputElement>('input:enabled')]
    const atScene = sceneSet.contains(document.activeElement)
    if (state === 'setup' && bits & (Input.Up | Input.Down)) (atScene ? free.find((input) => input.checked) : sceneSet.querySelector<HTMLInputElement>('input:checked'))?.focus()
    else if (step && atScene) stepScene(step).focus()
    else if (step) free[(free.findIndex((input) => input.checked) + step + free.length) % free.length].checked = true
    return
  }
  if (state !== 'title' && state !== 'over') return
  // With one controller, up and down go through the choices and the button. With two, each has its team, and up and down change the landscape.
  const stops = [0, 1].map((team) => find<HTMLElement>(`input[name="team-${team}"]:checked`)).concat(find<HTMLElement>('#scenes input:checked'), playButton)
  const at = Math.max(0, stops.indexOf(document.activeElement as HTMLElement))
  if (player === undefined && bits & Input.Up) stops[Math.max(0, at - 1)].focus()
  if (player === undefined && bits & Input.Down) stops[Math.min(3, at + 1)].focus()
  if (player !== undefined && bits & (Input.Up | Input.Down)) stepScene(bits & Input.Up ? -1 : 1)
  const team = player ?? at
  if (team === 2 && bits & (Input.Left | Input.Right)) stepScene(bits & Input.Left ? -1 : 1).focus()
  const step = bits & Input.Right ? 1 : bits & Input.Left ? VEGGIES.length - 1 : 0
  if (!step || team > 1) return
  choose(team, (view.teams[team] + step) % VEGGIES.length)
  if (player === undefined) find<HTMLElement>(`input[name="team-${team}"]:checked`).focus()
}

function fireSound(weapon: number) {
  if (weapon === Weapon.Rope) sound.throwVine()
  else if (weapon === Weapon.Water) sound.water()
  else if (weapon === Weapon.Pumpkin || weapon === Weapon.Mole) sound.roll()
  else sound.fire()
}

function react(events: GameEvent[]) {
  for (const { kind, x, y, value } of events) {
    if (kind === Ev.Explode) sound.explode(value)
    else if (kind === Ev.Fire) fireSound(value)
    else if (kind === Ev.Hook) sound.hook()
    else if (kind === Ev.Dig) { if (sim.head.tick % 6 === 0) sound.dig() }
    else if (kind === Ev.Hurt) sound.hurt()
    else if (kind === Ev.Die) {
      sound.pop()
      say(`${nameOf(value)} se n’ha anat al compost`)
    } else if (kind === Ev.Splash) {
      sound.splash()
      if (value >= 0) say(`${nameOf(value)} no sabia nedar`)
    } else if (kind === Ev.Jump) sound.jump()
    else if (kind === Ev.Land) sound.land()
    else if (kind === Ev.Bounce) sound.bounce()
    else if (kind === Ev.Countdown) sound.tick()
    else if (kind === Ev.Turn) {
      sound.turn()
      say(value === 25 ? 'L’aigua puja!' : `${duel?.seat === x ? 'El teu torn' : 'Torn'}: ${nameOf(y)}`, x)
    } else if (kind === Ev.Over) {
      sound.win()
      overIn = 120
    }
  }
}

function tick() {
  const before = sim.head
  if (duel) {
    // Taken in any case, so that nothing pressed in the turn of the other comes out later.
    const input = keys.take() | pads.take(duel.seat)
    if (!duel.tick(state === 'playing' ? input : 0)) return view.tick(sim, [])
  } else {
    sim.tick(keys.take() | pads.take(sim.head.team))
  }
  const events = sim.events
  react(events)
  view.tick(sim, events)
  const { weapon, turns } = sim.head
  if (weapon !== before.weapon && turns === before.turns) say(`${WEAPONS[weapon - 1].name}: ${WEAPONS[weapon - 1].tip}`)
  if (overIn > 0 && --overIn === 0) {
    const { winner } = sim.head
    const text = winner === 2 ? 'Empat: no queda ningú a l’hort.' : `Guanyen ${VEGGIES[view.teams[winner]].all}!`
    if (duel) openMenu('online-over', text, 'Una altra partida', playAgain)
    else openMenu('over', text, 'Una altra partida')
  }
}

function drawHud() {
  const { head, units } = sim
  const seconds = head.phase === Phase.Aim ? String(Math.ceil(head.timer / 60)) : '–'
  if (clock.textContent !== seconds) clock.textContent = seconds
  clock.classList.toggle('late', head.phase === Phase.Aim && head.timer <= 300)
  bars.forEach((bar, team) => {
    const health = units.reduce((sum, u) => sum + (u.team === team ? u.hp : 0), 0)
    bar.style.width = `${health / 4}%`
  })
  gauge.style.width = `${Math.abs(head.wind) * 5}%`
  gauge.classList.toggle('left', head.wind < 0)
  weaponButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i + 1 === head.weapon)))
  fuseButton.hidden = head.weapon !== Weapon.Grenade
  fuseSeconds.textContent = String(head.fuse)
  hud.classList.toggle('idle', Boolean(duel && !duel.mine))
  banner.classList.toggle('shown', performance.now() < bannerUntil)
}

// Two phones

let duel: Duel | undefined
let live: Live | undefined
let seat: Seat | undefined
let awake: WakeLockSentinel | undefined
/** Without news for this long a phone lets go of the connection, so that a forgotten page costs nothing. */
const FORGOTTEN_MS = 10 * 60_000

const chosenVeg = () => Number(find<HTMLInputElement>('#mine input:checked').value)

/** The seed of a new game, and whose turn is first there. */
function deal() {
  const seed = chosenSeed ?? randomSeed()
  const other = new Sim(new WebAssembly.Instance(module))
  other.newGame(seed)
  return { seed, first: other.head.team }
}

function address(code?: string) {
  const url = new URL(location.href)
  url.hash = ''
  if (code) url.searchParams.set('sala', code)
  else url.searchParams.delete('sala')
  return url.href
}

/** Goes back to the first menu and lets go of the game with the other phone. */
function goHome(text = INTRO) {
  live?.stop()
  duel = live = seat = undefined
  keepSeat(undefined)
  void awake?.release()
  awake = undefined
  history.replaceState(null, '', address())
  hud.hidden = true
  overIn = 0
  measure()
  sim.newGame(chosenSeed ?? randomSeed())
  view.scene = chosenScene()
  view.newGame(sim)
  openMenu('title', text, 'Juga')
}

/** Lets the player choose a vegetable. The one of the other phone is taken. */
function openPicker(step: 'setup' | 'join', text: string, button: string, action: () => void, taken?: number) {
  openMenu(step, text, button, action)
  const inputs = [...mineSet.querySelectorAll('input')]
  for (const input of inputs) input.disabled = Number(input.value) === taken
  const free = inputs.find((input) => input.checked && !input.disabled) ?? inputs.findLast((input) => !input.disabled)
  if (free) free.checked = true
}

function openSetup(text = 'Cada equip en un mòbil. Tria el teu!') {
  history.replaceState(null, '', address())
  openPicker('setup', text, 'Crea una partida', create)
}

/** Asks the server while the button waits. Says what went wrong, and then returns nothing. */
async function ask(action: string, body: object) {
  const step = state
  playButton.disabled = true
  const reply = await call(action, body).catch(() => undefined)
  if (state !== step) return
  playButton.disabled = false
  if (!reply || reply.status >= 500) menuText.textContent = 'No hi ha connexió. Torna-ho a provar.'
  else if (reply.status === 429) menuText.textContent = 'Ara hi ha massa partides. Torna-ho a provar d’aquí a una estona.'
  else return reply
}

async function create() {
  sound.wake()
  const reply = await ask('create', { ...deal(), scene: chosenScene(), veg: chosenVeg(), version })
  if (reply?.status !== 200) return
  view.teams[0] = chosenVeg()
  connect(reply.body as Seat)
}

async function openJoin(code: string) {
  const reply = await ask('look', { code })
  if (!reply) return
  const { open, veg } = reply.body
  if (reply.status !== 200) return openSetup(`No hi ha cap partida amb el codi ${code}.`)
  if (!open) return openSetup('En aquesta partida ja hi ha dos jugadors.')
  if (reply.body.version !== version) return openSetup('Els dos mòbils tenen versions diferents. Torneu a carregar la pàgina i creeu una partida nova.')
  openPicker('join', `Partida ${code}. Tria el teu equip!`, 'Entra a la partida', async () => {
    sound.wake()
    const joined = await ask('join', { code, veg: chosenVeg(), version })
    if (!joined) return
    if (joined.status !== 200) return openSetup('Algú altre ha entrat abans a la partida.')
    view.teams[0] = Number(veg)
    connect(joined.body as Seat)
  }, Number(veg))
}

/** Joins the events of a room. All that happens then comes from there. */
function connect(mine: Seat) {
  seat = mine
  keepSeat(mine)
  void holdSeat(mine)
  history.replaceState(null, '', address(mine.code))
  live = new Live(mine, (rows) => duel?.receive(rows), () => goHome('La partida ja no hi és.'))
  duel = new Duel(sim, mine.seat, {
    call: (action, body) => call(action, { code: mine.code, token: mine.token, ...body }),
    follow: (n) => live?.follow(n),
    started(scene) {
      overIn = 0
      view.scene = scene
      view.newGame(sim)
      if (duel?.begun) begin()
    },
    joined(veg) {
      view.teams[1] = veg
      begin()
    },
    left: (who) => { if (who !== mine.seat) goHome('L’altre jugador ha sortit de la partida.') },
    gone: () => goHome('La partida ja no hi és.'),
    claimed: () => say('L’altre mòbil no respon i perd el torn'),
  })
  if (mine.seat === 0) {
    drawQr(find('#invite canvas'), address(mine.code))
    find('#code').textContent = mine.code
  }
  openMenu('wait', mine.seat ? 'Entrant a la partida…' : 'Escanegeu el codi amb l’altre mòbil o envieu-hi l’enllaç')
  find<HTMLElement>('#invite').hidden = sendButton.hidden = mine.seat === 1
  sendButton.textContent = SEND
  live.follow(0)
}

/** Gives the link to a player who is somewhere else: through the share sheet of a phone, or as a copy. */
async function sendLink() {
  if (!seat) return
  const url = address(seat.code)
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      return await navigator.share({ title: document.title, text: 'Juguem a Batalla a l’hort?', url })
    } catch (error) {
      if ((error as Error).name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    sendButton.textContent = 'Enllaç copiat'
  } catch {
    menuText.textContent = url
  }
}

/** Comes in through a link: back into the game of this phone, or into a new one. */
async function arrive(code: string) {
  const mine = keptSeat(code)
  // After a reload the page before may need a moment to let go of the seat.
  if (mine && ((await holdSeat(mine)) || (await new Promise((done) => setTimeout(done, 400)), await holdSeat(mine)))) connect(mine)
  else await openJoin(code)
}

function begin() {
  showTeams()
  if (state !== 'online-pause') resume()
  react(sim.events)
  void stayAwake()
}

/** Keeps the screen on, because half of the time nobody touches it. */
async function stayAwake() {
  if (!duel?.begun || document.hidden || (awake && !awake.released)) return
  awake = await navigator.wakeLock?.request('screen').catch(() => undefined)
}

async function playAgain() {
  if (!seat) return
  sound.wake()
  // When both press it, one is too late and gets the game of the other.
  const reply = await ask('again', { code: seat.code, token: seat.token, ...deal(), scene: view.scene })
  if (reply?.status === 404) goHome('La partida ja no hi és.')
  else if (reply) menuText.textContent = 'Comença una altra partida…'
}

function leave() {
  if (seat) void call('leave', { code: seat.code, token: seat.token }).catch(() => {})
  goHome()
}

/** Once per frame: messages, news that the player should have, and ticks that nobody saw. */
function attend(game: Duel, passed: number) {
  game.pump(passed)
  if (game.silence > FORGOTTEN_MS) return goHome('La partida s’ha tancat perquè no hi jugava ningú.')
  if (game.offline) say('Sense connexió. Esperant…')
  else if (game.waiting) say('Esperant l’altre mòbil…')
  if (!game.behind) return
  const until = performance.now() + 12
  while (game.backlog > 30 && performance.now() < until) game.tick(0)
  if (game.backlog > 30) return
  view.catchUp(sim)
  if (sim.head.phase === Phase.Over) overIn = 1
}

document.addEventListener('visibilitychange', () => {
  if (!duel || !live) return
  clearTimeout(sleep)
  // A phone in a pocket needs no connection. When it comes back it asks for what it missed.
  if (document.hidden) sleep = setTimeout(() => live?.stop(), 30_000)
  else {
    live.follow(duel.n)
    void stayAwake()
  }
})
let sleep: ReturnType<typeof setTimeout> | undefined

let last = performance.now()
let owed = 0
function frame(now: number) {
  // After a hidden tab or a hiccup the game goes on where it was instead of racing to catch up.
  const passed = Math.min(now - last, 100)
  owed += passed
  last = now
  for (const press of pads.poll()) onPad(press)
  for (; owed >= TICK_MS; owed -= TICK_MS) {
    if (duel?.behind) continue
    if (state === 'playing' || duel?.begun) for (let i = duel?.pace ?? 1; i > 0; i--) tick()
  }
  if (duel) attend(duel, passed)
  if (!hud.hidden) drawHud()
  view.render(sim)
  requestAnimationFrame(frame)
}

addEventListener('keydown', (event) => {
  if (state !== 'playing' || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.code === 'KeyP' || event.code === 'Escape') {
    event.preventDefault()
    pause()
  } else if (event.code === 'KeyM' && !event.repeat) {
    toggleSound()
  } else if (keys.press(event.code)) {
    showControls('keys')
    event.preventDefault()
    view.follow()
  }
})
addEventListener('keyup', (event) => keys.release(event.code))
addEventListener('gamepaddisconnected', (event) => { if (pads.has(event.gamepad.index)) pause() })
// With two phones the game goes on without this one.
const sleepNow = () => (duel ? keys.clear() : pause())
addEventListener('blur', sleepNow)
document.addEventListener('visibilitychange', () => document.hidden && sleepNow())
addEventListener('resize', () => {
  view.resize()
  measure()
})

showControls(matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys')
addEventListener('pointerdown', (event) => { if (event.pointerType === 'touch') showControls('touch') }, true)
// A controller may start the game, but only a key, a click or a touch may turn the sound on.
for (const type of ['pointerup', 'keydown']) addEventListener(type, () => sound.wake())

let grip: { id: number; x: number; y: number } | undefined
view.canvas.addEventListener('pointerdown', (event) => {
  if (grip || event.button !== 0) return
  view.canvas.setPointerCapture(event.pointerId)
  grip = { id: event.pointerId, x: event.clientX, y: event.clientY }
})
view.canvas.addEventListener('pointermove', (event) => {
  if (grip?.id !== event.pointerId) return
  if (state === 'playing') view.drag(event.clientX - grip.x, event.clientY - grip.y)
  grip.x = event.clientX
  grip.y = event.clientY
})
view.canvas.addEventListener('lostpointercapture', (event) => { if (grip?.id === event.pointerId) grip = undefined })

// Each button on the screen acts as the key it stands for, for as long as the finger is down.
for (const button of padButtons) {
  const key = button.dataset.key ?? ''
  button.addEventListener('pointerdown', (event) => {
    if (state !== 'playing' || event.button !== 0) return
    button.setPointerCapture(event.pointerId)
    button.classList.add('down')
    keys.press(key)
    view.follow()
  })
  button.addEventListener('lostpointercapture', () => {
    button.classList.remove('down')
    keys.release(key)
  })
}
muteButton.addEventListener('click', toggleSound)
pauseButton.addEventListener('click', pause)
// A long press must not open the menu of the browser.
addEventListener('contextmenu', (event) => event.preventDefault())

fuseButton.addEventListener('click', () => keys.tap(Input.Fuse))
// The buttons are for the mouse. Without this they would take the space bar away from the game.
hud.addEventListener('pointerdown', (event) => event.preventDefault())

playButton.addEventListener('click', () => primary())
twoPhonesButton.addEventListener('click', () => openSetup())
sendButton.addEventListener('click', () => void sendLink())
leaveButton.addEventListener('click', () => (seat ? leave() : goHome()))
enterForm.addEventListener('submit', (event) => {
  event.preventDefault()
  void openJoin(typed.value.trim().toUpperCase())
})
menu.addEventListener('cancel', (event) => {
  event.preventDefault()
  if (state === 'paused' || state === 'online-pause') primary()
  else if (state === 'setup' || state === 'join') goHome()
})

function drawInto(canvas: HTMLCanvasElement, kind: number) {
  const ctx = canvas.getContext('2d')
  ctx?.clearRect(0, 0, canvas.width, canvas.height)
  if (ctx) drawVeggie(kind, 'stand').drawTo(ctx)
}

/** Shows the chosen vegetables in the menu, the score bars and the world. */
function showTeams() {
  view.teams.forEach((kind, team) => {
    document.documentElement.style.setProperty(`--team-${team}`, `#${VEGGIE_COLOR[kind].toString(16)}`)
    find<HTMLElement>(`.team-${team} b`).textContent = VEGGIES[kind].name
    drawInto(find(`.team-${team} canvas`), kind)
    find<HTMLInputElement>(`input[name="team-${team}"][value="${kind}"]`).checked = true
  })
}

const teamSets = [...picker.querySelectorAll('fieldset'), mineSet]
teamSets.forEach((fieldset, team) => {
  VEGGIES.forEach(({ name }, kind) => {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = fieldset === mineSet ? 'mine' : `team-${team}`
    input.checked = kind === 2
    input.value = String(kind)
    const canvas = document.createElement('canvas')
    canvas.width = 29
    canvas.height = 42
    drawInto(canvas, kind)
    label.append(input, canvas, name)
    fieldset.append(label)
    if (fieldset !== mineSet) input.addEventListener('change', () => choose(team, kind))
  })
})
showTeams()

for (const [i, scene] of [undefined, ...SCENES].entries()) {
  const label = document.createElement('label')
  const input = document.createElement('input')
  input.type = 'radio'
  input.name = 'scene'
  input.checked = !scene
  input.value = scene ? String(i - 1) : ''
  input.setAttribute('aria-label', scene?.name ?? 'Sorpresa')
  input.addEventListener('change', showScene)
  let picture: HTMLElement
  if (scene) {
    const canvas = document.createElement('canvas')
    canvas.width = 72
    canvas.height = 44
    drawPostcard(canvas, scene)
    picture = canvas
  } else {
    picture = document.createElement('span')
    picture.textContent = '?'
  }
  label.append(input, picture)
  sceneSet.append(label)
}

sim.newGame(chosenSeed ?? randomSeed())
view.newGame(sim)
showScene()
openMenu('title', INTRO, 'Juga')
const room = new URLSearchParams(location.search).get('sala')?.toUpperCase()
if (room) await arrive(room)
sessionStorage.removeItem('tries')
requestAnimationFrame(frame)
