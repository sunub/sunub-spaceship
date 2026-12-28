import {
    attribute,
    color,
    cos,
    exp,
    float,
    floor,
    fract,
    frontFacing,
    mix,
    modelWorldMatrix,
    positionGeometry,
    type ShaderNodeObject,
    select,
    sin,
    smoothstep,
    step,
    uniform,
    uniformArray,
    uv,
    varying,
    vec3,
    vec4,
    vertexColor,
} from "three/tsl"
import {
    BufferGeometry,
    Color,
    DoubleSide,
    Float32BufferAttribute,
    Group,
    MathUtils,
    Matrix4,
    Mesh,
    type Node,
    Sphere,
    type UniformNode,
    Vector3,
    Vector4,
} from "three/webgpu"
import { MeshDefaultMaterial } from "@/Materials/MeshDefaultMaterial"

type Value = ShaderNodeObject<Node>
type Amount = ShaderNodeObject<UniformNode<number>>

/** 책이 놓인 높이와, 읽는 사람(+z) 쪽으로 기운 각도 */
const HEIGHT = 1.72
const TILT = 0.5
/** 한 쪽의 너비와 길이 */
const WIDE = 1.5
const TALL = 1.98
/** 표지의 절반 크기 */
const COVER = [1.6, 1.07] as const

/** 도착하면 한꺼번에 넘어가는 장 수와, 그 사이의 간격(초) */
const FLURRY = 4
const GAP = 0.2
/** 한 장이 넘어가는 시간, 두 쪽에 글이 써지는 시간, 다 쓰고 쉬는 시간(초) */
const TURN = 1.05
const WRITE = 4.6
const HOLD = 1.3
/** 이만큼 다가오면 깨어나고, 이만큼 멀어지면 쉰다. 경계에서 떨리지 않는다. */
const WAKE = 0.6
const SLEEP = 0.25
/** 넘기는 동안 종이 끝이 먼저 들리고 늦게 앉는 정도. 0.15를 넘으면 접힌다. */
const LEAD = 0.12
/** 한 쪽에 들어가는 줄 수. 멀리서 줄 하나가 3픽셀쯤 된다. */
const ROWS = 6
/** 왼쪽 위의 그림이 차지하는 줄 수 */
const PICTURE = 3

const STONE = "#8a7fd0"
const PALE = "#a59be6"
const DEEP = "#4b3f8f"
const BOARD = "#8450c4"
const EDGE = "#c79a62"
const RIBBON = "#ff6f7d"
/** 이 색을 칠한 면은 돌이 아니라 빛줄이 된다. */
const LIGHT = "#b9b2ff"
/** 스스로 빛나는 정도. 책갈피는 그늘에 걸려도 빨간색으로 보일 만큼만 빛난다. */
const SHINE: Record<string, number> = { [LIGHT]: 1, [RIBBON]: 0.3 }

/** 움직임 줄이기를 켠 사람에게는 책장이 넘어가지 않고 밝기만 바뀐다. */
const STILL = matchMedia("(prefers-reduced-motion: reduce)").matches

/** 종이 더미의 단면. 책등에서 솟았다가 바깥으로 갈수록 낮아진다. */
const ACROSS = [0, 0.06, 0.14, 0.24, 0.36, 0.5, 0.68, 0.88, 1.08, 1.29, WIDE]
const TOP = 0.42
function rise(x: number): number {
    if (x < TOP) return 0.06 + 0.4 * Math.sin((x / TOP) * Math.PI * 0.5)
    const out = (x - TOP) / (WIDE - TOP)
    return 0.15 + 0.155 * (1 + Math.cos(out * Math.PI))
}

/** 책 기준의 자리를 받침대 기준으로 옮긴다. */
const onDesk = new Matrix4()
    .makeRotationX(TILT)
    .setPosition(new Vector3(0, HEIGHT, 0))

/** 모서리를 자른 네모. 위에서 볼 때 시계 반대 방향이다. */
function ring(
    x: number,
    z: number,
    cut: number,
    y: number,
    at = 0,
    tilted = false,
): Vector3[] {
    const points = [
        [x, z - cut],
        [x, cut - z],
        [x - cut, -z],
        [cut - x, -z],
        [-x, cut - z],
        [-x, z - cut],
        [cut - x, z],
        [x - cut, z],
    ].map(([px, pz]) => new Vector3(px, y, pz + at))
    if (tilted) for (const point of points) point.applyMatrix4(onDesk)
    return points
}

/** 고른 팔각형 */
const round = (radius: number, y: number) =>
    ring(radius, radius, radius * 0.586, y)

/** 색을 칠한 면을 모아 하나의 도형으로 만든다. */
class Shape {
    private readonly spots: number[] = []
    private readonly paints: number[] = []
    private readonly lights: number[] = []
    private readonly tint = new Color()

    face(paint: string, ...points: Vector3[]): void {
        this.tint.set(paint)
        for (let i = 1; i < points.length - 1; i++) {
            for (const point of [points[0], points[i], points[i + 1]]) {
                this.spots.push(point.x, point.y, point.z)
                this.paints.push(this.tint.r, this.tint.g, this.tint.b)
                this.lights.push(SHINE[paint] ?? 0)
            }
        }
    }

    /** 고리를 아래에서 위로 잇고 양 끝을 덮는다. 색은 띠마다 하나씩이다. */
    loft(rings: Vector3[][], paints: string[]): void {
        this.face(paints[0], ...[...rings[0]].reverse())
        for (let i = 0; i < rings.length - 1; i++) {
            const low = rings[i]
            const high = rings[i + 1]
            for (let a = 0; a < low.length; a++) {
                const b = (a + 1) % low.length
                this.face(paints[i], low[a], low[b], high[b], high[a])
            }
        }
        this.face(paints[rings.length - 1], ...rings[rings.length - 1])
    }

    build(): BufferGeometry {
        const geometry = new BufferGeometry()
        const add = (name: string, values: number[], size: number) =>
            geometry.setAttribute(
                name,
                new Float32BufferAttribute(values, size),
            )
        add("position", this.spots, 3)
        add("color", this.paints, 3)
        add("light", this.lights, 1)
        // 꼭짓점을 나누어 쓰지 않으므로 면마다 각진 음영이 된다.
        geometry.computeVertexNormals()
        return geometry
    }
}

/** 받침대와 표지, 종이 더미의 옆면. 그리기 한 번에 모두 나온다. */
function standShape(): BufferGeometry {
    const shape = new Shape()
    shape.loft(
        [round(1.5, 0), round(1.5, 0.15), round(1.4, 0.24)],
        [DEEP, PALE, STONE],
    )
    // 빛줄은 비스듬히 눕혀야 높은 카메라에서 어느 쪽이든 끊기지 않는다.
    shape.loft(
        [
            round(1.15, 0.24),
            round(1.1, 0.29),
            round(1.1, 0.42),
            round(1.02, 0.5),
        ],
        [LIGHT, STONE, PALE, STONE],
    )
    shape.loft(
        [
            ring(0.6, 0.46, 0.16, 0.5),
            ring(0.44, 0.34, 0.12, 0.78),
            ring(0.44, 0.34, 0.12, 1.02),
            ring(0.86, 0.56, 0.16, -0.28, 0, true),
        ],
        [STONE, DEEP, STONE, DEEP],
    )
    // 책을 받치는 판과, 책이 미끄러지지 않게 막는 앞턱
    shape.loft(
        [
            ring(1.16, 0.8, 0.2, -0.3, 0, true),
            ring(1.34, 0.96, 0.2, -0.2, 0, true),
            ring(1.34, 0.96, 0.2, -0.08, 0, true),
        ],
        [DEEP, STONE, STONE],
    )
    shape.loft(
        [
            ring(1.12, 0.1, 0.05, -0.26, 1.19, true),
            ring(1.12, 0.1, 0.05, 0.08, 1.19, true),
            ring(1.07, 0.05, 0.03, 0.13, 1.19, true),
        ],
        [STONE, PALE, PALE],
    )
    shape.loft(
        [
            ring(COVER[0], COVER[1], 0.09, -0.08, 0, true),
            ring(COVER[0], COVER[1], 0.09, -0.02, 0, true),
            ring(COVER[0] - 0.03, COVER[1] - 0.03, 0.08, 0, 0, true),
        ],
        [BOARD, BOARD, BOARD],
    )

    const on = (x: number, y: number, z: number) =>
        new Vector3(x, y, z).applyMatrix4(onDesk)
    const end = TALL / 2
    for (const side of [1, -1]) {
        for (let i = 0; i < ACROSS.length - 1; i++) {
            const [a, b] = side > 0 ? [i, i + 1] : [i + 1, i]
            const xa = ACROSS[a] * side
            const xb = ACROSS[b] * side
            const ya = rise(ACROSS[a])
            const yb = rise(ACROSS[b])
            shape.face(
                EDGE,
                on(xa, 0, end),
                on(xb, 0, end),
                on(xb, yb, end),
                on(xa, ya, end),
            )
            shape.face(
                EDGE,
                on(xb, 0, -end),
                on(xa, 0, -end),
                on(xa, ya, -end),
                on(xb, yb, -end),
            )
        }
        const x = WIDE * side
        const y = rise(WIDE)
        shape.face(
            EDGE,
            on(x, 0, end * side),
            on(x, 0, -end * side),
            on(x, y, -end * side),
            on(x, y, end * side),
        )
    }

    // 책갈피는 책등 아래로 나와 앞턱을 타고 늘어진다.
    const path = [
        [0.09, end - 0.02],
        [0.16, 1.2],
        [0.1, 1.32],
        [-0.36, 1.36],
    ]
    for (let i = 0; i < path.length - 1; i++) {
        const [ya, za] = path[i]
        const [yb, zb] = path[i + 1]
        shape.face(
            RIBBON,
            on(-0.09, ya, za),
            on(-0.09, yb, zb),
            on(0.09, yb, zb),
            on(0.09, ya, za),
        )
    }
    return shape.build()
}

/**
 * 오른쪽에 놓인 종이들. 책등(x = 0)을 축으로 셰이더가 넘긴다.
 * 양쪽 맨 위의 두 장도 같은 식으로 놓아, 넘어온 장과 자리가 꼭 맞는다.
 */
function sheetShape(sheets: number): BufferGeometry {
    const spots: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const owns: number[] = []
    const index: number[] = []
    const lines = 3
    for (let sheet = 0; sheet < sheets; sheet++) {
        // 움직이는 장은 붙박이 두 장보다 살짝 떠 있어야 겹쳐 깜빡이지 않는다.
        const lift = sheet < 2 ? 0.004 : 0.018
        const from = spots.length / 3
        for (const x of ACROSS) {
            const slope = (rise(x + 0.01) - rise(Math.max(x - 0.01, 0))) / 0.02
            const size = Math.hypot(slope, 1)
            for (let j = 0; j < lines; j++) {
                const down = j / (lines - 1)
                spots.push(x, rise(x) + lift, (down - 0.5) * TALL)
                normals.push(-slope / size, 1 / size, 0)
                uvs.push(x / WIDE, down)
                owns.push(sheet)
            }
        }
        for (let i = 0; i < ACROSS.length - 1; i++) {
            for (let j = 0; j < lines - 1; j++) {
                const a = from + i * lines + j
                const b = a + lines
                index.push(a, a + 1, b, b, a + 1, b + 1)
            }
        }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute("position", new Float32BufferAttribute(spots, 3))
    geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3))
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2))
    geometry.setAttribute("sheet", new Float32BufferAttribute(owns, 1))
    geometry.setIndex(index)
    // 넘어가는 자리까지 담는 크기. 도형만 보고 재면 오른쪽 절반뿐이다.
    geometry.boundingSphere = new Sphere(new Vector3(), 2)
    return geometry
}

/** 돌은 경기장과 같은 빛을 받고, 빛줄은 다가오면 밝아진다. */
function standLook(near: Amount): MeshDefaultMaterial {
    const paint = vertexColor().rgb
    const light = attribute("light", "float") as Value
    return new MeshDefaultMaterial({
        colorNode: paint.mul(0.3).mul(light.oneMinus()),
        emissionNode: paint.mul(
            mix(
                mix(float(0.2), float(0.3), near),
                mix(float(0.4), float(1.15), near),
                light,
            ),
        ),
        hasLightBounce: false,
        hasFog: false,
    })
}

/**
 * 종이와 글.
 * 장마다 x: 넘어간 정도(음수면 없음), y와 z: 앞면과 뒷면에 써진 정도,
 * w: 앞면의 쪽 번호(음수면 빈 종이).
 */
function paperLook(near: Amount, sheets: Vector4[]): MeshDefaultMaterial {
    const own = attribute("sheet", "float") as Value
    const state = uniformArray(sheets, "vec4").element(own.toInt()) as Value
    const across = uv().x
    const down = uv().y

    const turn = state.x
        .add(
            across
                .mul(across)
                .mul(sin(state.x.mul(Math.PI * 2)))
                .mul(LEAD),
        )
        .mul(Math.PI)
    const c = cos(turn)
    const s = sin(turn)
    // 책등을 넘는 동안 종이의 휜 쪽이 반대로 뒤집힌다.
    const bend = positionGeometry.y.mul(c)
    const spot = vec3(
        positionGeometry.x.mul(c).sub(bend.mul(s)),
        positionGeometry.x.mul(s).add(bend.mul(c)),
        positionGeometry.z,
    ).mul(step(0, state.x))
    const lean = attribute("normal", "vec3") as Value
    const facing = vec3(
        lean.x.mul(c).mul(c).sub(lean.y.mul(s)),
        lean.x.mul(c).mul(s).add(lean.y.mul(c)),
        0,
    )

    const now = varying(state)
    const front = select(frontFacing, float(1), float(0))
    const page = now.w.add(front.oneMinus())
    const written = mix(now.z, now.y, front)

    // 왼쪽(뒷면)은 바깥에서, 오른쪽(앞면)은 책등에서 글이 시작된다.
    const reading = mix(across.oneMinus(), across, front)
        .sub(mix(float(0.1), float(0.2), front))
        .div(0.7)
    const rows = down.sub(0.12).div(0.76).mul(ROWS)
    const row = floor(rows)
    const dice = fract(sin(row.mul(12.9).add(page.mul(4.7))).mul(437.5))
    const ends = mix(float(0.62), float(1), dice)
    const off = fract(rows).sub(0.5).abs()
    // 왼쪽 위에는 줄 대신 그림이 놓여, 멀리서도 글 한 편으로 보인다.
    const framed = front.oneMinus().mul(step(rows, PICTURE - 0.2))
    const inside = step(0, reading)
        .mul(step(0, rows))
        .mul(step(rows, ROWS))
        .mul(step(0, page))
    const line = inside.mul(step(reading, ends)).mul(framed.oneMinus())
    const stroke = smoothstep(0.24, 0.16, off).mul(line)
    const groove = smoothstep(0.4, 0.3, off).mul(line)
    const picture = inside.mul(step(reading, 1)).mul(framed)
    const past = mix(
        written.mul(ROWS).sub(row),
        written.mul(ROWS / PICTURE),
        framed,
    ).sub(reading)
    const lit = smoothstep(0, 0.05, past)
    const tip = exp(past.max(0).mul(-7)).mul(lit)

    // 책등 쪽의 그늘. 멀리서 두 쪽이 갈라져 보이게 하는 가장 큰 단서다.
    const gutter = mix(float(0.35), float(1), smoothstep(0, 0.26, across))
    const paper = gutter
        .mul(mix(stroke, groove, lit).mul(-0.5).add(1))
        .mul(picture.mul(mix(float(-0.25), float(-0.8), lit)).add(1))
    const ink = color("#e4deff").mul(stroke).mul(1.15)
    const sky = mix(
        color("#ff9db4"),
        color("#7f6bff"),
        rows.div(-PICTURE).add(1),
    )
        .mul(picture)
        .mul(0.6)
    const glow = ink
        .add(sky)
        .mul(lit)
        .mul(tip.mul(0.25).add(1))
        .mul(mix(float(0.2), float(1), near))

    const material = new MeshDefaultMaterial({
        colorNode: vec3(0.3, 0.17, 0.045).mul(paper),
        normalNode: varying(
            modelWorldMatrix.mul(vec4(facing, 0)).xyz,
        ).normalize() as Value,
        emissionNode: vec3(1, 0.72, 0.46)
            .mul(mix(float(0.13), float(0.43), near))
            .mul(paper)
            .add(glow),
        hasLightBounce: false,
        hasFog: false,
        side: DoubleSide,
        shadowSide: DoubleSide,
    })
    material.positionNode = spot
    // 놓여 있는 장이 그림자를 내면 제 몸에 얼룩이 진다. 떠 있는 장만 낸다.
    const aloft = step(0.08, state.x).mul(step(state.x, 0.94))
    material.castShadowPositionNode = spot.sub(vec3(0, 0.05, 0)).mul(aloft)
    return material
}

/** 낮은 돌 받침대 위에 펼쳐진 책. 누가 오면 책장이 넘어가고 글이 써진다. */
export class Book {
    readonly group = new Group()

    private readonly near = uniform(0)
    /** 왼쪽 맨 위, 오른쪽 맨 위, 그리고 차례로 돌려 쓰는 움직이는 장 */
    private readonly left = new Vector4(1, 0, 1, 0)
    /** 들린 장 밑으로 가장자리만 보이는 종이라, 글이 있으면 얼룩으로 보인다. */
    private readonly right = new Vector4(0, 0, 0, -9)
    private readonly leaves: Vector4[] = []
    /** 장마다 넘어가기 시작한 뒤 지난 시간과, 그때 들려 있던 정도 */
    private readonly since: number[] = []
    private readonly from: number[] = []
    /** 오른쪽 맨 위에서 다음 차례를 기다리는 장 */
    private next = 0
    private spread = 0
    private time = 0
    private awake = false
    private queue = 0
    private wait = 0
    private written = 1
    private hold = 0

    constructor() {
        this.group.name = "Book"
        for (let i = 0; i <= FLURRY; i++) {
            this.leaves.push(new Vector4(-1, 0, 0, 0))
            this.since.push(-1)
            this.from.push(0)
        }
        this.open()
        // 처음에도 읽던 책처럼 두 쪽 모두 글이 차 있다.
        this.left.w = -1
        this.leaves[0].y = 1

        const stand = new Mesh(standShape(), standLook(this.near))
        const sheets = [this.left, this.right, ...this.leaves]
        const paper = new Mesh(
            sheetShape(sheets.length),
            paperLook(this.near, sheets),
        )
        paper.position.y = HEIGHT
        paper.rotation.x = TILT
        for (const mesh of [stand, paper]) {
            mesh.castShadow = true
            mesh.receiveShadow = true
            this.group.add(mesh)
        }
    }

    /** near: 0(아무도 없음)에서 1(우주선이 와 있음) */
    update(delta: number, near: number): void {
        this.near.value = near
        if (STILL) return
        // 탭을 오래 떠났다 돌아와도 책장이 한꺼번에 건너뛰지 않는다.
        const pace = Math.min(delta, 0.1)
        this.time += pace

        const awake = near > (this.awake ? SLEEP : WAKE)
        if (awake && !this.awake) {
            this.queue = FLURRY
            this.wait = 0
        }
        this.awake = awake

        const flying = this.fly(pace)
        this.wait -= pace
        const after = (this.next + 1) % this.leaves.length
        if (this.queue > 0) {
            if (this.wait > 0 || this.since[after] >= 0) return
            this.turn(after)
            this.queue--
            this.wait += GAP
        } else if (awake && !flying) {
            this.write(pace)
        }
    }

    /** 넘어가는 장을 움직이고, 아직 떠 있는 장이 있는지 알린다. */
    private fly(delta: number): boolean {
        let flying = false
        for (let i = 0; i < this.leaves.length; i++) {
            const leaf = this.leaves[i]
            if (i === this.next) {
                // 기다리는 장은 끝이 살짝 들려 숨을 쉰다.
                const breath = 0.032 + Math.sin(this.time * 1.3) * 0.018
                leaf.x = MathUtils.damp(leaf.x, breath, 2.5, delta)
                continue
            }
            if (this.since[i] < 0) continue
            this.since[i] += delta
            const t = Math.min(this.since[i] / TURN, 1)
            leaf.x = MathUtils.lerp(this.from[i], 1, t * t * (3 - 2 * t))
            if (t < 1) {
                flying = true
                continue
            }
            // 내려앉은 장은 왼쪽 맨 위의 장이 이어받고, 다음 차례까지 숨는다.
            this.left.z = leaf.z
            this.left.w = leaf.w
            leaf.x = -1
            this.since[i] = -1
        }
        return flying
    }

    private turn(after: number): void {
        this.since[this.next] = 0
        this.from[this.next] = this.leaves[this.next].x
        this.next = after
        this.spread = (this.spread + 1) % 40
        this.open()
    }

    /** 새로 펼친 자리에 아직 쓰지 않은 두 쪽을 둔다. */
    private open(): void {
        this.leaves[this.next].set(0, 0, 0, this.spread * 2 + 1)
        this.written = 0
        this.hold = 0
    }

    /** 왼쪽을 다 쓰면 오른쪽으로 넘어가고, 다 쓰면 잠시 뒤 한 장을 넘긴다. */
    private write(delta: number): void {
        this.written = Math.min(this.written + delta / WRITE, 1)
        this.left.z = Math.min(this.written * 2, 1)
        this.leaves[this.next].y = Math.max(this.written * 2 - 1, 0)
        if (this.written < 1) return
        this.hold += delta
        if (this.hold > HOLD) this.queue = 1
    }
}
