import {
    abs,
    attribute,
    cameraProjectionMatrix,
    cos,
    cross,
    exp,
    float,
    instancedBufferAttribute,
    max,
    mix,
    modelViewMatrix,
    normalize,
    positionGeometry,
    type ShaderNodeObject,
    sin,
    smoothstep,
    step,
    uniform,
    uv,
    varying,
    vec3,
    vec4,
    vertexColor,
} from "three/tsl"
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    Group,
    IcosahedronGeometry,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    MathUtils,
    Mesh,
    MeshBasicNodeMaterial,
    type Node,
    Sprite,
    SpriteNodeMaterial,
    Vector3,
} from "three/webgpu"
import { MeshDefaultMaterial } from "@/Materials/MeshDefaultMaterial"
import { coast } from "./land"
import { PACE } from "./PathLight"

type Value = ShaderNodeObject<Node>
type Span = readonly [number, number]
type Spot = readonly [number, number]

/** 세워지는 시간과, 떠난 뒤 다시 점으로 풀리는 시간(초) */
const BUILD = 2.5
const FALL = 1.4
/**
 * 점 → 선 → 면 → 나무의 불빛. 전체를 1로 본 구간이다.
 * 조금씩 겹쳐야 네 장면이 아니라 하나의 움직임으로 보인다.
 */
const DOTS: Span = [0, 0.3]
const LINES: Span = [0.22, 0.62]
const FACES: Span = [0.54, 0.88]
const LAMPS: Span = [0.82, 1]

/** 탁자에 담긴 바다의 높이와 반지름 */
const SEA = 1.02
const SEA_EDGE = 1.68
/** 실제 대륙을 줄이는 비율. 높이는 위에서도 보이게 따로 부풀린다. */
const SCALE = 0.0092
const LAND = SEA + 0.36
/** 점의 간격. 실제 바닥처럼 땅의 격자와 바다의 점이 같은 자리에 놓인다. */
const GAP = 0.24

/** 해안을 나누는 칸 수와, 절벽의 단면(해안에서 나온 거리, 바다에서 잰 높이) */
const COAST_STEPS = 40
const CLIFF = [
    [0.25, -0.02],
    [0.21, 0.09],
    [0.12, 0.12],
    [0.09, 0.22],
    [0.03, 0.25],
    [0, LAND - SEA],
] as const

/** 산: x, z, 반지름, 높이. 앞쪽(+Z)을 비워 나무와 해안이 보이게 한다. */
const PEAKS = [
    [-0.26, -0.32, 0.56, 1.12],
    [-0.6, 0.06, 0.36, 0.62],
    [0.36, -0.46, 0.4, 0.74],
] as const

/** 나무: x, z, 크기 */
const TREES = [
    [0.62, 0.0, 0.95],
    [0.3, 0.44, 1.15],
    [-0.32, 0.58, 0.9],
    [0.7, 0.52, 0.75],
] as const

/** 작은 우주선이 도는 길: 반지름, 높이, 오르내리는 폭, 한 바퀴의 시간(초) */
const ORBIT = 1.5
const CRUISE = 1.86
const BOB = 0.12
const LAP = 9
/** 우주선의 크기와, 뒤에 남는 점의 수 */
const SHUTTLE = 1.25
const TAIL = 14

/** 아무도 없을 때 비쳐 보이는 선의 밝기와, 선이 이어졌을 때의 밝기 */
const FAINT = 0.06
const JOINED = 0.62

const STONE = new Color("#8a7fd0")
const STONE_DEEP = new Color("#4b3f8f")
const CLIFF_DEEP = new Color("#35287a")
const BASIN = new Color("#1d1547")
const GROUND = new Color("#4c2f96")
const ROCK = new Color("#a08cf0")
const TIP = new Color("#dccdff")
const TRUNK = new Color("#6d5a94")
const LEAF = new Color("#e6dcff")
/** 점과 선의 빛. 길의 하늘색과 헷갈리지 않게 흰 연보라로 둔다. */
const PALE = new Color("#c9c4ff")
/** 바다의 점. 실제 바닥의 점과 같은 푸른 기운이 돈다. */
const DOT = new Color("#8d90ff")
/** 빛이 거의 위에서만 오므로, 면의 방향이 달라 보이게 옆빛을 칠해 둔다. */
const SIDE_LIGHT = new Vector3(0.75, 0.35, 0.55).normalize()

/**
 * 탁자 위에 놓인 작은 이 세계. 우주선이 오면 점, 선, 면의 차례로 세워지고
 * 떠나면 점으로 돌아간다. 3D 공간을 만드는 순서를 그대로 보여 준다.
 */
export class SmallWorld {
    /** 원점은 바닥, 앞은 +Z */
    readonly group = new Group()

    /** 세워진 정도 (0~1). 모든 모양이 이 값 하나로 바뀐다. */
    private readonly built = uniform(0)
    private readonly awake = uniform(0)
    private readonly time = uniform(0)
    /** 작은 우주선이 지금 있는 각도와, 떠 있는 정도 */
    private readonly turn = uniform(0)
    private readonly flying = uniform(0)
    private readonly shuttle: Mesh | null

    constructor() {
        this.group.name = "SmallWorld"
        this.shuttle = PACE ? this.makeShuttle() : null
        this.group.add(
            this.makeTable(),
            this.makeStrip(),
            this.makeLand(),
            this.makeLines(),
            this.makeDots(),
        )
        if (this.shuttle) this.group.add(this.shuttle)
    }

    /** near: 0 (아무도 없음) .. 1 (우주선이 와 있음). 부르는 쪽에서 다듬은 값이다. */
    update(delta: number, near: number): void {
        const step = near > 0.5 ? delta / BUILD : -delta / FALL
        this.built.value = MathUtils.clamp(this.built.value + step, 0, 1)
        this.awake.value = near
        this.time.value += delta * PACE
        if (!this.shuttle) return

        const flying = MathUtils.smoothstep(this.built.value, 0.8, 1)
        const angle =
            (this.turn.value + (delta / LAP) * Math.PI * 2) % (Math.PI * 2)
        this.turn.value = angle
        this.flying.value = flying
        this.shuttle.position.set(
            Math.cos(angle) * ORBIT,
            CRUISE + Math.sin(angle * 2) * BOB,
            Math.sin(angle) * ORBIT,
        )
        this.shuttle.rotation.y = -angle
        this.shuttle.scale.setScalar(Math.max(flying * SHUTTLE, 0.001))
    }

    /**
     * 이 단계의 앞머리가 지나간 정도 (0~1).
     * @param at 가운데 0, 가장자리 1. 가운데에서 바깥으로 번진다.
     */
    private sweep([from, to]: Span, at: Value, soft: number): Value {
        const run = this.built
            .sub(from)
            .div(to - from)
            .clamp(0, 1)
        // 움직임을 줄인 화면에서는 번지지 않고 모두 함께 바뀐다.
        if (!PACE) return run
        return run
            .mul(1 + soft)
            .sub(at)
            .div(soft)
            .clamp(0, 1)
    }

    private makeTable(): Mesh {
        const stone = new Facets()
        const sides = 28
        // 반지름, 높이, 밝기. 밑받침은 상판의 그늘에 있어 어둡다.
        const profile = [
            [1.46, 0, 0.75],
            [1.44, 0.12, 0.5],
            [0.74, 0.18, 0.3],
            [0.64, 0.7, 0.3],
            [1.72, 0.88, 0.7],
            [1.9, 0.93, 1.15],
            [1.9, 1.06, 1.1],
            [1.86, 1.1, 1.1],
            [1.72, 1.1, 0.5],
            [1.7, SEA, 0],
        ] as const
        stone.lathe(
            sides,
            profile.length,
            (i, row) => around(i / sides, profile[row][0], profile[row][1]),
            (facing, i, row, paint) => {
                const tone = profile[row][2]
                // 칸마다 조금씩 다른 돌
                shade(paint, STONE_DEEP, STONE, facing, noise(i, 3))
                paint.multiplyScalar(tone)
            },
        )
        const middle = new Vector3(0, SEA, 0)
        for (let i = 0; i < sides; i++) {
            const [here, next] = [i, i + 1].map((n) =>
                around(n / sides, 1.7, SEA),
            )
            stone.facet(here, middle, next, BASIN)
        }
        const painted = vertexColor().rgb as Value
        const table = new Mesh(
            stone.build(),
            new MeshDefaultMaterial({
                colorNode: painted.mul(0.3),
                emissionNode: painted.mul(
                    mix(float(0.2), float(0.3), this.awake),
                ),
                hasLightBounce: false,
                hasFog: false,
            }),
        )
        table.name = "SmallWorldTable"
        table.castShadow = true
        table.receiveShadow = true
        return table
    }

    /** 탁자의 테두리를 두른 가는 빛 */
    private makeStrip(): Mesh {
        const strip = new Facets()
        const sides = 56
        const edge = [
            [1.82, 1.108],
            [1.775, 1.108],
        ] as const
        strip.lathe(sides, edge.length, (i, row) =>
            around(i / sides, edge[row][0], edge[row][1]),
        )
        const mesh = new Mesh(
            strip.build(),
            new MeshDefaultMaterial({
                colorNode: vec3(0),
                emissionNode: uniform(new Color("#b9b2ff")).mul(
                    mix(float(0.4), float(1.1), this.awake),
                ),
                hasCoreShadows: false,
                hasDropShadows: false,
                hasLightBounce: false,
                hasFog: false,
            }),
        )
        mesh.name = "SmallWorldStrip"
        return mesh
    }

    /** 대륙과 산과 나무. 면마다 차례가 있어, 하나씩 채워진다. */
    private makeLand(): Mesh {
        const land = new Facets()
        land.lathe(
            COAST_STEPS,
            CLIFF.length,
            cliffSpot,
            (facing, i, row, paint) => {
                shade(paint, CLIFF_DEEP, STONE, facing, noise(i, row + 11))
                paint.multiplyScalar(0.6 + (row / CLIFF.length) * 0.6)
            },
        )
        const middle = new Vector3(0, LAND, 0)
        const top = CLIFF.length - 1
        for (let i = 0; i < COAST_STEPS; i++) {
            land.facet(cliffSpot(i, top), middle, cliffSpot(i + 1, top), GROUND)
        }

        const paint = new Color()
        for (const [i, peak] of PEAKS.entries()) {
            for (const [a, b, c] of mountainFaces(i)) {
                const facing = facingOf(a, b, c)
                const high = ((a.y + b.y + c.y) / 3 - LAND) / peak[3]
                shade(paint, GROUND, ROCK, facing, noise(a.x, c.z))
                paint.lerp(TIP, MathUtils.smoothstep(high, 0.3, 0.8) * 0.75)
                land.facet(a, b, c, paint)
            }
        }

        const blob = new IcosahedronGeometry(1, 0).getAttribute("position")
        for (const [x, z, size] of TREES) {
            const [foot, ...crown] = treeSpots(x, z, size)
            const thick = 0.028 * size
            land.lathe(
                4,
                2,
                (i, row) =>
                    new Vector3(
                        foot.x + Math.cos((i * Math.PI) / 2) * thick,
                        row ? crown[0].y : foot.y,
                        foot.z + Math.sin((i * Math.PI) / 2) * thick,
                    ),
                (_, __, ___, paint) => paint.copy(TRUNK),
            )
            for (const [n, spot] of crown.entries()) {
                const reach = (n ? 0.1 : 0.165) * size
                const corner = (i: number) =>
                    new Vector3()
                        .fromBufferAttribute(blob, i)
                        .multiplyScalar(reach)
                        .add(spot)
                for (let i = 0; i < blob.count; i += 3) {
                    const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)]
                    // 아래를 보는 면은 어둡게 해야 덩어리가 납작해 보이지 않는다.
                    const up = facingOf(a, b, c).dot(SIDE_LIGHT) * 0.5 + 0.5
                    paint.copy(STONE).lerp(LEAF, 0.25 + up * 0.75)
                    land.facet(a, b, c, paint, 1)
                }
            }
        }

        const painted = vertexColor().rgb as Value
        const fill = attribute("fill", "vec2") as Value
        const filled = varying(this.sweep(FACES, fill.x, 0.25)) as Value
        const lamp = varying(this.sweep(LAMPS, fill.x, 0.6)) as Value
        const leaf = varying(fill.y) as Value
        // 막 채워진 면은 선의 빛을 머금었다가 제 색으로 가라앉는다.
        const fresh = filled
            .oneMinus()
            .pow(2)
            .mul(0.35 * PACE)
        const material = new MeshDefaultMaterial({
            // 필드의 푸른 빛을 덜 받아야 나무가 하늘색으로 보이지 않는다.
            colorNode: painted.mul(mix(float(0.3), float(0.1), leaf)),
            emissionNode: painted
                .mul(
                    mix(
                        vec3(0.42),
                        mix(vec3(0.24, 0.19, 0.42), vec3(1.15), lamp),
                        leaf,
                    ),
                )
                .add(uniform(PALE).mul(fresh)),
            alphaNode: PACE ? step(0.002, filled) : filled,
            alphaTest: 0.01,
            transparent: !PACE,
            hasDropShadows: false,
            hasLightBounce: false,
            hasFog: false,
        })
        const mesh = new Mesh(land.build(), material)
        mesh.name = "SmallWorldLand"
        return mesh
    }

    /** 점을 잇는 선. 굵기를 지키려고 1픽셀짜리 선 대신 카메라를 보는 띠로 그린다. */
    private makeLines(): Mesh {
        const starts: number[] = []
        const ends: number[] = []
        const stays: number[] = []
        // stay: 면이 채워진 뒤에 남는 밝기
        const join = (a: Vector3, b: Vector3, stay: number) => {
            const [from, to] = reachOf(a) < reachOf(b) ? [a, b] : [b, a]
            starts.push(from.x, from.y, from.z, reachOf(from))
            ends.push(to.x, to.y, to.z, reachOf(to))
            stays.push(stay)
        }

        for (const spot of landGrid()) {
            for (const [x, z] of [
                [1, 0],
                [0, 1],
            ]) {
                const next = new Vector3(
                    spot.x + x * GAP,
                    LAND,
                    spot.z + z * GAP,
                )
                if (isOpen(next.x, next.z)) join(spot, next, 0.16)
            }
        }
        const top = CLIFF.length - 1
        for (let i = 0; i < COAST_STEPS; i++) {
            join(cliffSpot(i, top), cliffSpot(i + 1, top), 0.85)
            join(cliffSpot(i, 0), cliffSpot(i + 1, 0), 0.1)
            if (i % 2) continue
            join(cliffSpot(i, top), cliffSpot(i, 2), 0)
            join(cliffSpot(i, 2), cliffSpot(i, 0), 0)
        }
        for (const i of PEAKS.keys()) {
            const { rings, peak } = mountainSpots(i)
            const count = rings[0].length
            for (let n = 0; n < count; n++) {
                const [low, high] = [rings[0][n], rings[1][n]]
                join(low, rings[0][(n + 1) % count], 0)
                join(low, high, 0)
                join(high, rings[1][(n + 1) % count], 0)
                join(high, peak, 0)
            }
        }
        for (const [x, z, size] of TREES) {
            const [foot, crown] = treeSpots(x, z, size)
            join(foot, crown, 0)
        }

        const geometry = new InstancedBufferGeometry()
        geometry.setAttribute(
            "position",
            new BufferAttribute(
                new Float32Array([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0]),
                3,
            ),
        )
        geometry.setIndex([0, 2, 1, 1, 2, 3])
        geometry.instanceCount = stays.length

        const start = perInstance(starts, 4, "vec4")
        const end = perInstance(ends, 4, "vec4")
        const stay = perInstance(stays, 1, "float")
        const along = positionGeometry.x
        const side = positionGeometry.y

        const a = modelViewMatrix.mul(vec4(start.xyz, 1)).xyz
        const b = modelViewMatrix.mul(vec4(end.xyz, 1)).xyz
        const at = mix(a, b, along)
        const across = normalize(cross(b.sub(a), at).add(vec3(0.00001, 0, 0)))
        // 멀어도 끊기지 않게 거리에 따라 폭을 지킨다.
        const half = max(0.012, at.z.negate().mul(0.0009))
        const material = new MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
        })
        material.fog = false
        // 눈 쪽으로 조금 당겨야, 같은 자리의 면에 파묻히지 않는다.
        material.vertexNode = cameraProjectionMatrix.mul(
            vec4(at.add(across.mul(side).mul(half)).mul(0.997), 1),
        )
        const drawn = varying(this.sweep(LINES, start.w, 0.35)) as Value
        const filled = varying(this.sweep(FACES, end.w, 0.25)) as Value
        const left = varying(stay) as Value
        const here = varying(along) as Value
        // 안쪽 끝에서 바깥쪽으로 자라며, 자라는 끝이 가장 밝다.
        const grown = PACE ? step(here, drawn).mul(step(0.002, drawn)) : drawn
        const tip = exp(abs(here.sub(drawn)).mul(-7))
            .mul(drawn.mul(drawn.oneMinus()).mul(4))
            .mul(PACE)
        material.colorNode = uniform(PALE)
            .mul(mix(float(FAINT), float(JOINED), grown).add(tip.mul(0.5)))
            .mul(mix(float(1), left, filled))
        const mesh = new Mesh(geometry, material)
        mesh.name = "SmallWorldLines"
        mesh.frustumCulled = false
        mesh.renderOrder = 3
        return mesh
    }

    /** 바다와 땅의 점, 작은 우주선이 남기는 자취 */
    private makeDots(): Sprite {
        const spots: number[] = []
        const looks: number[] = []
        // stay: 면이 채워진 뒤에 남는 밝기, lag: 우주선 뒤로 처진 정도(자취에만)
        const add = (spot: Vector3, size: number, stay: number, lag = 0) => {
            spots.push(spot.x, spot.y, spot.z, reachOf(spot))
            looks.push(size, stay, spot.x * 1.9 + spot.z * 1.1, lag)
        }
        for (const spot of landGrid()) add(spot, 0.075, 0)
        for (const [x, z] of gridSpots()) {
            const away = Math.hypot(x, z)
            const foot = coast(Math.atan2(z, x)) * SCALE + CLIFF[0][0]
            if (away < foot + 0.03 || away > SEA_EDGE - 0.05) continue
            add(new Vector3(x, SEA + 0.08, z), 0.095, 0.8)
        }
        for (let i = 0; i < COAST_STEPS; i += 2) {
            add(cliffSpot(i, CLIFF.length - 1), 0.085, 0)
        }
        for (const i of PEAKS.keys()) {
            const { rings, peak } = mountainSpots(i)
            for (const [n, spot] of rings[1].entries()) {
                if (n % 2) add(spot, 0.085, 0)
            }
            add(peak, 0.13, 0)
        }
        for (const [x, z, size] of TREES) {
            add(treeSpots(x, z, size)[1], 0.12, 0)
        }
        if (PACE) {
            for (let i = 1; i <= TAIL; i++) {
                add(new Vector3(), 0.15 - (i / TAIL) * 0.08, 0, i / TAIL)
            }
        }

        const spot = perInstance(spots, 4, "vec4")
        const look = perInstance(looks, 4, "vec4")
        const flared = this.sweep(DOTS, spot.w, 0.3)
        const filled = this.sweep(FACES, spot.w, 0.25)
        // 앞머리가 지나는 순간에만 커졌다가 돌아온다.
        const hop = sin(flared.mul(Math.PI)).mul(PACE)
        const swell = sin(this.time.mul(1.1).add(look.z.mul(2)))
        const lag = look.w
        const isTail = step(0.001, lag)
        const angle = this.turn.sub(lag.mul(0.85)).sub(0.12)
        const wake = vec3(
            cos(angle).mul(ORBIT),
            sin(angle.mul(2)).mul(BOB).add(CRUISE),
            sin(angle).mul(ORBIT),
        )
        const rest = spot.xyz.add(
            vec3(0, hop.mul(0.09).add(swell.mul(look.y).mul(0.015)), 0),
        )

        const material = new SpriteNodeMaterial({
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
        })
        material.fog = false
        material.positionNode = mix(rest, wake, isTail)
        material.scaleNode = look.x.mul(hop.mul(0.35).add(1)).mul(1.7)
        const calm = mix(float(0.55), float(1), flared)
            .add(hop.mul(0.8))
            .mul(mix(float(1), look.y.mul(swell.mul(0.18).add(1)), filled))
        const trail = lag.oneMinus().mul(this.flying).mul(0.7)
        const from = uv().sub(0.5).mul(2)
        const away = from.dot(from)
        material.colorNode = uniform(DOT)
            .mul(varying(mix(calm, trail, isTail)))
            .mul(exp(away.mul(-4)).mul(smoothstep(1, 0.6, away)))
            .mul(1.2)
        const dots = new Sprite(material)
        dots.count = looks.length / 4
        dots.name = "SmallWorldDots"
        dots.frustumCulled = false
        dots.renderOrder = 4
        return dots
    }

    /** 삼각 날개의 작은 우주선. +Z로 난다. */
    private makeShuttle(): Mesh {
        const hull = new Facets()
        const nose = new Vector3(0, 0, 0.24)
        const back = new Vector3(0, 0.02, -0.16)
        const ridge = new Vector3(0, 0.075, -0.1)
        const keel = new Vector3(0, -0.045, -0.12)
        const paint = new Color()
        const skin = (a: Vector3, b: Vector3, c: Vector3, tone: Color) => {
            const facing = facingOf(a, b, c)
            paint.copy(tone).multiplyScalar(0.75 + facing.dot(SIDE_LIGHT) * 0.3)
            hull.facet(a, b, c, paint)
        }
        for (const side of [-1, 1]) {
            const wing = new Vector3(0.19 * side, -0.01, -0.17)
            const flank = new Vector3(0.05 * side, 0.01, 0.02)
            const faces = [
                [nose, ridge, flank, TIP],
                [flank, ridge, back, TIP],
                [flank, back, wing, ROCK],
                [nose, flank, keel, STONE_DEEP],
                [flank, wing, keel, STONE_DEEP],
                [wing, back, keel, STONE_DEEP],
            ] as const
            for (const [a, b, c, tone] of faces) {
                if (side > 0) skin(a, c, b, tone)
                else skin(a, b, c, tone)
            }
        }
        const painted = vertexColor().rgb as Value
        const mesh = new Mesh(
            hull.build(),
            new MeshDefaultMaterial({
                colorNode: painted.mul(0.3),
                emissionNode: painted.mul(0.5),
                hasDropShadows: false,
                hasLightBounce: false,
                hasFog: false,
            }),
        )
        mesh.name = "SmallWorldShuttle"
        return mesh
    }
}

/** 면마다 점을 따로 두어 각진 돌로 보이게 하는 모양. 색과 채워지는 차례를 담는다. */
class Facets {
    private readonly spots: number[] = []
    private readonly normals: number[] = []
    private readonly paints: number[] = []
    private readonly fills: number[] = []

    facet(a: Vector3, b: Vector3, c: Vector3, paint: Color, leaf = 0): void {
        const facing = facingOf(a, b, c)
        const middle = new Vector3().add(a).add(b).add(c).divideScalar(3)
        // 차례를 조금 흩어야 동심원이 아니라 조각이 맞춰지는 것처럼 보인다.
        const order = MathUtils.clamp(
            reachOf(middle) + (noise(middle.x * 9, middle.z * 7) - 0.5) * 0.16,
            0,
            1,
        )
        for (const spot of [a, b, c]) {
            this.spots.push(spot.x, spot.y, spot.z)
            this.normals.push(facing.x, facing.y, facing.z)
            this.paints.push(paint.r, paint.g, paint.b)
            this.fills.push(order, leaf)
        }
    }

    /** 단면을 한 바퀴 돌린 모양. 단면은 아래에서 위로(바깥이 앞면) 적는다. */
    lathe(
        sides: number,
        rows: number,
        at: (i: number, row: number) => Vector3,
        dye?: (facing: Vector3, i: number, row: number, paint: Color) => void,
    ): void {
        const paint = new Color()
        for (let i = 0; i < sides; i++) {
            for (let row = 0; row < rows - 1; row++) {
                const [a, b] = [at(i, row), at(i + 1, row)]
                const [c, d] = [at(i, row + 1), at(i + 1, row + 1)]
                for (const [p, q, r] of [
                    [a, c, b],
                    [b, c, d],
                ]) {
                    dye?.(facingOf(p, q, r), i, row, paint)
                    this.facet(p, q, r, paint)
                }
            }
        }
    }

    build(): BufferGeometry {
        const geometry = new BufferGeometry()
        for (const [name, values, size] of [
            ["position", this.spots, 3],
            ["normal", this.normals, 3],
            ["color", this.paints, 3],
            ["fill", this.fills, 2],
        ] as const) {
            geometry.setAttribute(
                name,
                new BufferAttribute(new Float32Array(values), size),
            )
        }
        return geometry
    }
}

/** 가운데 축에서 out만큼 떨어진 자리. turn은 0~1이 한 바퀴다. */
const around = (turn: number, out: number, y: number): Vector3 =>
    new Vector3(
        Math.cos(turn * Math.PI * 2) * out,
        y,
        Math.sin(turn * Math.PI * 2) * out,
    )

const facingOf = (a: Vector3, b: Vector3, c: Vector3): Vector3 =>
    new Vector3()
        .subVectors(b, a)
        .cross(new Vector3().subVectors(c, a))
        .normalize()

/** 위를 보는 면은 밝은 돌, 벽은 어두운 돌로 칠한다. */
function shade(
    paint: Color,
    deep: Color,
    light: Color,
    facing: Vector3,
    seed: number,
): void {
    paint
        .copy(deep)
        .lerp(light, MathUtils.smoothstep(facing.y, 0.1, 0.9))
        .multiplyScalar(0.8 + seed * 0.12 + facing.dot(SIDE_LIGHT) * 0.4)
}

/** 가운데 0, 바다의 끝 1. 점과 선과 면이 이 차례로 나타난다. */
const reachOf = ({ x, z }: Vector3): number =>
    Math.min(Math.hypot(x, z) / SEA_EDGE, 1)

/** 절벽의 한 점. 맨 윗줄은 실제 해안을 그대로 줄인 모양이다. */
function cliffSpot(i: number, row: number): Vector3 {
    const n = i % COAST_STEPS
    const turn = n / COAST_STEPS
    const [out, y] = CLIFF[row]
    const rough = row < CLIFF.length - 1 ? 0.6 + noise(n, row >> 1) * 0.8 : 0
    const away = coast(turn * Math.PI * 2) * SCALE + out * rough
    return around(turn, away, SEA + y)
}

function mountainSpots(i: number): { rings: Vector3[][]; peak: Vector3 } {
    const [x, z, reach, height] = PEAKS[i]
    const count = 7
    const rings = [
        [1, 0],
        [0.52, 0.42],
    ].map(([out, up], row) =>
        Array.from({ length: count }, (_, n) => {
            const angle = ((n + row * 0.3) / count) * Math.PI * 2 + i
            const away = reach * out * (0.82 + noise(n + i * 9, row) * 0.36)
            const lift = up * (0.75 + noise(n + i * 5, row + 4) * 0.55)
            return new Vector3(
                x + Math.cos(angle) * away,
                LAND + height * lift,
                z + Math.sin(angle) * away,
            )
        }),
    )
    return { rings, peak: new Vector3(x, LAND + height, z) }
}

function mountainFaces(i: number): [Vector3, Vector3, Vector3][] {
    const { rings, peak } = mountainSpots(i)
    const [low, high] = rings
    return low.flatMap((a, n): [Vector3, Vector3, Vector3][] => {
        const next = (n + 1) % low.length
        return [
            [a, high[n], low[next]],
            [low[next], high[n], high[next]],
            [high[n], peak, high[next]],
        ]
    })
}

/** 나무의 밑동, 큰 덩어리, 작은 덩어리의 자리 */
const treeSpots = (x: number, z: number, size: number): Vector3[] => [
    new Vector3(x, LAND, z),
    new Vector3(x, LAND + 0.25 * size, z),
    new Vector3(x + 0.16 * size, LAND + 0.17 * size, z + 0.08 * size),
]

/** 탁자를 덮는 격자의 자리 */
function gridSpots(): Spot[] {
    const half = Math.floor(SEA_EDGE / GAP)
    const spots: Spot[] = []
    for (let x = -half; x <= half; x++) {
        for (let z = -half; z <= half; z++) spots.push([x * GAP, z * GAP])
    }
    return spots
}

/** 산에 덮이지 않은 땅인지 */
const isOpen = (x: number, z: number): boolean =>
    Math.hypot(x, z) < coast(Math.atan2(z, x)) * SCALE - 0.03 &&
    PEAKS.every(([px, pz, reach]) => Math.hypot(x - px, z - pz) > reach * 0.9)

const landGrid = (): Vector3[] =>
    gridSpots()
        .filter(([x, z]) => isOpen(x, z))
        .map(([x, z]) => new Vector3(x, LAND, z))

const perInstance = (values: number[], size: number, type: string): Value =>
    instancedBufferAttribute(
        new InstancedBufferAttribute(new Float32Array(values), size),
        type,
    ) as unknown as Value

/** 언제나 같은 값을 내는 0~1의 난수 */
function noise(a: number, b: number): number {
    const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
    return value - Math.floor(value)
}
