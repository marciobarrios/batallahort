// Draws the world with PixiJS, at one canvas pixel for each pixel of the art. CSS makes it larger.
import { Application, Container, Sprite, Texture, TilingSprite } from 'pixi.js'
import { blastFrames, numberTexture, solidTexture, waterTexture, weaponTextures } from './art.ts'
import { hash } from './pix.ts'
import { cloudTexture, gardenTexture, gardenThings, hillsTexture, mountainTexture, skyTexture } from './scenery.ts'
import { Ev, type GameEvent, MAP_H, MAP_W, Phase, type Sim, UNIT_COUNT, type Unit, Weapon } from './sim.ts'
import { Terrain } from './terrain.ts'
import { crumbs, handTexture, type Pose, tallness, VEGGIE_COUNT, veggieTextures } from './veggies.ts'

/** Color of each kind of vegetable, for its numbers and the texts about it. */
export const VEGGIE_COLOR = [0xeab8f0, 0xffb45e, 0xd3f08f]
const kinds = Array.from({ length: VEGGIE_COUNT }, (_, kind) => kind)
const px = (v: number) => v >> 8
const TICKS_PER_BLAST_FRAME = 3
const MAX_PARTICLES = 500

type Particle = { sprite: Sprite; vx: number; vy: number; gravity: number; life: number }
type Blast = { sprite: Sprite; frames: Texture[]; age: number }
type Floater = { sprite: Sprite; age: number }

/** Anchors a sprite on a whole pixel. Half a pixel would blur the columns of odd-sized art into each other. */
function anchor(sprite: Sprite, x: number, y: number) {
  const { width, height } = sprite.texture
  sprite.anchor.set(Math.floor(width * x) / width, Math.floor(height * y) / height)
}

function centered(texture: Texture, x = 0.5, y = 0.5) {
  const sprite = new Sprite(texture)
  anchor(sprite, x, y)
  return sprite
}

export class View {
  scale = 1
  /** The kind of vegetable of each team. */
  teams = [2, 1]
  readonly #app: Application
  readonly #art = weaponTextures()
  readonly #veggies = kinds.map(veggieTextures)
  readonly #hands = kinds.map(handTexture)
  readonly #thingArt = gardenThings()
  readonly #terrain = new Terrain()
  readonly #sky = new Sprite()
  readonly #clouds = [1, 2, 3, 4].map((seed) => new Sprite(cloudTexture(seed)))
  readonly #far = new Sprite(mountainTexture(1100, 260))
  readonly #hills = new Sprite(hillsTexture(1200, 260))
  readonly #near = new Sprite(gardenTexture(1300, 260))
  readonly #things = new Container<Sprite>()
  readonly #world = new Container()
  readonly #effects = new Container()
  readonly #units: { root: Container; body: Sprite; health: Sprite }[] = []
  readonly #held = new Container()
  readonly #launcher: Sprite
  readonly #fruit: Sprite
  readonly #hand = centered(Texture.EMPTY)
  readonly #crosshair: Sprite
  readonly #charge: Sprite[] = []
  readonly #marker: Sprite
  readonly #shot = centered(Texture.EMPTY)
  readonly #waves: { sea: Container; wave: TilingSprite }[] = []
  readonly #blastArt = new Map<number, Texture[]>()
  readonly #calm = matchMedia('(prefers-reduced-motion: reduce)')
  #particles: Particle[] = []
  #blasts: Blast[] = []
  #floaters: Floater[] = []
  #camera = { x: MAP_W / 2, y: 200 }
  #look: { x: number; y: number } | undefined
  #focus: { x: number; y: number; until: number } | undefined
  #shake = 0
  #time = 0

  static async create(parent: HTMLElement) {
    const app = new Application()
    await app.init({ width: 480, height: 270, antialias: false, resolution: 1, roundPixels: true, autoStart: false, preference: 'webgl' })
    parent.append(app.canvas)
    return new View(app)
  }

  private constructor(app: Application) {
    this.#app = app
    const ground = new Sprite(this.#terrain.texture)
    const water = (colors: Parameters<typeof waterTexture>[0], alpha: number) => {
      const wave = new TilingSprite({ texture: waterTexture(colors), width: MAP_W + 2400, height: 64 })
      const deep = new Sprite(solidTexture(colors[3]))
      deep.position.set(0, 64)
      deep.setSize(MAP_W + 2400, 600)
      const sea = new Container()
      sea.addChild(wave, deep)
      sea.alpha = alpha
      sea.x = -1200
      this.#waves.push({ sea, wave })
      return sea
    }
    const back = water([0xd8f3e4, 0x7fc4c9, 0x4a94ad, 0x3a7a99], 1)
    const front = water([0xffffff, 0x8fd3d3, 0x3a83a5, 0x2a5f86], 0.82)

    this.#launcher = centered(this.#art.launcher, 0.36)
    this.#fruit = centered(this.#art.pomegranate)
    this.#held.addChild(this.#launcher, this.#fruit, this.#hand)
    this.#crosshair = centered(this.#art.crosshair)
    this.#marker = centered(this.#art.marker, 0.5, 1)
    for (let i = 0; i < 12; i++) {
      const dot = centered(Texture.WHITE)
      dot.setSize(3 + (i >> 1), 3 + (i >> 1))
      dot.tint = [0xffe37a, 0xf79a3c, 0xdd4f30][i >> 2]
      this.#charge.push(dot)
    }

    this.#world.addChild(back, this.#things, ground)
    for (let i = 0; i < UNIT_COUNT; i++) {
      const root = new Container()
      const body = centered(Texture.EMPTY, 0.5, 1)
      const health = centered(Texture.EMPTY, 0.5, 1)
      root.addChild(body, health)
      this.#units.push({ root, body, health })
      this.#world.addChild(root)
    }
    this.#world.addChild(this.#held, ...this.#charge, this.#shot, this.#effects, front, this.#crosshair, this.#marker)
    app.stage.addChild(this.#sky, ...this.#clouds, this.#far, this.#hills, this.#near, this.#world)
    this.resize()
  }

  get canvas() { return this.#app.canvas }

  /** Fills the window with whole-number scaling, so that every pixel is a square. */
  resize() {
    this.scale = Math.max(1, Math.round(innerHeight / 260))
    const width = Math.ceil(innerWidth / this.scale)
    const height = Math.ceil(innerHeight / this.scale)
    this.#app.renderer.resize(width, height)
    this.canvas.style.width = `${width * this.scale}px`
    this.canvas.style.height = `${height * this.scale}px`
    const old = this.#sky.texture
    this.#sky.texture = skyTexture(width, height)
    if (old !== Texture.EMPTY) old.destroy(true)
  }

  newGame(sim: Sim) {
    this.#terrain.reset(sim.land)
    this.#furnish(sim.land)
    for (const list of [this.#particles, this.#blasts, this.#floaters]) for (const { sprite } of list) sprite.destroy()
    this.#particles = []
    this.#blasts = []
    this.#floaters = []
    this.#look = this.#focus = undefined
    this.#shake = 0
  }

  /** Moves the camera by hand, in screen pixels. It returns to the game when `follow` is called. */
  drag(dx: number, dy: number) {
    this.#look ??= { ...this.#camera }
    this.#look.x -= dx / this.scale
    this.#look.y -= dy / this.scale
    this.#look = this.#inside(this.#look)
  }
  follow() { this.#look = undefined }

  /** Shows what happened in a tick, and moves all effects one tick on. */
  tick(sim: Sim, events: GameEvent[]) {
    this.#time++
    for (const event of events) this.#show(sim, event)
    const shot = sim.shot
    if (shot.kind === Weapon.Rocket) this.#puff(px(shot.x), px(shot.y), 1, [0xfff6ea, 0xe6d8cf, 0xc3aea6], 0.25, -0.01, 26)
    if (shot.kind === Weapon.Grenade && this.#time % 3 === 0) this.#puff(px(shot.x), px(shot.y) - 7, 1, [0xffe37a, 0xf79a3c], 0.5, 0.03, 14)

    this.#particles = this.#particles.filter((p) => {
      p.vy += p.gravity
      p.sprite.x += p.vx
      p.sprite.y += p.vy
      if (--p.life > 0) return true
      p.sprite.destroy()
      return false
    })
    this.#blasts = this.#blasts.filter((b) => {
      const frame = b.frames[Math.floor(++b.age / TICKS_PER_BLAST_FRAME)]
      if (frame) b.sprite.texture = frame
      else b.sprite.destroy()
      return Boolean(frame)
    })
    this.#floaters = this.#floaters.filter((f) => {
      f.age++
      if (f.age < 40) f.sprite.y -= 0.45
      if (f.age < 75) return true
      f.sprite.destroy()
      return false
    })
    this.#shake *= 0.88
    this.#moveCamera(sim)
  }

  render(sim: Sim) {
    const { head, shot, units } = sim
    units.forEach((unit, i) => this.#drawUnit(unit, i, head))
    this.#drawAim(head, units[head.active])

    this.#shot.visible = shot.kind !== 0
    if (shot.kind) {
      this.#shot.texture = shot.kind === Weapon.Rocket ? this.#art.cucumber : this.#art.pomegranate
      anchor(this.#shot, 0.5, 0.5)
      this.#shot.position.set(px(shot.x), px(shot.y))
      this.#shot.rotation = shot.kind === Weapon.Rocket ? Math.atan2(shot.vy, shot.vx) : (Math.floor(shot.x / 2600) * Math.PI) / 4
    }
    this.#waves.forEach(({ sea, wave }, i) => {
      sea.y = head.water - 4 + i * 6 + Math.round(Math.sin(this.#time / 40 + i * 2))
      wave.tilePosition.x = Math.round(this.#time * (i ? 0.22 : -0.14))
    })

    const { width, height } = this.#app.renderer
    const jolt = () => (this.#calm.matches ? 0 : Math.round((Math.random() - 0.5) * this.#shake))
    const left = Math.round(this.#camera.x - width / 2) + jolt()
    const top = Math.round(this.#camera.y - height / 2) + jolt()
    this.#world.position.set(-left, -top)
    const place = (hills: Sprite, share: number, y: number) =>
      hills.position.set(Math.round((width - hills.texture.width) / 2 - (left + width / 2 - MAP_W / 2) * share), Math.round(y - top * share * 0.8))
    place(this.#far, 0.1, height * 0.3)
    place(this.#hills, 0.22, height * 0.52)
    place(this.#near, 0.38, height * 0.78)
    this.#clouds.forEach((cloud, i) => {
      const lap = width + 240
      const x = i * 173 + this.#time * (0.03 + i * 0.012) - left * 0.05
      cloud.position.set(Math.round((((x % lap) + lap) % lap) - 120), Math.round(height * (0.08 + 0.09 * ((i * 2) % 3)) - top * 0.05))
    })
    this.#app.render()
  }

  #drawUnit(unit: Unit, i: number, head: Sim['head']) {
    const aiming = head.phase === Phase.Aim && i === head.active
    const { root, body, health } = this.#units[i]
    root.visible = unit.alive === 1
    if (!root.visible) return
    root.position.set(px(unit.x), px(unit.y) + 1)
    const beat = this.#time + i * 37
    let pose: Pose = beat % 190 < 8 ? 'blink' : 'stand'
    if (!unit.grounded) pose = unit.hurt ? 'hurt' : 'air'
    else if (unit.walking) pose = (['walk0', 'walk1', 'walk2', 'walk3'] as const)[Math.floor(this.#time / 5) % 4]
    else if (head.phase === Phase.Over) pose = beat % 40 < 20 ? 'cheer' : 'glad'
    else if (aiming) pose = 'aim'
    else if (pose !== 'blink' && beat % 80 < 40) pose = 'breathe'
    const kind = this.teams[unit.team]
    body.texture = this.#veggies[kind][pose]
    anchor(body, 0.5, 1)
    body.scale.x = unit.facing
    health.y = -tallness(kind) - 1
    health.texture = numberTexture(String(unit.hp), VEGGIE_COLOR[kind])
    anchor(health, 0.5, 1)
    health.visible = !aiming
  }

  #drawAim(head: Sim['head'], unit: Unit) {
    const aiming = head.phase === Phase.Aim && unit.alive === 1
    const still = aiming && unit.grounded === 1 && !unit.walking
    this.#marker.visible = aiming && head.power === 0
    this.#held.visible = still
    this.#crosshair.visible = still
    this.#charge.forEach((dot, i) => (dot.visible = still && head.power > i * 8))
    if (!aiming) return
    const x = px(unit.x)
    const y = px(unit.y)
    this.#marker.position.set(x, y - tallness(this.teams[unit.team]) - 2 + Math.round(Math.sin(this.#time / 9) * 2))
    if (!still) return
    const angle = (unit.aim * Math.PI) / 180
    const dx = Math.cos(angle) * unit.facing
    const dy = -Math.sin(angle)
    this.#launcher.visible = head.weapon === Weapon.Rocket
    this.#fruit.visible = head.weapon === Weapon.Grenade
    this.#launcher.scale.x = unit.facing
    this.#launcher.rotation = -angle * unit.facing
    this.#fruit.position.set(Math.round(dx * 10), Math.round(dy * 8) - 2)
    this.#hand.texture = this.#hands[this.teams[unit.team]]
    anchor(this.#hand, 0.5, 0.5)
    this.#hand.position.set(Math.round(dx * 6), Math.round(dy * 5) + 2)
    this.#held.position.set(x + unit.facing * 2, y - 8)
    this.#crosshair.position.set(Math.round(x + dx * 62), Math.round(y - 9 + dy * 62))
    this.#charge.forEach((dot, i) => dot.position.set(Math.round(x + dx * (16 + i * 3.6)), Math.round(y - 9 + dy * (16 + i * 3.6))))
  }

  #show(sim: Sim, { kind, x, y, value }: GameEvent) {
    switch (kind) {
      case Ev.Explode: {
        const colors = [0, 1, 2, 3].map((i) => this.#terrain.colorAt(x - 6 + i * 4, y + 4 + i * 2))
        this.#terrain.crater(sim.land, x, y, value)
        this.#wreck(sim.land, x, y, value)
        const frames = this.#blastArt.get(value) ?? blastFrames(value)
        this.#blastArt.set(value, frames)
        const sprite = centered(frames[0])
        sprite.position.set(x, y)
        this.#effects.addChild(sprite)
        this.#blasts.push({ sprite, frames, age: 0 })
        this.#puff(x, y, value * 2, colors, value / 9, 0.12, 60)
        this.#shake = Math.max(this.#shake, value / 3)
        this.#focus = { x, y, until: this.#time + 55 }
        break
      }
      case Ev.Hurt: {
        const sprite = centered(numberTexture(`-${value}`, 0xff8f8a), 0.5, 1)
        sprite.position.set(x, y - 46)
        this.#effects.addChild(sprite)
        this.#floaters.push({ sprite, age: 0 })
        this.#focus = { x, y, until: this.#time + 40 }
        break
      }
      case Ev.Die:
        this.#puff(x, y - 8, 26, crumbs(this.teams[sim.units[value].team]), 2.6, 0.07, 80)
        break
      case Ev.Splash:
        this.#puff(x, y, 24, [0xffffff, 0xd8f3e4, 0x8fd3d3], 2.4, 0.11, 45, true)
        this.#focus = { x, y: y - 40, until: this.#time + 45 }
        break
      case Ev.Land:
        this.#puff(x, y, 8, [0xe6d8cf, 0xc08552], 0.9, 0.02, 22)
        break
      case Ev.Turn:
        this.follow()
        this.#focus = undefined
    }
  }

  /** Stands garden things on flat ground. They are only for show: shots and players go past them. */
  #furnish(land: Uint8Array) {
    for (const thing of this.#things.removeChildren()) thing.destroy()
    const surface = (x: number) => {
      for (let y = 40; y < MAP_H; y++) if (land[y * MAP_W + x]) return y
      return MAP_H
    }
    let kind = Math.floor(hash(surface(300), surface(700)) * this.#thingArt.length)
    for (let x = 40; x < MAP_W - 40; x += 6) {
      const texture = this.#thingArt[kind % this.#thingArt.length]
      const half = texture.width >> 1
      const heights = Array.from({ length: half * 2 - 3 }, (_, i) => surface(x - half + 2 + i))
      const low = Math.max(...heights)
      if (low - Math.min(...heights) > 3 || low > 350 || hash(x, low) < 0.35) continue
      const sprite = centered(texture, 0.5, 1)
      sprite.position.set(x, low + 2)
      this.#things.addChild(sprite)
      kind++
      x += half + 40
    }
  }

  /** Takes away the garden things that a blast reached or left without ground. */
  #wreck(land: Uint8Array, x: number, y: number, r: number) {
    for (const thing of [...this.#things.children]) {
      const half = thing.texture.width / 2
      const dx = Math.max(0, Math.abs(thing.x - x) - half)
      const dy = Math.max(0, thing.y - thing.texture.height - y, y - thing.y)
      if (Math.hypot(dx, dy) > r && land[Math.min(MAP_H - 1, thing.y) * MAP_W + thing.x]) continue
      this.#puff(thing.x, thing.y - 8, 14, [0x8fd152, 0x55a843, 0xd6a748, 0xe98568], 2, 0.09, 60)
      thing.destroy()
    }
  }

  #puff(x: number, y: number, count: number, colors: number[], speed: number, gravity: number, life: number, up = false) {
    for (let i = 0; i < count && this.#particles.length < MAX_PARTICLES; i++) {
      const sprite = new Sprite(Texture.WHITE)
      const size = 1 + Math.floor(Math.random() * 2.4)
      sprite.setSize(size, size)
      sprite.tint = colors[Math.floor(Math.random() * colors.length)]
      sprite.position.set(x, y)
      const angle = up ? -Math.PI * (0.2 + Math.random() * 0.6) : Math.random() * Math.PI * 2
      const force = speed * (0.3 + Math.random() * 0.7)
      this.#effects.addChild(sprite)
      this.#particles.push({
        sprite, gravity, vx: Math.cos(angle) * force, vy: Math.sin(angle) * force - (gravity > 0.1 ? speed * 0.4 : 0),
        life: life * (0.5 + Math.random() * 0.5),
      })
    }
  }

  #moveCamera(sim: Sim) {
    const { shot, head } = sim
    const unit = sim.units[head.active]
    if (this.#focus && this.#focus.until < this.#time) this.#focus = undefined
    const target = shot.kind
      ? { x: px(shot.x), y: px(shot.y) }
      : (this.#look ?? this.#focus ?? (unit.alive ? { x: px(unit.x) + unit.facing * 30, y: px(unit.y) - 30 } : this.#camera))
    const goal = this.#inside(target)
    const ease = this.#look === target ? 1 : shot.kind ? 0.16 : 0.08
    this.#camera.x += (goal.x - this.#camera.x) * ease
    this.#camera.y += (goal.y - this.#camera.y) * ease
  }

  /** Keeps the picture near the island. */
  #inside({ x, y }: { x: number; y: number }) {
    const { width, height } = this.#app.renderer
    const fit = (v: number, low: number, high: number) => (low > high ? (low + high) / 2 : Math.min(high, Math.max(low, v)))
    return { x: fit(x, width / 2 - 80, MAP_W + 80 - width / 2), y: fit(y, height / 2 - 260, MAP_H + 12 - height / 2) }
  }
}
