import {
    cameraPosition,
    color,
    cos,
    exp,
    Fn,
    float,
    floor,
    fract,
    instancedBufferAttribute,
    ivec2,
    max,
    min,
    mix,
    mod,
    normalize,
    type ShaderNodeObject,
    sin,
    smoothstep,
    textureLoad,
    uniform,
    uv,
    varying,
    vec2,
    vec3,
} from "three/tsl"
import {
    CatmullRomCurve3,
    CustomBlending,
    DataTexture,
    FloatType,
    Group,
    InstancedBufferAttribute,
    MathUtils,
    type Node,
    OneFactor,
    OneMinusSrcAlphaFactor,
    RGBAFormat,
    Sprite,
    SpriteNodeMaterial,
    Vector3,
} from "three/webgpu"
import { ground } from "./land"
import { PATH } from "./looks"
import { Trace } from "./Trace"

/** 길을 나눈 마디 수. 260칸짜리 길에서도 마디가 0.4칸이라 굽은 곳이 매끄럽다. */
const STEPS = 640
/** 만들어 두는 입자의 수. 한 번에 이보다 많이 그리지 않는다. */
const MOST = 7000
/** 길의 심을 이루는 입자의 비율. 나머지는 그 둘레에 흩날린다. */
const CORE = 0.62
/** 풀 위로 살짝 떠 있어야 풀에 묻히지 않는다. */
export const LIFT = 0.55
/** 멀리서도 이보다 작아지지 않는다 (거리 1칸마다의 크기). */
const FINEST = 0.0021
/** 길의 밝기와, 풀이나 언덕에 가려진 곳의 밝기 */
const BRIGHT = 1.6
const BURIED = 0.3
/** 길이 우주선에서 목적지까지 뻗어 나가는 빠르기 (칸/초) */
const REACH_SPEED = 26
/** 입자가 흐르는 빠르기와, 그 위로 밝은 빛이 달려가는 빠르기 (칸/초) */
const FLOW_SPEED = 2.6
const WAVE_SPEED = 9
/** 도착한 뒤 남은 빛이 목적지로 모두 들어가기까지의 시간(초) */
const ARRIVE = 1.1
/** 움직임 줄이기를 켠 사람에게는 길만 보이고 빛은 흐르지 않는다. */
export const PACE = matchMedia("(prefers-reduced-motion: reduce)").matches
    ? 0
    : 1

/** 입자가 흐르는 모양 */
export interface Stream {
    /** 길 1칸을 이루는 입자의 수. 길이 길어도 빽빽함이 같다. */
    amount: number
    /** 밝은 빛이 한자리를 지나가는 횟수(번/초). 0이면 지나가지 않는다. */
    waves: number
    /** 길 가운데로 모이는 정도(0~100) */
    gather: number
}

/** 이 화면에서 쓰는 값. 2026-12-28에 직접 보며 맞췄다. */
export const STREAM: Stream = { amount: 8, waves: 0.85, gather: 35 }

type Value = ShaderNodeObject<Node>

/**
 * 우주선에서 목적지까지 바닥을 따라 흐르는 입자.
 * 한 번에 하나만 보이고, 지나온 길은 뒤에서부터 사라진다.
 */
export class PathLight {
    readonly group = new Group()

    private readonly trace = new Trace()
    private mode: "off" | "on" | "arriving" = "off"
    private readonly time = uniform(0)
    private readonly flow = uniform(0)
    /** 지금까지 지나간 빛의 수와, 길 1칸에 놓인 빛의 수 */
    private readonly wave = uniform(0)
    private readonly often = uniform(0)
    private stream = STREAM
    /** 입자 사이의 거리와, 길 옆으로 퍼지는 정도 */
    private readonly gap = uniform(1)
    private readonly spread = uniform(1)
    /** 지나온 거리, 빛이 뻗은 거리, 길의 길이, 밝기 */
    readonly passed = uniform(0)
    readonly head = uniform(0)
    readonly end = uniform(1)
    readonly glow = uniform(0)
    /** 마디마다의 자리(x, y, z). 셰이더도 함께 읽는다. */
    private readonly spots = new Float32Array((STEPS + 1) * 4)
    private readonly map = new DataTexture(
        this.spots,
        STEPS + 1,
        1,
        RGBAFormat,
        FloatType,
    )
    private length = 0
    /** 우주선이 길을 따라 온 거리 */
    private come = 0
    /** 도착한 뒤 지난 시간(초)과, 그때 길의 꼬리가 있던 자리 */
    private readonly since = uniform(0)
    private readonly tail = uniform(0)
    /** 길의 끝에서 남은 빛이 모이는 자리까지 */
    private readonly beyond = uniform(new Vector3())

    private readonly dust: Sprite[]

    constructor() {
        this.group.name = "PathLight"
        this.dust = this.makeDust()
        this.group.add(...this.dust)
        this.group.visible = false
        this.tune(STREAM)
    }

    /** 흐르는 모양을 바꾼다. 켜져 있는 길도 바로 바뀐다. */
    tune(stream: Stream): void {
        this.stream = stream
        this.often.value = stream.waves / WAVE_SPEED
        // 50이면 놓인 그대로이고, 0이면 3배로 퍼지고 100이면 3분의 1로 모인다.
        this.spread.value = 3 ** (1 - stream.gather / 50)
        this.fill()
    }

    /** 길의 길이에 맞춰 입자를 고르게 놓는다. */
    private fill(): void {
        const gap = Math.max(1 / this.stream.amount, this.length / MOST)
        this.gap.value = gap
        const count = Math.min(Math.ceil(this.length / gap), MOST)
        for (const dust of this.dust) dust.count = count
    }

    /** 카메라에서 볼 때 이 점이 켜진 길을 가리는 정도 (0~1). 나무의 셰이더에서 쓴다. */
    hidden(): Value {
        return this.trace.hidden(this, LIFT)
    }

    get state(): "off" | "on" | "arriving" {
        return this.mode
    }

    /** 길을 따라 목적지까지 남은 거리 */
    get remaining(): number {
        return this.mode === "off" ? 0 : this.length - this.come
    }

    /** 우주선이 온 자리에서 길을 따라 ahead만큼 앞의 점 */
    spot(ahead: number, out: Vector3): Vector3 {
        const at = Math.min((this.come + ahead) / Math.max(this.length, 1), 1)
        const i = Math.round(at * STEPS) * 4
        return out.set(this.spots[i], 0, this.spots[i + 2])
    }

    /** 새 길을 놓고 켠다. */
    lay(points: Vector3[]): void {
        const curve = new CatmullRomCurve3(points, false, "centripetal")
        curve.arcLengthDivisions = 600
        this.length = curve.getLength()
        const { spots } = this
        const point = new Vector3()
        for (let i = 0; i <= STEPS; i++) {
            curve.getPointAt(i / STEPS, point)
            spots[i * 4] = point.x
            spots[i * 4 + 1] = ground(point.x, point.z) + LIFT
            spots[i * 4 + 2] = point.z
        }
        this.trace.draw(spots)
        this.map.needsUpdate = true
        this.fill()

        // 사라지거나 도착하던 길에 이어 켜면, 남은 빛 없이 어둠에서 시작한다.
        if (this.mode !== "on") this.glow.value = 0
        this.mode = "on"
        this.end.value = this.length
        this.come = 0
        this.since.value = 0
        this.passed.value = 0
        this.tail.value = 0
        this.head.value = 0
        this.group.visible = true
    }

    /** 도착하지 않은 채 길을 거둔다. */
    hide(): void {
        if (this.mode === "on") this.mode = "off"
    }

    /** 새 빛은 나지 않고, 남은 빛은 to(없으면 길의 끝)로 들어가 끝난다. */
    arrive(to?: readonly [number, number]): void {
        if (this.mode !== "on") return
        this.mode = "arriving"
        this.since.value = 0
        const x = this.spots[STEPS * 4]
        const z = this.spots[STEPS * 4 + 2]
        if (to) this.beyond.value.set(to[0] - x, 0, to[1] - z)
        else this.beyond.value.set(0, 0, 0)
    }

    /** 우주선이 켜진 길에서 벗어난 거리. 꺼져 있으면 0이다. */
    update(delta: number, ship: Vector3): number {
        if (!this.group.visible) return 0
        this.time.value += delta * PACE
        this.wave.value += delta * PACE * this.stream.waves
        const fading = this.mode === "off" || (this.mode !== "on" && !PACE)
        this.glow.value = MathUtils.damp(
            this.glow.value,
            fading ? 0 : 1,
            5,
            delta,
        )
        if (this.mode === "arriving") this.since.value += delta * PACE
        if (fading ? this.glow.value < 0.01 : this.since.value > ARRIVE) {
            this.mode = "off"
            this.glow.value = 0
            this.group.visible = false
            return 0
        }
        this.head.value = Math.min(
            this.head.value + REACH_SPEED * delta,
            this.length + 4,
        )

        if (this.mode === "arriving") {
            const t = this.since.value / ARRIVE
            this.passed.value = MathUtils.lerp(
                this.tail.value,
                this.length,
                t * t,
            )
            return 0
        }
        this.flow.value += delta * PACE * FLOW_SPEED
        const away = this.follow(ship)
        this.passed.value = MathUtils.damp(
            this.passed.value,
            this.come,
            8,
            delta,
        )
        this.tail.value = this.passed.value
        return this.mode === "on" ? away : 0
    }

    /** 길에서 우주선과 가장 가까운 마디를 찾는다. */
    private follow(ship: Vector3): number {
        const { spots } = this
        let best = Number.POSITIVE_INFINITY
        let near = 0
        for (let i = 0; i <= STEPS; i++) {
            const dx = spots[i * 4] - ship.x
            const dz = spots[i * 4 + 2] - ship.z
            const away = dx * dx + dz * dz
            if (away < best) {
                best = away
                near = i
            }
        }
        this.come = (near / STEPS) * this.length
        return Math.sqrt(best)
    }

    private makeDust(): Sprite[] {
        // 난 차례, 옆으로 벗어난 거리, 높이, 저마다 다른 값
        const seeds = new Float32Array(MOST * 4)
        // 크기, 심이면 0이고 흩날리면 1, 두 갈래 가운데 어느 쪽인지(라디안)
        const looks = new Float32Array(MOST * 3)
        const spread = () => Math.random() + Math.random() + Math.random() - 1.5
        for (let i = 0; i < MOST; i++) {
            const loose = Math.random() > CORE
            seeds.set(
                [
                    i + Math.random(),
                    spread() * (loose ? 1 : 0.13),
                    loose ? Math.random() ** 1.6 * 1.3 : Math.random() * 0.12,
                    Math.random(),
                ],
                i * 4,
            )
            const size = loose ? 0.028 : 0.04
            // 드물게 큰 알갱이가 섞여야 고운 가루가 아니라 별처럼 보인다.
            const grown = 0.8 + Math.random() * 0.5 + Math.random() ** 9 * 1.6
            looks.set([size * grown, loose ? 1 : 0, (i % 2) * Math.PI], i * 3)
        }
        const seed = instancedBufferAttribute(
            new InstancedBufferAttribute(seeds, 4),
            "vec4",
        )
        const look = instancedBufferAttribute(
            new InstancedBufferAttribute(looks, 3),
            "vec3",
        )
        const loose = look.y

        const from = this.birth(seed, loose)
        const { place, run } = this.travel(seed, look, from)
        // 목적지 쪽으로 달려가는 밝은 물결. 선이 없어도 어느 쪽으로 가는지 보인다.
        const behind = float(1)
            .sub(fract(from.mul(this.often).sub(this.wave)))
            .div(max(this.often, 0.0001))
        const crest = exp(behind.mul(-0.55)).mul(smoothstep(0, 0.72, behind))
        const twinkle = sin(
            this.time.mul(seed.w.mul(1.6).add(1.2)).add(seed.w.mul(40)),
        )
            .mul(0.3)
            .add(0.75)

        // 길의 양쪽 끝에서는 작아져 튀지 않는다.
        const open = smoothstep(
            this.tail.sub(loose.mul(2.5)),
            this.tail.add(1.6),
            from,
        )
            .mul(smoothstep(this.head, this.head.sub(3), from))
            .mul(smoothstep(this.end, this.end.sub(2), from))
        const real = look.x.mul(crest.mul(0.45).add(1)).mul(run.mul(0.9).add(1))
        const finest = cameraPosition.distance(place).mul(FINEST)
        const size = max(real, finest)
        // 크기를 지키느라 커진 만큼 어둡게 해서, 먼 길이 굵은 띠로 뭉치지 않게 한다.
        const thin = real.div(size)
        const gone = smoothstep(1, 0.82, run)
        const light = varying(
            mix(float(0.72), float(0.4), loose)
                .mul(twinkle)
                .add(crest.mul(mix(float(0.65), float(0.4), loose)))
                .add(run.mul(0.5))
                .mul(open)
                .mul(gone)
                .mul(thin)
                .mul(this.glow),
        )
        // 가운데는 옅고, 바깥으로 흩어질수록 색이 짙다.
        const off = seed.y.abs()
        const tone = varying(
            mix(
                mix(
                    color(PATH.core),
                    color(PATH.edge),
                    smoothstep(0.02, 0.22, off),
                ),
                color(PATH.rim),
                smoothstep(0.35, 1, off).mul(0.85),
            ).add(crest.mul(0.12)),
        )

        const round = uv().sub(0.5).length().mul(2)
        const dot = smoothstep(1, 0.35, round).add(
            exp(round.mul(round).mul(-9)).mul(0.5),
        )
        // 풀과 언덕에 묻힌 곳에서도 길이 끊겨 보이지 않게, 가려진 곳에 옅게 한 번 더 그린다.
        return [true, false].map((through) => {
            const material = new SpriteNodeMaterial({
                transparent: true,
                depthWrite: false,
                depthTest: !through,
                blending: CustomBlending,
                blendSrc: OneFactor,
                blendDst: OneMinusSrcAlphaFactor,
            })
            const shine = light.mul(dot)
            material.fog = false
            material.positionNode = place
            material.scaleNode = size.mul(2).mul(open.greaterThan(0.01))
            material.colorNode = tone.mul(shine).mul(through ? BURIED : BRIGHT)
            // 더하기만 하면 밝은 땅 위에서 바랜다. 밑의 땅을 조금 가리고 얹는다.
            material.opacityNode = through
                ? float(0)
                : shine.mul(0.7).clamp(0, 1)
            const dust = new Sprite(material)
            dust.count = MOST
            dust.frustumCulled = false
            dust.renderOrder = through ? 989 : 990
            return dust
        })
    }

    /** 입자가 지금 있는 자리를 길의 처음에서 잰 거리. 도착하면 그 자리에 멈춘다. */
    private birth(seed: Value, loose: Value): Value {
        const pace = mix(
            seed.w.mul(0.3).add(1),
            seed.w.mul(0.5).add(0.3),
            loose,
        )
        return mod(seed.x.mul(this.gap).add(this.flow.mul(pace)), this.end)
    }

    /** 입자의 자리와, 도착한 뒤 목적지로 빨려 든 정도 (0~1) */
    private travel(
        seed: Value,
        look: Value,
        from: Value,
    ): { place: Value; run: Value } {
        const loose = look.y
        // 가까운 빛부터 차례로 들어가야 빨려 드는 것으로 보인다.
        const left = max(this.end.sub(this.tail), 1)
        const far = min(this.end.sub(from).div(left), 1)
        const last = far.mul(0.43).add(seed.w.mul(0.15)).add(0.42).mul(ARRIVE)
        const t = this.since.div(last).clamp(0, 1)
        const run = t.mul(t.mul(0.75).add(0.25))

        const place = Fn(() => {
            const goal = this.end.add(this.beyond.length())
            const at = mix(from, goal, run).toVar()
            const step = at
                .div(this.end)
                .mul(STEPS)
                .clamp(0, STEPS - 0.001)
            const n = floor(step).toVar()
            const node = (i: Value) => textureLoad(this.map, ivec2(i, 0)).xyz
            const a = node(n).toVar()
            const b = node(n.add(1)).toVar()
            const way = normalize(b.xz.sub(a.xz).add(vec2(0.00001, 0)))
            const wide = float(1).sub(run)
            // 두 갈래가 느슨하게 엮여 흐르고, 흩날리는 입자는 저마다 떠다닌다.
            const bend = at.mul(0.5).sub(this.time.mul(0.7)).add(look.z)
            const own = sin(this.time.mul(0.9).add(seed.w.mul(30)))
            const out = seed.y
                .add(sin(bend).mul(0.24))
                .add(own.mul(loose).mul(0.2))
                .mul(this.spread)
                .mul(wide)
            const up = seed.z
                .add(cos(bend).mul(0.12))
                .add(own.mul(loose).mul(0.12))
                .mul(this.spread.sqrt())
                .add(0.2)
                .mul(wide)
            const over = max(at.sub(this.end), 0)
            const onward = this.beyond.div(max(this.beyond.length(), 0.001))
            return mix(a, b, step.sub(n))
                .add(vec3(way.y.negate().mul(out), up, way.x.mul(out)))
                .add(onward.mul(over))
        })() as Value
        return { place, run }
    }
}
