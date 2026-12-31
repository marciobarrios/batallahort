import '@fontsource/jersey-10/400.css'
import './style.css'
import { drawWeapon } from './art.ts'
import { installCursors } from './cursors.ts'
import { Keys } from './keys.ts'
import { type Press, Pads, START } from './pads.ts'
import { Ev, type GameEvent, Input, Phase, Sim, Weapon } from './sim.ts'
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
const menuText = find<HTMLElement>('#menu-text')
const playButton = find<HTMLButtonElement>('#play')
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
const { instance } = await WebAssembly.instantiateStreaming(fetch(`${import.meta.env.BASE_URL}sim.wasm`))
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

let state: 'title' | 'playing' | 'paused' | 'over' = 'title'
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
  sim.newGame(chosenSeed ?? randomSeed())
  view.newGame(sim)
  react(sim.events)
}

function openMenu(next: 'title' | 'paused' | 'over', text: string, button: string) {
  state = next
  keys.clear()
  picker.hidden = next === 'paused'
  menuText.textContent = text
  playButton.textContent = button
  menu.showModal()
  playButton.focus()
  menu.scrollTop = 0
}

function pause() {
  if (state === 'playing') openMenu('paused', 'Partida en pausa.', 'Continua')
}

function play() {
  sound.wake()
  menu.close()
  hud.hidden = false
  measure()
  if (state !== 'paused') newGame()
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
  if (bits & (START | Input.Jump)) return play()
  if (state === 'paused') return
  // With one controller, up and down go through the teams and the button. With two, each has its team.
  const stops = [0, 1].map((team) => find<HTMLElement>(`input[name="team-${team}"]:checked`)).concat(playButton)
  const at = Math.max(0, stops.indexOf(document.activeElement as HTMLElement))
  if (player === undefined && bits & Input.Up) stops[Math.max(0, at - 1)].focus()
  if (player === undefined && bits & Input.Down) stops[Math.min(2, at + 1)].focus()
  const team = player ?? at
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
      say(value === 25 ? 'L’aigua puja!' : `Torn: ${nameOf(y)}`, x)
    } else if (kind === Ev.Over) {
      sound.win()
      overIn = 120
    }
  }
}

function tick() {
  const before = sim.head
  sim.tick(keys.take() | pads.take(sim.head.team))
  const events = sim.events
  react(events)
  view.tick(sim, events)
  const { weapon, turns } = sim.head
  if (weapon !== before.weapon && turns === before.turns) say(`${WEAPONS[weapon - 1].name}: ${WEAPONS[weapon - 1].tip}`)
  if (overIn > 0 && --overIn === 0) {
    const { winner } = sim.head
    openMenu('over', winner === 2 ? 'Empat: no queda ningú a l’hort.' : `Guanyen ${VEGGIES[view.teams[winner]].all}!`, 'Una altra partida')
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
  banner.classList.toggle('shown', performance.now() < bannerUntil)
}

let last = performance.now()
let owed = 0
function frame(now: number) {
  // After a hidden tab or a hiccup the game goes on where it was instead of racing to catch up.
  owed += Math.min(now - last, 100)
  last = now
  for (const press of pads.poll()) onPad(press)
  for (; owed >= TICK_MS; owed -= TICK_MS) if (state === 'playing') tick()
  if (state !== 'title') drawHud()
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
addEventListener('blur', pause)
document.addEventListener('visibilitychange', () => document.hidden && pause())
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

playButton.addEventListener('click', play)
menu.addEventListener('cancel', (event) => {
  event.preventDefault()
  if (state === 'paused') play()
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

picker.querySelectorAll('fieldset').forEach((fieldset, team) => {
  VEGGIES.forEach(({ name }, kind) => {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = `team-${team}`
    input.value = String(kind)
    const canvas = document.createElement('canvas')
    canvas.width = 29
    canvas.height = 42
    drawInto(canvas, kind)
    label.append(input, canvas, name)
    fieldset.append(label)
    input.addEventListener('change', () => choose(team, kind))
  })
})
showTeams()

sim.newGame(chosenSeed ?? randomSeed())
view.newGame(sim)
openMenu('title', INTRO, 'Juga')
sessionStorage.removeItem('tries')
requestAnimationFrame(frame)
