import {
    atan,
    cameraPosition,
    cameraProjectionMatrix,
    cameraViewMatrix,
    clamp,
    cos,
    exp,
    Fn,
    float,
    fract,
    instancedBufferAttribute,
    Loop,
    max,
    min,
    mix,
    mod,
    positionGeometry,
    positionWorld,
    type ShaderNodeObject,
    sin,
    smoothstep,
    sqrt,
    step,
    texture,
    uniform,
    uniformArray,
    uv,
    varyingProperty,
    vec2,
    vec3,
    vec4,
} from "three/tsl"
import {
    AdditiveBlending,
    ClampToEdgeWrapping,
    DataTexture,
    DataUtils,
    Group,
    HalfFloatType,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    LinearFilter,
    Mesh,
    MeshBasicNodeMaterial,
    MeshStandardNodeMaterial,
    type Node,
    PlaneGeometry,
    RedFormat,
    RepeatWrapping,
    Vector2,
    Vector3,
    Vector4,
} from "three/webgpu"

type Value = ShaderNodeObject<Node>

/** 한 층의 한 변에 놓는 점의 수. 간격이 1, 2, 4인 층을 겹쳐 멀리까지 덮는다. */
const SIDE = matchMedia("(pointer: coarse)").matches ? 60 : 112
const STEPS = [1, 2, 4]
/** 점을 옮기는 단위. 가장 성긴 간격에 맞춰야 점이 바닥에서 미끄러지지 않는다. */
const SNAP = 4

/** 점은 판에서 조금 떠 있다. 눌렸을 때 판 밑으로 들어가지 않는 높이다. */
const REST = 0.4
const DOT = 0.27
/** 멀리 있는 점이 깜빡이지 않게 지키는 크기 (카메라 거리에 대한 비율) */
const FINEST = 0.0034
/** 카메라에서 이만큼 멀어지면 흐려지기 시작해, 뒤의 거리에서 모두 사라진다. */
const HAZE = [40, 190] as const
/** 판이 별 하늘로 녹아드는 거리. 수평선이 보이지 않게 한다. */
const MELT = [95, 235] as const

/** 처음에 보이는 둘레와, 다 열렸을 때의 둘레 */
const OPENING = [5, 280] as const

/** 우주선이 지나간 자리를 남기는 간격과 수, 정지한 뒤 가라앉는 시간(초) */
const WAKE_GAP = 1.7
const WAKES = 14
const WAKE_TIME = 2.2
/** 한 번에 이보다 멀리 옮겨지면 지나간 자리를 잇지 않는다. */
const JUMP = 6

/** 동시에 퍼지는 물결의 수, 퍼지는 빠르기(칸/초), 사라지는 시간(초) */
const RIPPLES = 4
const RIPPLE_SPEED = 13
const RIPPLE_TIME = 2.6

/** 해안에서 이 안에 있는 점이 대륙으로 모여든다. */
const GATHER = 14
/** 해안까지의 거리를 재어 둔 칸 수와, 값을 0~1로 줄일 때 나누는 수 */
const BEARINGS = 1024
const REACH = 128

/** 움직임 줄이기를 켠 사람에게는 점이 움직이지 않고 밝기만 바뀐다. */
const PACE = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1

export interface InfiniteFloorOptions {
    /** 바닥의 높이 */
    level: number
    /** 방향(라디안, atan2(z, x))마다 원점에서 해안까지의 거리. 그 안에는 점이 없다. */
    coast?: (angle: number) => number
}

/**
 * 빛나는 점으로 된 끝없는 바닥.
 * 점은 월드의 정수 자리에만 있다. 대륙의 격자 선이 만나는 자리와 같아서,
 * 대륙은 점이 선으로 이어진 곳처럼 보인다.
 */
export class InfiniteFloor {
    readonly group = new Group()
    /** 0이면 우주선 둘레의 작은 원만, 1이면 모두 보인다. */
    open = 1
    /** 해안 가까운 점이 떠올라 해안선으로 모인 정도 (0~1) */
    gather = 0

    private readonly level: number
    private readonly plane: Mesh

    private readonly time = uniform(0)
    private readonly origin = uniform(new Vector2())
    private readonly ship = uniform(new Vector3())
    /** 우주선이 바닥에 가까운 정도. 대륙 위에서는 0이다. */
    private readonly touch = uniform(0)
    private readonly opened = uniform(1)
    private readonly gathered = uniform(0)

    /** 지나간 자리: x, z, 그때까지 난 거리, 남은 세기. 0번은 지금 자리다. */
    private readonly trail = Array.from({ length: WAKES }, () => new Vector4())
    private readonly flown = uniform(0)
    private started = false

    /** 퍼지는 물결: x, z, 반지름, 남은 세기 */
    private readonly rings = Array.from(
        { length: RIPPLES },
        () => new Vector4(),
    )
    private readonly ringLives = new Float32Array(RIPPLES)
    private readonly ringForces = new Float32Array(RIPPLES)
    private nextRing = 0

    constructor({ level, coast }: InfiniteFloorOptions) {
        this.level = level
        this.group.name = "InfiniteFloor"
        this.plane = this.makePlane()
        this.group.add(this.plane, this.makeDots(coast))
    }

    /** 이 자리에서 점 위로 물결 하나가 퍼진다. */
    ripple(x: number, z: number, strength = 1): void {
        const i = this.nextRing
        this.nextRing = (i + 1) % RIPPLES
        this.rings[i].set(x, z, 0, 0)
        this.ringLives[i] = RIPPLE_TIME
        this.ringForces[i] = strength
    }

    update(delta: number, ship: Vector3): void {
        this.time.value += delta * PACE
        this.opened.value = this.open
        this.gathered.value = this.gather
        this.plane.position.set(ship.x, this.level, ship.z)
        this.origin.value.set(
            Math.round(ship.x / SNAP) * SNAP,
            Math.round(ship.z / SNAP) * SNAP,
        )
        const height = ship.y - this.level
        const near = Math.min(Math.max((4.5 - height) / 2.5, 0), 1)
        this.touch.value = near
        this.follow(delta, ship, near)
        this.spread(delta)
    }

    private follow(delta: number, ship: Vector3, near: number): void {
        const { trail } = this
        const moved = Math.hypot(
            ship.x - this.ship.value.x,
            ship.z - this.ship.value.z,
        )
        this.ship.value.copy(ship)
        if (!this.started || moved > JUMP) {
            this.started = true
            for (const spot of trail) {
                spot.set(ship.x, ship.z, this.flown.value, 0)
            }
            return
        }
        this.flown.value += moved
        // 멈춘 뒤에도 자국이 남지 않게, 지난 자리는 시간이 지나도 옅어진다.
        for (let i = 1; i < WAKES; i++) {
            trail[i].w = Math.max(trail[i].w - delta / WAKE_TIME, 0)
        }
        trail[0].set(ship.x, ship.z, this.flown.value, near)
        if (this.flown.value - trail[1].z < WAKE_GAP) return
        for (let i = WAKES - 1; i > 0; i--) trail[i].copy(trail[i - 1])
    }

    private spread(delta: number): void {
        for (let i = 0; i < RIPPLES; i++) {
            const ring = this.rings[i]
            const left = Math.max(this.ringLives[i] - delta, 0)
            this.ringLives[i] = left
            const age = 1 - left / RIPPLE_TIME
            ring.z = age * RIPPLE_TIME * RIPPLE_SPEED
            ring.w = this.ringForces[i] * (1 - age) ** 1.5
        }
    }

    /** 점 아래의 어두운 판. 지금 바닥과 같은 재질이라 같은 안개 색을 띤다. */
    private makePlane(): Mesh {
        const material = new MeshStandardNodeMaterial({
            color: 0x000000,
            roughness: 0.8,
            metalness: 0.2,
        })
        // 안개는 50칸이면 한 가지 색이 된다. 그 너머는 비쳐서 별 하늘이 드러난다.
        material.transparent = true
        material.opacityNode = smoothstep(
            MELT[1],
            MELT[0],
            cameraPosition.distance(positionWorld),
        )
        const plane = new Mesh(
            new PlaneGeometry(700, 700).rotateX(-Math.PI / 2),
            material,
        )
        plane.name = "InfiniteFloorPlane"
        // 비치는 물건 가운데 가장 먼저 칠해야 다른 것을 덮지 않는다.
        plane.renderOrder = -10
        plane.frustumCulled = false
        return plane
    }

    private makeDots(coast?: (angle: number) => number): Mesh {
        const cells: number[] = []
        for (const [i, gap] of STEPS.entries()) {
            const half = SIDE / 2
            const hole = i ? half / 2 : 0
            for (let x = -half; x < half; x++) {
                for (let z = -half; z < half; z++) {
                    const inner =
                        x >= -hole && x < hole && z >= -hole && z < hole
                    if (!inner) cells.push(x * gap, z * gap, gap, 0)
                }
            }
        }
        // 해안 둘레의 점은 자리가 정해져 있다. 멀리서 모여들 때도 빽빽해야 한다.
        if (coast) {
            for (let x = -REACH; x < REACH; x++) {
                for (let z = -REACH; z < REACH; z++) {
                    const out = Math.hypot(x, z) - coast(Math.atan2(z, x))
                    if (out > -0.1 && out < GATHER + 0.1) cells.push(x, z, 1, 1)
                }
            }
        }

        const geometry = new InstancedBufferGeometry()
        const square = new PlaneGeometry(1, 1)
        geometry.setIndex(square.index)
        geometry.setAttribute("position", square.getAttribute("position"))
        geometry.setAttribute("uv", square.getAttribute("uv"))
        geometry.instanceCount = cells.length / 4

        const cell = instancedBufferAttribute(
            new InstancedBufferAttribute(new Float32Array(cells), 4),
            "vec4",
        )
        const light = varyingProperty("vec3", "vDotLight") as unknown as Value

        const material = new MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
        })
        material.fog = false
        material.vertexNode = this.placeDots(cell, light, coast)
        const from = uv().sub(0.5).mul(2)
        const away = from.dot(from)
        material.colorNode = light.mul(
            exp(away.mul(-5)).mul(smoothstep(1, 0.6, away)),
        )

        const dots = new Mesh(geometry, material)
        dots.name = "InfiniteFloorDots"
        dots.frustumCulled = false
        dots.renderOrder = 1
        return dots
    }

    /** 점 하나의 자리와 밝기. 점이 많아서 모두 셰이더에서 정한다. */
    private placeDots(
        cell: Value,
        light: Value,
        coast?: (angle: number) => number,
    ): Value {
        const trail = uniformArray(this.trail, "vec4")
        const rings = uniformArray(this.rings, "vec4")
        const shores = coast ? bakeCoast(coast) : null

        return Fn(() => {
            const settled = cell.w
            const spot = this.origin
                .mul(float(1).sub(settled))
                .add(cell.xy)
                .toVar()
            const gap = cell.z
            const chance = fract(
                sin(spot.dot(vec2(12.9898, 78.233))).mul(43758.5453),
            ).toVar()
            const other = fract(chance.mul(97.31)).toVar()

            const toShip = spot.sub(this.ship.xz).toVar()
            const far = toShip.length().toVar()

            // 층이 바뀌기 전에, 다음 층에 없는 점은 미리 흐려진다.
            const thinned = (every: Value) => {
                const rim = every.mul(SIDE / 2)
                const odd = min(
                    mod(spot.x.div(every), 2).add(mod(spot.y.div(every), 2)),
                    1,
                )
                return float(1).sub(
                    odd.mul(smoothstep(rim.mul(0.5), rim.mul(0.96), far)),
                )
            }
            const shown = thinned(gap).toVar()
            shown.mulAssign(mix(float(1), thinned(gap.mul(2)), settled))

            // 열리는 원. 가장자리가 물결처럼 밝다.
            const reach = float(OPENING[0]).mul(
                float(OPENING[1] / OPENING[0]).pow(this.opened),
            )
            const soft = reach.mul(0.3).add(1)
            shown.mulAssign(
                float(1).sub(smoothstep(reach.sub(soft), reach.add(soft), far)),
            )
            const opening = exp(
                far
                    .sub(reach.sub(soft.mul(0.4)))
                    .div(soft)
                    .pow2()
                    .mul(-3),
            )
                .mul(this.opened.mul(float(1).sub(this.opened)).mul(4))
                .toVar()

            // 넓고 느린 너울. 멈춰 있어도 바닥이 숨을 쉰다.
            const swell = sin(
                spot.x.mul(0.19).add(spot.y.mul(0.11)).add(this.time.mul(0.55)),
            )
                .mul(
                    sin(
                        spot.y
                            .mul(0.23)
                            .sub(spot.x.mul(0.07))
                            .sub(this.time.mul(0.4)),
                    ),
                )
                .toVar()

            const lift = swell.mul(0.12 * PACE).toVar()
            const bright = swell.mul(0.22).add(0.82).toVar()
            // 네 칸마다 조금 밝은 점이 있어야 빠르기와 크기를 잴 수 있다.
            const main = float(1).sub(
                min(mod(spot.x, 4).add(mod(spot.y, 4)), 1),
            )
            bright.mulAssign(main.mul(0.4).add(chance.mul(0.3)).add(0.6))

            // 우주선 아래는 눌리고, 둘레는 은은하게 밝다.
            const press = exp(far.pow2().mul(-0.16)).mul(this.touch)
            lift.subAssign(press.mul(0.3 * PACE))
            bright.addAssign(press.mul(0.9))
            bright.addAssign(smoothstep(13, 1, far).mul(this.touch).mul(0.45))

            // 배가 지나간 물처럼, 자국이 뒤로 갈수록 양쪽으로 벌어진다.
            const crest = float(0).toVar()
            const trough = float(0).toVar()
            Loop(WAKES - 1, ({ i }: { i: any }) => {
                const a = trail.element(i) as Value
                const b = trail.element(i.add(1)) as Value
                const line = b.xy.sub(a.xy)
                const along = clamp(
                    spot
                        .sub(a.xy)
                        .dot(line)
                        .div(max(line.dot(line), 0.0001)),
                    0,
                    1,
                )
                const off = spot.sub(a.xy).sub(line.mul(along)).length()
                const back = this.flown.sub(mix(a.z, b.z, along))
                const left = mix(a.w, b.w, along)
                const wide = back
                    .mul(0.2)
                    .add(0.5)
                    .add(float(1).sub(left).mul(0.8))
                const force = left.mul(
                    smoothstep((WAKES - 2) * WAKE_GAP, 2, back),
                )
                const edge = off.sub(wide).div(wide.mul(0.16).add(0.42))
                crest.assign(max(crest, exp(edge.pow2().negate()).mul(force)))
                trough.assign(max(trough, smoothstep(wide, 0, off).mul(force)))
            })
            lift.addAssign(crest.mul(0.42).sub(trough.mul(0.22)).mul(PACE))
            bright.addAssign(crest.mul(1.7))

            Loop(RIPPLES, ({ i }: { i: any }) => {
                const ring = rings.element(i) as Value
                const off = spot.sub(ring.xy).length().sub(ring.z)
                const wave = exp(off.div(1.5).pow2().negate()).mul(ring.w)
                lift.addAssign(wave.mul(0.75 * PACE))
                bright.addAssign(wave.mul(2.2))
            })
            lift.addAssign(opening.mul(0.5 * PACE))
            bright.addAssign(opening.mul(0.9))

            const place = vec3(
                spot.x,
                lift.add(this.level + REST),
                spot.y,
            ).toVar()

            // 떠오르는 점은 멀리서도 보이게 커진다.
            const swollen = float(0).toVar()
            if (shores) {
                const turn = atan(spot.y, spot.x).toVar()
                const shore = texture(
                    shores,
                    vec2(fract(turn.div(Math.PI * 2)), 0.5),
                )
                    .level(float(0))
                    .r.mul(REACH)
                const out = spot.length().sub(shore).toVar()
                const near = step(0, out).mul(step(out, GATHER)).toVar()

                // 가까운 점부터 떠올라 해안선에 맺힌다. 일부는 바닥에 남는다.
                const picked = settled.mul(step(chance, 0.72)).toVar()
                const wait = out.div(GATHER).mul(0.35).add(other.mul(0.2))
                const go = smoothstep(wait, wait.add(0.35), this.gathered)
                    .mul(picked)
                    .toVar()
                // 다 모이면 비어 버린 자리를 따라다니는 점이 다시 채운다.
                const refill = smoothstep(0.7, 1, this.gathered)
                shown.mulAssign(
                    mix(
                        step(GATHER, out).add(near.mul(refill)),
                        near.mul(
                            float(1).sub(refill.mul(float(1).sub(picked))),
                        ),
                        settled,
                    ),
                )
                const arc = sin(go.mul(Math.PI)).toVar()
                const wall = shore.add(other.mul(0.35)).add(0.1)
                const round = mix(shore.add(out), wall, go.mul(go))
                const bend = turn.add(arc.mul(0.06).mul(other.sub(0.5)))
                // 대부분은 땅의 가장자리에, 나머지는 절벽에 흩어진다.
                const drop = fract(chance.mul(53.7)).pow(4).mul(this.level)
                const rise = float(1).sub(float(1).sub(go).pow2())
                place.assign(
                    vec3(
                        cos(bend).mul(round),
                        mix(place.y, drop.add(0.15), rise).add(
                            arc.mul(1.8 * PACE),
                        ),
                        sin(bend).mul(round),
                    ),
                )
                shown.assign(max(shown, smoothstep(0, 0.25, go)))
                // 해안선에 맺힌 점은 멀리서는 또렷하고, 가까이 가면 잔잔해진다.
                const calm = smoothstep(30, 90, cameraPosition.distance(place))
                bright.mulAssign(mix(float(1), calm.mul(0.6).add(0.5), go))
                bright.addAssign(arc.mul(2.6).add(go.mul(calm).mul(1.1)))
                swollen.assign(
                    arc.mul(0.9).add(go.mul(calm.mul(0.6).sub(0.35))),
                )
            }

            const view = cameraViewMatrix.mul(vec4(place, 1)).toVar()
            const depth = max(view.z.negate(), 0.001)
            const real = float(DOT).mul(main.mul(0.25).add(swollen).add(1))
            const size = max(
                real,
                depth.mul(FINEST).mul(swollen.mul(0.5).add(1)),
            )
            // 크기를 지키느라 커진 만큼 어둡게 해서, 먼 바닥이 밝아지지 않게 한다.
            const thin = sqrt(real.div(size))
            const haze = smoothstep(
                HAZE[1],
                HAZE[0],
                cameraPosition.distance(place),
            )
            const glow = bright.mul(shown).mul(haze).mul(thin).toVar()
            light.assign(
                mix(
                    vec3(0.24, 0.29, 0.86),
                    vec3(0.64, 0.7, 1),
                    smoothstep(0.6, 2.4, bright),
                ).mul(glow.mul(0.62)),
            )
            // 보이지 않는 점은 크기를 0으로 만들어 칠하지 않는다.
            const drawn = size.mul(step(0.004, glow))
            view.xy.addAssign(positionGeometry.xy.mul(drawn))
            return cameraProjectionMatrix.mul(view)
        })() as Value
    }
}

/** 해안의 모양을 한 줄짜리 텍스처에 재어 둔다. 식은 받은 함수에만 있다. */
function bakeCoast(coast: (angle: number) => number): DataTexture {
    const data = new Uint16Array(BEARINGS)
    for (let i = 0; i < BEARINGS; i++) {
        const angle = ((i + 0.5) / BEARINGS) * Math.PI * 2
        data[i] = DataUtils.toHalfFloat(coast(angle) / REACH)
    }
    const map = new DataTexture(data, BEARINGS, 1, RedFormat, HalfFloatType)
    map.wrapS = RepeatWrapping
    map.wrapT = ClampToEdgeWrapping
    map.minFilter = LinearFilter
    map.magFilter = LinearFilter
    map.needsUpdate = true
    return map
}
