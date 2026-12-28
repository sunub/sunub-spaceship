import {
    abs,
    attribute,
    cameraPosition,
    exp,
    float,
    floor,
    instancedBufferAttribute,
    mix,
    positionGeometry,
    pow,
    type ShaderNodeObject,
    sin,
    smoothstep,
    step,
    uniform,
    uniformArray,
    uv,
    varying,
    vec3,
} from "three/tsl"
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    Group,
    InstancedBufferAttribute,
    MathUtils,
    Mesh,
    MeshBasicNodeMaterial,
    type Node,
    Sprite,
    SpriteNodeMaterial,
    Vector2,
    Vector3,
} from "three/webgpu"
import { ground } from "./land"
import { LIFT, PACE } from "./PathLight"
import type { PlaceId } from "./places"

/** 다섯 곳을 합친 점의 수. 이 안에서 기둥과 발치의 원에 나눈다. */
const MOST = 700
const COLUMN = 64
/** 발치의 원에서 점 사이의 간격 */
const GAP = 0.55
/** 점이 올라가는 높이와, 끝까지 오르는 데 걸리는 시간(초) */
const HEIGHT = 7
const RISE = 9
/** 도착하면 남은 점이 이만큼 빨리 올라가 끝난다. */
const HURRY = 6
/** 안 가 본 곳을 한 번 밝히는 시간(초) */
const BLINK = 1.8
/** 멀리서도 보이는 빛기둥: 높이와 너비의 절반. 땅을 내다볼 때는 더 높이 선다. */
const SHAFT = [11, 27] as const
const SHAFT_HALF = 1.5
/** 빛기둥의 밝기: 가는 곳, 먼저 권하는 곳, 그 밖의 곳. 견줄 것이 없으면 1이다. */
const CHOSEN = 1.9
const ADVISED = 1.6
const ASIDE = [0.32, 0.42] as const
/** 아직 오지 않은 도착 */
const NEVER = 1e9

/** 가운데 점과 네 갈래로 뻗은 가는 빛 */
function star() {
    const from = uv().sub(0.5).mul(2)
    const dot = exp(from.dot(from).mul(-16))
    const ray = exp(abs(from.x).mul(-26))
        .mul(exp(abs(from.y).mul(-4.5)))
        .add(exp(abs(from.y).mul(-26)).mul(exp(abs(from.x).mul(-4.5))))
    return dot.add(ray.mul(0.6)).mul(smoothstep(1, 0.4, from.length()))
}

interface Mark {
    id: PlaceId
    center: readonly [number, number]
    reach: number
}

/** 아직 가 보지 않은 곳에서 천천히 올라가는 점. 길보다 훨씬 어둡다. */
export class Beacons {
    readonly group = new Group()
    /** 빈 바닥을 건너는 동안에는 감춘다. */
    shown = false

    private readonly ids: readonly PlaceId[]
    /** 장소마다 시계, 도착한 시각, 밝기. 점의 움직임은 셰이더가 정한다. */
    private readonly states: Vector3[]
    private readonly speeds: number[]
    private readonly time = uniform(0)
    private readonly glow = uniform(0)
    private readonly flash = uniform(0)
    /** 땅을 멀리서 내다보는 정도 (0~1) */
    private readonly far = uniform(0)
    /** 장소마다 빛기둥의 밝기와, 굵어진 정도 */
    private readonly shafts: Vector2[]
    private blinking = BLINK
    /** 길이 이어진 곳과, 아직 안 가 봤을 때 먼저 권하는 곳 */
    private goal: PlaceId | null = null
    private advised: PlaceId | null = null

    constructor(places: readonly Mark[]) {
        this.ids = places.map(({ id }) => id)
        // 장소마다 다른 때에 피어나도록 시계를 어긋나게 둔다.
        this.states = places.map((_, i) => new Vector3(20 + i * 7, NEVER, 1))
        this.speeds = places.map(() => 1)
        this.shafts = places.map(() => new Vector2(1, 0))
        this.group.name = "Beacons"
        this.group.add(this.makeDots(places), this.makeShafts(places))
        this.group.visible = false
    }

    set distant(amount: number) {
        this.far.value = amount
    }

    /** 새 점은 나지 않고, 떠 있던 점은 마저 올라가 끝난다. */
    arrive(id: PlaceId): void {
        const state = this.states[this.ids.indexOf(id)]
        if (state && state.y === NEVER) state.y = state.x
    }

    /**
     * 똑같은 기둥이 여럿이면 어디로 가야 할지 알 수 없다. 길이 이어진 곳이 있으면
     * 그곳만, 없으면 먼저 권하는 곳만 눈에 띄게 한다.
     */
    point(goal: PlaceId | null, advised: PlaceId | null): void {
        this.goal = goal
        this.advised = advised
    }

    private bright(id: PlaceId, gone: boolean): number {
        if (id === this.goal) return CHOSEN
        if (gone) return 0
        if (this.goal) return ASIDE[0]
        if (!this.advised) return 1
        return id === this.advised ? ADVISED : ASIDE[1]
    }

    /** 안 가 본 곳을 모두 한 번 밝힌다. */
    blink(): void {
        this.blinking = 0
    }

    update(delta: number): void {
        this.glow.value = MathUtils.damp(
            this.glow.value,
            this.shown ? 1 : 0,
            this.shown ? 1.4 : 4,
            delta,
        )
        this.group.visible = this.shown || this.glow.value > 0.01
        if (!this.group.visible) return

        this.time.value += delta * PACE
        this.blinking = Math.min(this.blinking + delta, BLINK)
        this.flash.value = Math.sin((this.blinking / BLINK) * Math.PI) ** 2
        for (let i = 0; i < this.states.length; i++) {
            const state = this.states[i]
            const gone = state.y !== NEVER
            this.speeds[i] = MathUtils.damp(
                this.speeds[i],
                gone ? HURRY : 1,
                5,
                delta,
            )
            state.x += delta * PACE * this.speeds[i]
            const id = this.ids[i]
            const bright = this.bright(id, gone)
            const thick = id === (this.goal ?? this.advised) ? 1 : 0
            const shaft = this.shafts[i]
            shaft.x = MathUtils.damp(shaft.x, bright, 2.6, delta)
            shaft.y = MathUtils.damp(shaft.y, thick, 2.6, delta)
            // 움직임을 줄인 화면에서는 올라가지 않으므로 그 자리에서 어두워진다.
            const dots = !gone ? Math.min(bright, 1.4) : PACE ? 1 : 0
            state.z = MathUtils.damp(state.z, dots, 3.2, delta)
        }
    }

    /** 카메라 쪽을 보며 곧게 선 빛 */
    private makeShafts(places: readonly Mark[]): Mesh {
        const spots: number[] = []
        const corners: number[] = []
        const index: number[] = []
        for (const [i, { center }] of places.entries()) {
            const [x, z] = center
            for (const [side, top] of [
                [-1, 0],
                [1, 0],
                [-1, 1],
                [1, 1],
            ]) {
                spots.push(x, ground(x, z), z)
                corners.push(side, top, i)
            }
            const at = i * 4
            index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3)
        }
        const geometry = new BufferGeometry()
        geometry.setAttribute(
            "position",
            new BufferAttribute(new Float32Array(spots), 3),
        )
        geometry.setAttribute(
            "corner",
            new BufferAttribute(new Float32Array(corners), 3),
        )
        geometry.setIndex(index)

        const corner = attribute("corner", "vec3") as ShaderNodeObject<Node>
        const toEye = cameraPosition.sub(positionGeometry)
        const flat = toEye.xz.normalize()
        const height = mix(float(SHAFT[0]), float(SHAFT[1]), this.far)
        const own = uniformArray(this.shafts, "vec2").element(corner.z.toInt())
        const half = float(SHAFT_HALF)
            .mul(this.far.mul(0.7).add(1))
            .mul(own.y.mul(0.8).add(1))
        const material = new MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
            side: DoubleSide,
        })
        material.fog = false
        material.positionNode = positionGeometry.add(
            vec3(
                flat.y.mul(corner.x).mul(half),
                corner.y.mul(height),
                flat.x.negate().mul(corner.x).mul(half),
            ),
        )
        const across = varying(corner.x)
        const up = varying(corner.y)
        const left = varying(own.x)
        const core = exp(across.mul(across).mul(-90))
        const halo = exp(across.mul(across).mul(-7)).mul(0.22)
        const fall = pow(up.oneMinus(), 1.6).mul(smoothstep(0, 0.04, up))
        const edge = smoothstep(1, 0.6, across.abs())
        material.colorNode = vec3(0.78, 0.8, 1)
            .mul(core.add(halo))
            .mul(fall)
            .mul(edge)
            .mul(left)
            .mul(this.glow)
            .mul(this.flash.mul(1.2).add(1))
            .mul(this.far.mul(1.1).add(0.55))
        const mesh = new Mesh(geometry, material)
        mesh.frustumCulled = false
        mesh.renderOrder = 987
        return mesh
    }

    private makeDots(places: readonly Mark[]): Sprite {
        const spots: number[] = []
        const looks: number[] = []
        const owns: number[] = []
        const add = (
            place: number,
            x: number,
            z: number,
            height: number,
            time: number,
            size: number,
        ) => {
            spots.push(x, ground(x, z) + LIFT - 0.3, z)
            looks.push(height, 1 / time, Math.random(), size)
            owns.push(place, Math.random() * Math.PI * 2)
        }
        const room = Math.floor(MOST / places.length)
        for (const [i, { center, reach }] of places.entries()) {
            for (let n = 0; n < COLUMN; n++) {
                const angle = Math.random() * Math.PI * 2
                const out = Math.random() ** 0.7 * 0.85
                add(
                    i,
                    center[0] + Math.cos(angle) * out,
                    center[1] + Math.sin(angle) * out,
                    HEIGHT * (0.7 + Math.random() * 0.3),
                    RISE * (0.8 + Math.random() * 0.5),
                    0.2 + Math.random() ** 3 * 0.3,
                )
            }
            const around = Math.min(
                Math.round((reach * Math.PI * 2) / GAP),
                room - COLUMN,
            )
            for (let n = 0; n < around; n++) {
                const angle = ((n + Math.random() * 0.5) / around) * Math.PI * 2
                add(
                    i,
                    center[0] + Math.cos(angle) * reach,
                    center[1] + Math.sin(angle) * reach,
                    0.5,
                    RISE * (0.5 + Math.random() * 0.4),
                    0.16 + Math.random() ** 3 * 0.14,
                )
            }
        }

        const count = owns.length / 2
        const spot = instancedBufferAttribute(
            new InstancedBufferAttribute(new Float32Array(spots), 3),
            "vec3",
        )
        const look = instancedBufferAttribute(
            new InstancedBufferAttribute(new Float32Array(looks), 4),
            "vec4",
        )
        const own = instancedBufferAttribute(
            new InstancedBufferAttribute(new Float32Array(owns), 2),
            "vec2",
        )
        const state = uniformArray(this.states, "vec3").element(own.x.toInt())
        // 몇 번째로 오르는 중인지와, 그 가운데 어디쯤인지
        const turns = state.x.mul(look.y).add(look.z)
        const turn = floor(turns)
        const up = turns.sub(turn)
        // 도착한 뒤에 시작하는 차례의 점은 나지 않는다.
        const born = turn.sub(look.z).div(look.y)
        const alive = step(born, state.y)

        const material = new SpriteNodeMaterial({
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
        })
        material.fog = false
        const sway = up.mul(5).add(own.y)
        material.positionNode = spot.add(
            vec3(
                sin(sway).mul(0.18),
                up.mul(look.x),
                sin(sway.add(1.7)).mul(0.18),
            ),
        )
        material.scaleNode = look.w
            .mul(2.4)
            .mul(smoothstep(0, 0.12, up))
            .mul(smoothstep(1, 0.55, up))
            .mul(alive)
            .mul(this.flash.mul(0.5).add(1))
        const twinkle = pow(
            sin(this.time.mul(1.7).add(own.y)).mul(0.5).add(0.5),
            2,
        )
        material.colorNode = vec3(0.72, 0.69, 1)
            .mul(star())
            .mul(twinkle.mul(0.6).add(0.4))
            .mul(this.flash.mul(2.2).add(1))
            .mul(state.z)
            .mul(this.glow)
            .mul(0.62)
        const dots = new Sprite(material)
        dots.count = count
        dots.frustumCulled = false
        dots.renderOrder = 988
        return dots
    }
}
