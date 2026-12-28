import {
    abs,
    attribute,
    cameraPosition,
    exp,
    Fn,
    float,
    max,
    mix,
    output,
    positionWorld,
    type ShaderNodeObject,
    sin,
    smoothstep,
    uniform,
    varying,
    vec4,
    vertexColor,
} from "three/tsl"
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    Group,
    MathUtils,
    Mesh,
    MeshBasicNodeMaterial,
    type Node,
    type NodeMaterial,
    Vector3,
} from "three/webgpu"
import type { FixedNightFog } from "@/Environment/Fog"
import { GridMaterial } from "@/Materials/GridMaterial"
import { MeshDefaultMaterial } from "@/Materials/MeshDefaultMaterial"
import { coast, SEA } from "./land"

type Value = ShaderNodeObject<Node>

/** 지금 바닥의 끝(±50.04, ±49.92)보다 조금 안쪽. 바닥 밑으로 겹쳐 틈을 막는다. */
const HOLE = 49.5
/** 겹친 곳이 깜빡이지 않게 지금 바닥보다 내리는 높이 */
const UNDER = -0.012

/** 해안을 나누는 간격(칸). 상륙하는 남동쪽은 촘촘하고 나머지는 성기다. */
const FINE = 0.85
const ROUGH = 2.6

/**
 * 절벽의 단면: 해안에서 나온 거리, 높이.
 * 가파른 벽과 좁은 턱이 번갈아 나와, 턱만 빛을 받고 벽은 어둡다.
 */
const PROFILE = [
    [0, 0],
    [0.12, -0.3],
    [0.3, -0.95],
    [0.2, -1.5],
    [0.95, -1.75],
    [1.2, -2.4],
    [1.05, -3],
    [1.85, -3.3],
    [2.1, -4],
    [1.95, -4.6],
    [2.8, -4.95],
    [3, SEA - 0.5],
] as const

/** 멀리서도 땅이 어둡게 남도록 걷어 내는 안개의 비율 (절벽, 땅의 가장자리) */
const CLEAR = 0.5
const CLEAR_TOP = 0.4

const STONE = new Color("#77679f")
const STONE_DEEP = new Color("#2c1f55")
/** 빛이 거의 위에서만 오므로, 벽의 방향이 달라 보이게 옆에서 오는 빛을 칠해 둔다. */
const SIDE_LIGHT = new Vector3(0.75, 0.35, -0.55).normalize()
/** 해안선의 빛. 길의 하늘색과 헷갈리지 않게 흰 연보라로 둔다. */
const GLOW = new Color("#c9c4ff")
const PACE = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1

/** 끝없는 바닥 위에 솟은 땅. 지금 바닥의 둘레를 해안까지 넓힌다. */
export class Continent {
    readonly group = new Group()
    /** 해안선이 밝은 정도 (0~1) */
    glow = 0

    private readonly lit = uniform(0)
    private readonly time = uniform(0)

    constructor(private readonly fog: FixedNightFog) {
        this.group.name = "Continent"
        const angles = shoreAngles()
        this.group.add(
            this.makeGround(angles),
            this.makeCliff(angles),
            this.makeLine(),
        )
    }

    update(delta: number): void {
        this.lit.value = this.glow
        this.time.value += delta * PACE
    }

    /** 네모난 바닥과 해안 사이의 땅. 격자가 월드 좌표로 그려져 선이 이어진다. */
    private makeGround(angles: number[]): Mesh {
        const spots: number[] = []
        const index: number[] = []
        for (const [i, angle] of angles.entries()) {
            const x = Math.cos(angle)
            const z = Math.sin(angle)
            const inner = HOLE / Math.max(Math.abs(x), Math.abs(z))
            const outer = coast(angle)
            spots.push(x * inner, UNDER, z * inner, x * outer, UNDER, z * outer)
            const a = i * 2
            const b = ((i + 1) % angles.length) * 2
            index.push(a, b, a + 1, b, b + 1, a + 1)
        }
        const geometry = new BufferGeometry()
        geometry.setAttribute(
            "position",
            new BufferAttribute(new Float32Array(spots), 3),
        )
        geometry.setAttribute(
            "normal",
            new BufferAttribute(
                new Float32Array(spots.length).map((_, i) =>
                    i % 3 === 1 ? 1 : 0,
                ),
                3,
            ),
        )
        geometry.setAttribute(
            "rim",
            new BufferAttribute(
                new Float32Array(angles.length * 2).map((_, i) => i % 2),
                1,
            ),
        )
        geometry.setIndex(index)
        const material = new GridMaterial({
            gridDensity: 1,
            gridThickness: 0.01,
        })
        // 해안 쪽만 안개를 걷고, 지금 바닥과 만나는 곳에서는 똑같이 받는다.
        material.fog = false
        thinFog(
            material,
            varying(attribute("rim", "float") as Value).mul(CLEAR_TOP),
            0,
        )
        const ground = new Mesh(geometry, material)
        ground.name = "ContinentGround"
        ground.receiveShadow = true
        ground.frustumCulled = false
        return ground
    }

    private makeCliff(angles: number[]): Mesh {
        const rows = PROFILE.length
        const points = angles.map((angle, i) =>
            PROFILE.map(([out, y], row) => {
                const deep = row / (rows - 1)
                // 큰 굴곡이 바위 덩어리를, 작은 어긋남이 깨진 면을 만든다.
                const wide =
                    Math.sin(angle * 37 + row * 0.3) * 0.6 +
                    Math.sin(angle * 19 + 1.7) * 0.4
                const ledge =
                    0.55 + noise(i >> 1, Math.floor((row + 2) / 3)) * 0.9
                const away =
                    coast(angle) +
                    out * ledge +
                    wide * deep * 1.1 +
                    (row ? (noise(i, row) - 0.5) * (0.3 + deep * 0.5) : 0)
                const turn =
                    angle +
                    (row ? ((noise(i, row + 31) - 0.5) * 0.8) / away : 0)
                const fall =
                    row && row < rows - 1
                        ? (noise(i, row + 67) - 0.5) * 0.5 +
                          Math.sin(
                              angle * 29 + Math.floor((row + 2) / 3) * 2.1,
                          ) *
                              0.3 *
                              deep
                        : 0
                return new Vector3(
                    Math.cos(turn) * away,
                    y + fall,
                    Math.sin(turn) * away,
                )
            }),
        )

        const spots: number[] = []
        const normals: number[] = []
        const paints: number[] = []
        const side = new Vector3()
        const facing = new Vector3()
        const paint = new Color()
        // 면마다 점을 따로 두어야 돌처럼 각져 보인다.
        const facet = (a: Vector3, b: Vector3, c: Vector3, seed: number) => {
            side.subVectors(b, a)
            facing.subVectors(c, a).cross(side).normalize()
            const y = (a.y + b.y + c.y) / 3
            // 위를 보는 면은 밝은 돌, 벽은 어두운 돌
            paint
                .copy(STONE_DEEP)
                .lerp(STONE, MathUtils.smoothstep(facing.y, 0.15, 0.95))
                .multiplyScalar(
                    0.8 + seed * 0.25 + facing.dot(SIDE_LIGHT) * 0.5,
                )
                .multiplyScalar(MathUtils.mapLinear(y, SEA, 0, 0.25, 1))
            for (const spot of [a, c, b]) {
                spots.push(spot.x, spot.y, spot.z)
                normals.push(facing.x, facing.y, facing.z)
                paints.push(paint.r, paint.g, paint.b)
            }
        }
        for (let i = 0; i < angles.length; i++) {
            const here = points[i]
            const next = points[(i + 1) % angles.length]
            for (let row = 0; row < rows - 1; row++) {
                const seed = noise(i, row + 101)
                const [a, b, c, d] = [
                    here[row],
                    next[row],
                    here[row + 1],
                    next[row + 1],
                ]
                // 대각선의 방향을 섞어 줄무늬가 생기지 않게 한다.
                if (seed > 0.5) {
                    facet(a, c, d, seed)
                    facet(a, d, b, noise(i, row + 151))
                } else {
                    facet(a, c, b, seed)
                    facet(b, c, d, noise(i, row + 151))
                }
            }
        }

        const geometry = new BufferGeometry()
        for (const [name, values] of [
            ["position", spots],
            ["normal", normals],
            ["color", paints],
        ] as const) {
            geometry.setAttribute(
                name,
                new BufferAttribute(new Float32Array(values), 3),
            )
        }
        const stone = vertexColor().rgb as Value
        const lip = smoothstep(-1.3, 0.1, positionWorld.y)
        // 밑으로 갈수록 어두워, 밝은 면이 흩어지지 않고 한 덩어리로 보인다.
        const depth = smoothstep(SEA, 0, positionWorld.y)
            .pow(1.5)
            .mul(0.85)
            .add(0.15)
        const material = new MeshDefaultMaterial({
            colorNode: stone.mul(depth).mul(0.3),
            // 위에서 새어 내린 해안선의 빛
            emissionNode: stone
                .mul(depth)
                .mul(0.35)
                .add(stone.mul(lip.mul(lip)).mul(this.lit).mul(0.5)),
            hasLightBounce: false,
            hasFog: false,
        })
        // 절벽의 밑은 안개를 모두 받아, 땅이 안개에서 솟은 것처럼 보인다.
        const plain = vec4(material.outputNode as Value)
        const away = smoothstep(35, 80, cameraPosition.distance(positionWorld))
        const clear = smoothstep(SEA - 0.2, -2.6, positionWorld.y)
            .mul(CLEAR)
            .mul(mix(float(0.5), float(1), away))
        const misted = this.fog.strength.mix(plain.rgb, this.fog.color)
        material.outputNode = vec4(mix(misted, plain.rgb, clear), plain.a)
        const cliff = new Mesh(geometry, material)
        cliff.name = "ContinentCliff"
        cliff.receiveShadow = true
        cliff.frustumCulled = false
        return cliff
    }

    /** 땅의 가장자리를 따라가는 가는 빛 */
    private makeLine(): Mesh {
        const steps = 720
        const spots: number[] = []
        const outs: number[] = []
        const sides: number[] = []
        const index: number[] = []
        const ahead = new Vector3()
        const spot = (i: number) => {
            const angle = (i / steps) * Math.PI * 2
            const away = coast(angle)
            return new Vector3(
                Math.cos(angle) * away,
                0.03,
                Math.sin(angle) * away,
            )
        }
        for (let i = 0; i <= steps; i++) {
            const at = spot(i)
            ahead.subVectors(spot(i + 1), spot(i - 1)).normalize()
            for (const side of [-1, 1]) {
                spots.push(at.x, at.y, at.z)
                // 모서리에 비스듬히 걸쳐, 위에서도 옆에서도 보인다.
                outs.push(ahead.z, -0.8, -ahead.x)
                sides.push(side)
            }
            if (i === steps) continue
            const n = i * 2
            index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3)
        }
        const geometry = new BufferGeometry()
        geometry.setAttribute(
            "position",
            new BufferAttribute(new Float32Array(spots), 3),
        )
        geometry.setAttribute(
            "outward",
            new BufferAttribute(new Float32Array(outs), 3),
        )
        geometry.setAttribute(
            "side",
            new BufferAttribute(new Float32Array(sides), 1),
        )
        geometry.setIndex(index)

        const at = attribute("position", "vec3") as Value
        const side = attribute("side", "float") as Value
        const away = cameraPosition.distance(at)
        // 멀리서도 끊기지 않게, 거리에 따라 폭을 넓힌다.
        const half = max(0.5, away.mul(0.012))
        const material = new MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
            blending: AdditiveBlending,
        })
        material.fog = false
        material.positionNode = at.add(
            (attribute("outward", "vec3") as Value).mul(side).mul(half),
        )
        const off = abs(side)
        const thread = exp(off.mul(-15))
        const halo = exp(off.mul(off).mul(-7)).mul(0.1)
        const wave = sin(
            positionWorld.x
                .mul(0.21)
                .sub(positionWorld.z.mul(0.17))
                .add(this.time.mul(0.7)),
        )
            .mul(0.14)
            .add(0.86)
        const haze = varying(smoothstep(190, 60, away)) as Value
        material.colorNode = uniform(GLOW)
            .mul(thread.add(halo))
            .mul(wave)
            .mul(haze)
            .mul(this.lit)
            .mul(1.1)
        const line = new Mesh(geometry, material)
        line.name = "ContinentLine"
        line.frustumCulled = false
        line.renderOrder = 2
        return line
    }
}

/**
 * 장면의 안개를 일부만 받게 한다.
 * 안개는 50칸에서 모두 배경색이 되어, 그대로 두면 다가가는 동안 땅이 보이지 않는다.
 * 가까이에서는 필드의 다른 물건과 어울리도록 near만큼만 걷는다.
 */
function thinFog(material: NodeMaterial, clear: Value, near: number): void {
    const plain = (material.outputNode ?? output) as Value
    material.outputNode = Fn((builder: any) => {
        const color = vec4(plain).toVar()
        const { fogNode } = builder
        if (!fogNode) return color
        // 장면의 안개는 output에 담긴 색에 섞인다.
        output.assign(color)
        const far = smoothstep(35, 80, cameraPosition.distance(positionWorld))
        return mix(
            vec4(fogNode),
            color,
            clear.mul(mix(float(near), float(1), far)),
        )
    })()
}

/** 해안을 도는 각도. 한 바퀴를 거의 같은 길이로 나누되 조금씩 어긋난다. */
function shoreAngles(): number[] {
    const angles: number[] = []
    let angle = -Math.PI / 6
    const end = angle + Math.PI * 2
    while (angle < end) {
        angles.push(angle)
        const near = angle < (Math.PI * 2) / 3
        const jitter = 0.65 + noise(angles.length, 7) * 0.7
        angle += ((near ? FINE : ROUGH) * jitter) / coast(angle)
    }
    // 처음과 마지막 칸이 너무 좁으면 돌이 뾰족해진다.
    if (end - (angles.at(-1) ?? end) < 0.008) angles.pop()
    return angles
}

/** 언제나 같은 값을 내는 0~1의 난수 */
function noise(a: number, b: number): number {
    const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
    return value - Math.floor(value)
}
