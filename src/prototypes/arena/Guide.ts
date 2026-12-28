import type { PlaceId } from "./places"

// 안내의 차례. 언제 길을 켜고, 멈추고, 말을 거는지만 정한다.
// 그리는 일은 하지 않으므로 화면 없이 시험할 수 있다.

export type Target = "shore" | PlaceId
export type Step = "still" | "cross" | "land" | "first" | "free"
export type Say = "follow" | "sight" | "landed" | "first" | "call" | "all"

export type Cue =
    | { type: "lay"; to: Target }
    /** 빛은 멈추고, 그 장소가 신호를 넘겨받는다. */
    | { type: "arrive"; at: Target }
    /** 도착하지 않은 채 길이 사라진다. */
    | { type: "fade" }
    /** 대륙이 눈에 들어온다. */
    | { type: "sight" }
    | { type: "blink" }
    | { type: "say"; say: Say }

export interface Now {
    delta: number
    moving: boolean
    /** 해안에서 떨어진 거리. 바다 쪽이면 0보다 크다. */
    offshore: number
    /** 우주선이 들어와 있는 장소 */
    at: PlaceId | null
    /** 켜진 길에서 벗어난 거리. 꺼져 있으면 0이다. */
    away: number
    distance: (id: PlaceId) => number
    /** 창이 열려 있거나 화면이 덮여 있으면 차례가 멈춘다. */
    busy: boolean
}

/** 점만 있는 바닥을 먼저 보게 두는 시간(초) */
const STILL = 1.2
/** 길에서 이만큼 벗어난 채 이만큼 지나면 지금 자리에서 다시 놓는다. */
const LOST = 7
const LOST_TIME = 1.2
/** 해안까지 이만큼 남으면 대륙이 화면에 들어온다. */
const SIGHT = 46
/** 해안을 이만큼 넘어 들어오면 상륙이다. 절벽 끝에서 흔들리지 않는다. */
const LANDED = -4
/** 상륙한 뒤 첫 건물을 알리기 전까지 둘러보게 두는 시간(초) */
const PAUSE = 3.5
/** 길에 이만큼 가까이 움직이면 따라가는 중이고, 잠깐 멈춰도 이만큼은 봐준다. */
const NEAR = 3.5
const RECENT = 5
/** 따라가지 않는 길을 거두기까지의 시간(초): 첫 건물로 가는 길, 불러낸 길 */
const PATIENCE_FIRST = 8
const PATIENCE_CALL = 6
/** 첫 길을 지나쳤을 때 한 번 더 보여 주기까지의 시간(초) */
const AGAIN = 10
/** 다른 곳에 이만큼 멈춰 있으면 그곳을 보는 중이므로, 권하던 길을 거둔다(초). */
const SETTLED = 1.2
/** 첫 건물로 가는 길을 스스로 보여 주는 횟수 */
const SHOWS = 2
/** 이만큼 헤매면 안 가 본 곳을 한 번 밝히고, 어딘가에 닿기 전에는 세 번까지만 한다. */
const WANDER = 25
const BLINKS = 3

/** 도착하거나 직접 끌 때까지 거두지 않는 길 */
const HELD = Number.POSITIVE_INFINITY

export class Guide {
    private current: Step = "still"
    private goal: Target | null = null
    private readonly visited = new Set<PlaceId>()

    /** 지금 차례에서 조용히 보낸 시간 */
    private quiet = 0
    /** 길에서 벗어난 시간 */
    private lost = 0
    /** 켜진 길을 두고 볼 시간과, 따라가지 않은 시간 */
    private patience = HELD
    private recent = RECENT
    private ignored = 0
    /** 길을 켠 뒤에 들른, 목적지가 아닌 곳에 멈춰 있던 시간 */
    private settled = 0
    private here: PlaceId | null = null
    private origin: PlaceId | null = null

    private shows = 0
    private blinks = 0
    private sighted = false
    private taught = false
    private finished = false

    private readonly ids: readonly PlaceId[]
    private readonly first: PlaceId

    constructor(ids: readonly PlaceId[], first: PlaceId) {
        this.ids = ids
        this.first = first
    }

    get step(): Step {
        return this.current
    }

    get target(): Target | null {
        return this.goal
    }

    get seen(): ReadonlySet<PlaceId> {
        return this.visited
    }

    update(now: Now): Cue[] {
        const cues: Cue[] = []
        // 창을 읽는 동안에는 도착도 미룬다. 닫은 뒤에 보아야 알아본다.
        if (now.busy) return cues
        this.reach(now, cues)
        this.watch(now, cues)
        this.tell(now, cues)
        this.wait(now, cues)
        return cues
    }

    /** G 키나 단추. 켜진 길은 끄고, 없으면 부른다. */
    call(now: Now): Cue[] {
        if (this.goal !== null) {
            // 직접 끈 사람에게 스스로 다시 켜지 않는다.
            if (this.current === "first") this.enter("free")
            return this.drop()
        }
        // 정해진 차례에서는 기다림만 건너뛴다.
        if (this.current === "still") return this.begin()
        if (this.current === "cross") return [this.lay("shore", HELD)]
        if (this.current === "land") return this.lead()
        if (this.current === "first" && !this.visited.has(this.first)) {
            return this.lead()
        }

        const next = this.nearest(now)
        if (!next) return []
        // 이미 불러 본 사람에게는 부르는 법을 알리지 않는다.
        this.taught = true
        this.enter("free")
        return [this.lay(next, PATIENCE_CALL)]
    }

    /** 목록에서 고른 곳. 도착할 때까지 거두지 않는다. */
    choose(id: Target, now: Now): Cue[] {
        const cues: Cue[] = []
        if (this.current === "still") {
            if (id === "shore") return this.begin()
            this.enter("cross")
            cues.push({ type: "say", say: "follow" })
        } else if (this.current !== "cross") {
            this.enter("free")
        }
        const here = id === "shore" ? now.offshore < LANDED : now.at === id
        if (!here) return [...cues, this.lay(id, HELD)]
        // 다른 곳으로 가던 길은 이곳에서 끝난 것이 아니므로 그냥 거둔다.
        if (this.goal !== id) cues.push(...this.drop())
        this.goal = null
        cues.push({ type: "arrive", at: id })
        return cues
    }

    /** 건너뛰거나 바로 옮겨 갔다. 바다를 건너던 중이면 상륙한 것으로 친다. */
    skip(_now: Now): Cue[] {
        const cues = this.drop()
        if (this.current === "still" || this.current === "cross") {
            this.sighted = true
            this.enter("land")
        }
        return cues
    }

    // ---------- 도착 ----------

    private reach(now: Now, cues: Cue[]): void {
        if (now.offshore < LANDED) this.ashore(cues)
        this.here = now.at
        if (this.origin !== now.at) this.origin = null
        if (now.at === null) return
        this.visited.add(now.at)
        this.quiet = 0
        this.blinks = 0
        if (this.goal === now.at) this.arrive(now.at, cues)
    }

    private ashore(cues: Cue[]): void {
        const crossing = this.current === "cross"
        // 장소를 골라 놓고 건너왔으면 그 길을 그대로 따라가게 둔다.
        if (crossing && this.goal !== null && this.goal !== "shore") {
            this.sighted = true
            this.enter("free")
            return
        }
        if (crossing || this.goal === "shore") this.arrive("shore", cues)
        if (!crossing) return
        cues.push({ type: "say", say: "landed" })
        this.sighted = true
        this.enter("land")
    }

    private arrive(at: Target, cues: Cue[]): void {
        this.goal = null
        this.quiet = 0
        cues.push({ type: "arrive", at })
    }

    // ---------- 켜진 길 ----------

    private watch(now: Now, cues: Cue[]): void {
        if (this.goal === null) return
        if (this.patience === HELD) {
            this.lost = now.away > LOST ? this.lost + now.delta : 0
            if (this.lost >= LOST_TIME) cues.push(this.lay(this.goal, HELD))
            return
        }
        const elsewhere =
            now.at !== null && now.at !== this.origin && !now.moving
        this.settled = elsewhere ? this.settled + now.delta : 0
        if (this.settled >= SETTLED) {
            cues.push(...this.drop())
            this.enter("free")
            return
        }
        this.recent =
            now.moving && now.away < NEAR ? 0 : this.recent + now.delta
        this.ignored = this.recent < RECENT ? 0 : this.ignored + now.delta
        if (this.ignored < this.patience) return
        cues.push(...this.drop())
        if (this.current === "first" && this.shows >= SHOWS) this.enter("free")
    }

    // ---------- 다음 차례 ----------

    /** 들렀던 곳을 나와 길도 없을 때 한 번씩만 하는 말 */
    private tell(now: Now, cues: Cue[]): void {
        if (this.goal !== null || now.at !== null || !this.visited.size) return
        const all = this.visited.size === this.ids.length
        if (all && !this.finished) {
            this.finished = true
            cues.push({ type: "say", say: "all" })
        } else if (!this.taught) {
            cues.push({ type: "say", say: "call" })
        } else return
        this.taught = true
        this.enter("free")
    }

    private wait(now: Now, cues: Cue[]): void {
        if (this.current === "cross") {
            if (this.sighted || now.offshore >= SIGHT) return
            this.sighted = true
            cues.push({ type: "sight" }, { type: "say", say: "sight" })
            return
        }
        if (this.goal !== null || now.at !== null) return
        this.quiet += now.delta
        if (this.current === "still") {
            if (this.quiet >= STILL) cues.push(...this.begin())
        } else if (this.current === "land") {
            if (this.quiet >= PAUSE) cues.push(...this.lead())
        } else if (this.current === "first") {
            if (this.quiet >= AGAIN) cues.push(...this.lead())
        } else if (this.quiet >= WANDER) {
            this.quiet = 0
            if (this.blinks >= BLINKS) return
            if (this.visited.size === this.ids.length) return
            this.blinks++
            cues.push({ type: "blink" })
        }
    }

    private begin(): Cue[] {
        this.enter("cross")
        return [{ type: "say", say: "follow" }, this.lay("shore", HELD)]
    }

    /** 첫 건물로 가는 길. 말은 처음에만 한다. */
    private lead(): Cue[] {
        this.enter("first")
        this.shows++
        const cues = [this.lay(this.first, PATIENCE_FIRST)]
        if (this.shows === 1) cues.push({ type: "say", say: "first" })
        return cues
    }

    private enter(step: Step): void {
        this.current = step
        this.quiet = 0
    }

    private lay(to: Target, patience: number): Cue {
        this.goal = to
        this.patience = patience
        this.quiet = 0
        this.lost = 0
        this.recent = RECENT
        this.ignored = 0
        this.settled = 0
        this.origin = this.here
        return { type: "lay", to }
    }

    private drop(): Cue[] {
        this.quiet = 0
        if (this.goal === null) return []
        this.goal = null
        return [{ type: "fade" }]
    }

    /** 안 가 본 곳 가운데 가장 가까운 곳. 다 가 봤으면 지금 있는 곳만 뺀다. */
    private nearest(now: Now): PlaceId | null {
        const others = this.ids.filter((id) => id !== now.at)
        const fresh = others.filter((id) => !this.visited.has(id))
        let best: PlaceId | null = null
        for (const id of fresh.length ? fresh : others) {
            if (best === null || now.distance(id) < now.distance(best)) {
                best = id
            }
        }
        return best
    }
}
