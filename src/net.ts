// The connection of online play: requests to api/, the live list of events, and which game this phone is in.
import { createRealtimeClient, type RawLiveQuerySubscription, type SealedLiveQuery } from '@neon/realtime/client'
import type { Reply, Row } from './duel.ts'

export type Seat = { code: string; token: string; seat: number }

export async function call(action: string, body: object): Promise<Reply & { body: Record<string, unknown> }> {
  const response = await fetch('/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ do: action, ...body }),
    signal: AbortSignal.timeout(8000),
  })
  return { status: response.status, body: await response.json().catch(() => ({})) }
}

/** A sealed query lasts 60 seconds. The clock of the phone may be wrong, so this counts from its arrival. */
const RENEW_MS = 45_000
const RETRY_MS = 1500

type Answer = { url: string; sealed: SealedLiveQuery<Row> }

/** Follows the events of one room, and keeps doing so when the connection breaks. */
export class Live {
  readonly #seat: Seat
  readonly #onRows: (rows: Row[]) => void
  readonly #onGone: () => void
  #client: ReturnType<typeof createRealtimeClient> | undefined
  #timer: ReturnType<typeof setTimeout> | undefined
  /** Grows with each new start, so that answers to older ones are ignored. */
  #round = 0

  constructor(seat: Seat, onRows: (rows: Row[]) => void, onGone: () => void) {
    this.#seat = seat
    this.#onRows = onRows
    this.#onGone = onGone
  }

  stop() {
    this.#round++
    clearTimeout(this.#timer)
    this.#client?.close()
    this.#client = undefined
  }

  follow(after: number) {
    this.stop()
    void this.#open(after, this.#round)
  }

  async #ask(after: number): Promise<Answer | 'gone' | undefined> {
    const { code, token } = this.#seat
    const reply = await call('live', { code, token, after }).catch(() => undefined)
    if (reply?.status === 404) return 'gone'
    return reply?.status === 200 ? (reply.body as Answer) : undefined
  }

  async #open(after: number, round: number) {
    const answer = await this.#ask(after)
    if (round !== this.#round) return
    if (answer === 'gone') return this.#onGone()
    const again = () => {
      if (round === this.#round) this.#timer = setTimeout(() => this.follow(after), RETRY_MS)
    }
    if (!answer) return again()
    this.#client = createRealtimeClient({ url: answer.url })
    const subscription = this.#client.subscribe(answer.sealed, { materialize: false })
    subscription.onUpdate((update) => {
      if (round !== this.#round) return
      this.#onRows(update.type === 'rows' ? update.rows.map(({ row }) => row) : update.changes.flatMap((c) => (c.type === 'upsert' ? [c.row] : [])))
    })
    subscription.onStateChange(({ status }) => {
      if (status !== 'error' || round !== this.#round) return
      clearTimeout(this.#timer)
      again()
    })
    this.#renewLater(subscription, after, round, RENEW_MS)
  }

  #renewLater(subscription: RawLiveQuerySubscription<Row>, after: number, round: number, delay: number) {
    this.#timer = setTimeout(async () => {
      const answer = await this.#ask(after)
      if (round !== this.#round) return
      if (answer === 'gone') return this.#onGone()
      if (answer) await subscription.renew(answer.sealed).catch(() => round === this.#round && this.follow(after))
      if (round === this.#round) this.#renewLater(subscription, after, round, answer ? RENEW_MS : RETRY_MS)
    }, delay)
  }
}

const KEPT = 'partida'

/** The game this phone was in, to go back to it after the page was closed. Two windows share only the second store. */
export function keptSeat(code: string): Seat | undefined {
  try {
    const seats = [sessionStorage, localStorage].map((store) => JSON.parse(store.getItem(KEPT) ?? 'null'))
    return seats.find((seat) => seat?.code === code)
  } catch {
    return undefined
  }
}
export function keepSeat(seat: Seat | undefined) {
  try {
    for (const store of [sessionStorage, localStorage]) {
      if (seat) store.setItem(KEPT, JSON.stringify(seat))
      else store.removeItem(KEPT)
    }
  } catch { /* Private windows may refuse. Then only going back after closing the page is lost. */ }
}

/** Takes a seat for this window. Another window of the same browser that holds it is another player. */
export function holdSeat({ code, seat }: Seat) {
  if (!navigator.locks) return Promise.resolve(true)
  return new Promise<boolean>((answer) => {
    void navigator.locks.request(`${code}-${seat}`, { ifAvailable: true }, (lock) => {
      answer(Boolean(lock))
      return lock ? new Promise(() => {}) : undefined
    })
  })
}

/** Tells versions of the rules apart, because both phones must play by the same ones. */
export function fingerprint(bytes: ArrayBuffer) {
  let hash = 0x811c9dc5
  for (const byte of new Uint8Array(bytes)) hash = Math.imul(hash ^ byte, 0x01000193)
  return `1-${(hash >>> 0).toString(36)}`
}
