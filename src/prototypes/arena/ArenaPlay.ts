import type { RigidBody } from "@dimforge/rapier3d-compat"
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js"
import { Object3D, Vector3 } from "three/webgpu"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import { twice } from "@/utils/twice"
import { Building } from "./Building"
import type { Line } from "./Hud"
import { Match, type Side } from "./match"
import { ARENA, placeOf } from "./places"

const MODEL = "/models/anatomy/arena-compressed.glb"

/** 경기장에 들어온 것으로 치는 거리와, 나간 것으로 치는 거리 */
const IN = 7.2
const OUT = 8.6
/** 문의 너비 절반. 이 안을 지나야 코인이 걸린다. */
const GATE_HALF = 1.85
/** 기둥에 걸리지 않게 옆으로 밀어 주는 빠르기(칸/초)와, 기둥에서 띄우는 거리 */
const SLIDE = 7
const POST_ROOM = 0.8
const POST_REACH = 2
/** 기둥을 이만큼 벗어난 것까지는 문 안으로 끌어 준다. */
const POST_PULL = 0.35
/** 둥근 물건의 자리와 비켜 갈 반지름: 서버, 코인 받침, 입구 기둥 */
const ROUNDS = [
    [0, -3.65, 1.7],
    [-5.95, -1.55, 1.3],
    [5.95, -1.55, 1.3],
    [-3.63, 6.04, 1.25],
    [3.63, 6.04, 1.25],
] as const

/** 서버가 멈추는 순간 우주선도 함께 멈칫하는 시간(초) */
const JOLT = 0.55

const SIDES: readonly Side[] = ["a", "b"]
const NAMES: Record<Side, string> = { a: "왼쪽 문", b: "오른쪽 문" }

/** 경기장에서 하는 놀이: 문을 지나 코인을 걸고, 쌓인 연결을 끊는다. */
export class ArenaPlay {
    here = false
    done = false
    private entered = false
    /** 카메라가 보는 점. 큰 오리까지 들어오도록 가운데보다 뒤쪽이다. */
    readonly center = new Vector3(0, 1, -1.3)
        .applyAxisAngle(Object3D.DEFAULT_UP, ARENA.turn)
        .add(new Vector3(ARENA.x, 0, ARENA.z))
    private readonly match = new Match()
    private building!: Building
    private jolt = 0
    private readonly local = new Vector3()
    private readonly last = new Vector3()
    private readonly label = document.createElement("button")
    private readonly sign = new CSS2DObject(this.label)

    constructor(
        private readonly say: (line: Line) => void,
        private readonly openRecord: () => void,
        /** 아직 가 보지 않은 경기장의 이름표를 눌렀을 때 */
        private readonly onCall: () => void,
    ) {}

    async load(physics: IPhysicsService): Promise<void> {
        const draco = new DRACOLoader().setDecoderPath("/draco/")
        const loader = new GLTFLoader().setDRACOLoader(draco)
        const model = await twice(() => loader.loadAsync(MODEL))
        draco.dispose()
        this.building = new Building(model.scene, this.match)
        this.building.buildWalls(physics)
        this.addLabel()
        this.writeSigns()
    }

    get root(): Object3D | null {
        return this.building?.root ?? null
    }

    set named(shown: boolean) {
        this.sign.visible = shown
    }

    /** 우주선이 갑자기 옮겨졌을 때, 그사이에 문을 지난 것으로 치지 않는다. */
    place(ship: Vector3): void {
        this.read(ship)
        this.last.copy(this.local)
    }

    updatePhysics(delta: number, body: RigidBody, ship: Vector3): void {
        this.read(ship)
        if (this.jolt > 0) {
            this.jolt -= delta
            body.setLinvel({ x: 0, y: 0, z: 0 }, true)
        }
        if (this.here) {
            this.clearPosts(delta, body)
            this.clearRounds(body)
        }
        this.passGates()
        this.last.copy(this.local)
    }

    /** 서버가 멈춘 채 아직 고치지 않았는지 */
    get down(): boolean {
        return this.match.down
    }

    /** 문을 지나기 시작했지만 아직 마치지 않았는지 */
    get begun(): boolean {
        return this.match.before > 0 && !this.done
    }

    /** 들어와 보았지만 아직 문을 한 번도 지나지 않았는지 */
    get untried(): boolean {
        return this.entered && !this.match.before
    }

    /** way로 날아와 spot에 내릴 때, 덜 돌아도 되는 쪽의 문 */
    gateAhead(spot: Vector3, way: Vector3): Vector3 {
        const [a, b] = SIDES.map((side) =>
            this.building.gates[side]
                .clone()
                .applyAxisAngle(Object3D.DEFAULT_UP, ARENA.turn)
                .add(new Vector3(ARENA.x, 0, ARENA.z)),
        )
        const turn = (gate: Vector3) =>
            gate.clone().sub(spot).setY(0).angleTo(way)
        return turn(a) < turn(b) ? a : b
    }

    /** 들어오고 나가는 것을 살핀다. */
    visit(ship: Vector3): void {
        this.read(ship)
        const away = Math.hypot(this.local.x, this.local.z)
        if (!this.here && away < IN) {
            this.here = true
            this.entered = true
            this.match.enter()
            this.writeSigns()
            this.say(this.greeting())
        } else if (away > OUT) this.leave()
    }

    /** 경기장을 떠난다. 쓰던 연결은 떠난 자리에 남는다. 하던 말은 Field가 거둔다. */
    leave(): void {
        if (!this.here) return
        this.here = false
        this.match.leave()
    }

    update(delta: number, lead: boolean): void {
        this.building.update(delta, this.match, this.local, this.here, lead)
    }

    act(): void {
        if (this.match.down) this.fix()
        else if (this.done) this.openRecord()
    }

    private read(ship: Vector3): void {
        this.local
            .set(ship.x - ARENA.x, ship.y, ship.z - ARENA.z)
            .applyAxisAngle(Object3D.DEFAULT_UP, -ARENA.turn)
    }

    /** 들어왔을 때 할 말 */
    greeting(): Line {
        if (this.match.down) return this.broken()
        if (this.done) {
            return {
                text: "문을 지나 코인을 더 걸 수 있습니다",
                ...this.more(),
            }
        }
        return {
            text: "두 문 중 하나를 지나 코인을 걸어 보세요",
            note: "문을 지날 때마다 서비스의 화면이 한 번 바뀝니다",
        }
    }

    private broken(): Line {
        return {
            text: "연결이 쌓여 서버가 멈췄습니다",
            note: "가운데 원으로 들어가거나 아래 단추를 누르면 고칩니다",
            action: "쓰지 않는 연결 끊기",
        }
    }

    private more(): Pick<Line, "action"> {
        return { action: "기록 보기" }
    }

    private passGates(): void {
        const { local, last } = this
        if (this.match.down) {
            if (this.here && Math.hypot(local.x, local.z) < 1.5) this.fix()
            return
        }
        if (Math.sign(local.z) === Math.sign(last.z)) return
        const side = SIDES.find((side) => {
            const off = local.x - this.building.gates[side].x
            return Math.abs(off) < GATE_HALF + POST_PULL
        })
        if (side) this.bet(side)
        else if (this.here && Math.abs(local.x) < 2 && !this.match.before) {
            this.say({
                text: "문 사이로 지나왔습니다",
                note: "파란 문이나 분홍 문을 지나야 코인이 걸립니다",
            })
        }
    }

    /** 문의 기둥에 부딪혀 멈추는 대신, 문 안쪽이나 바깥쪽으로 미끄러지게 한다. */
    private clearPosts(delta: number, body: RigidBody): void {
        const { local } = this
        const near = 1 - Math.abs(local.z) / POST_REACH
        if (near <= 0) return
        for (const side of SIDES) {
            const off = local.x - this.building.gates[side].x
            const over = Math.abs(off) - GATE_HALF
            if (Math.abs(over) > POST_ROOM) continue
            const way = Math.sign(off) * (over < POST_PULL ? -1 : 1)
            const step = SLIDE * delta
            const push = way * step * Math.min(near * 2, 1)
            this.nudge(body, push, 0)
            return
        }
    }

    /** 둥근 물건은 가장자리를 따라 돌아가게 한다. */
    private clearRounds(body: RigidBody): void {
        for (const [x, z, reach] of ROUNDS) {
            const dx = this.local.x - x
            const dz = this.local.z - z
            const away = Math.hypot(dx, dz)
            if (away >= reach || away < 0.01) continue
            const push = (reach - away) / away
            this.nudge(body, dx * push, dz * push)
        }
    }

    /** 경기장 기준의 방향으로 우주선을 옮긴다. */
    private nudge(body: RigidBody, x: number, z: number): void {
        const { local } = this
        local.x += x
        local.z += z
        const cos = Math.cos(ARENA.turn)
        const sin = Math.sin(ARENA.turn)
        const spot = body.translation()
        body.setTranslation(
            {
                x: spot.x + cos * x + sin * z,
                y: spot.y,
                z: spot.z - sin * x + cos * z,
            },
            true,
        )
    }

    private bet(side: Side): void {
        if (!this.match.bet(side)) return
        this.building.drop(side, this.match)
        this.writeSigns()
        if (this.match.down) this.jolt = JOLT
        this.say(this.report(side))
        if (this.match.after >= 2 && !this.done) this.finish()
    }

    private report(side: Side): Line {
        const { match } = this
        if (match.down) return this.broken()
        if (match.tidy) {
            return this.done
                ? { text: "연결은 여전히 하나입니다", ...this.more() }
                : {
                      text: "떠난 연결은 바로 끊기고 하나만 남습니다",
                      note: "한 번 더 지나 보세요",
                  }
        }
        if (match.before === 1) {
            return {
                text: `${NAMES[side]}에 코인을 걸었습니다`,
                note: "바닥의 고리가 걸린 비율만큼 나뉩니다. 한 번 더 지나 보세요",
            }
        }
        if (match.before === 2) {
            return {
                text: "떠난 자리에 연결이 그대로 남아 있습니다",
                note: "다른 화면으로 옮겨 갔는데도 서버는 끊긴 줄 모릅니다",
            }
        }
        return {
            text: "문을 지날수록 연결이 쌓입니다",
            note: "서버가 느려지고 있습니다",
        }
    }

    private fix(): void {
        this.match.fix()
        this.writeSigns()
        this.say({
            text: "쓰지 않는 연결을 끊었습니다",
            note: "이제 화면을 떠날 때마다 끊습니다. 다시 문을 지나 보세요",
        })
    }

    private finish(): void {
        this.done = true
        this.building.celebrate()
        this.say({
            text: "실제 서비스에서 고친 문제입니다",
            note: "문을 몇 번 지나도 연결은 하나입니다",
            ...this.more(),
        })
    }

    private writeSigns(): void {
        for (const side of SIDES) {
            const share = Math.round(this.match.share(side) * 100)
            const odds = this.match.odds(side).toFixed(2)
            this.building.signs[side].textContent = `${share}% · ${odds}배`
        }
        const { down, links } = this.match
        this.building.count.textContent = down
            ? "멈춤"
            : `연결 ${links.length}개`
    }

    private addLabel(): void {
        this.label.type = "button"
        this.label.className = "zone-label"
        this.label.tabIndex = -1
        this.label.textContent = placeOf("arena").name
        this.label.addEventListener("click", () => {
            this.label.blur()
            if (this.done) this.openRecord()
            else this.onCall()
        })
        this.sign.position.set(0, 7.4, -8.3)
        this.building.root.add(this.sign)
    }
}
