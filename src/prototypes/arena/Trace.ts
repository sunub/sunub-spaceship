import {
    cameraPosition,
    max,
    positionWorld,
    type ShaderNodeObject,
    smoothstep,
    texture,
    vec2,
} from "three/tsl"
import {
    DataTexture,
    LinearFilter,
    type Node,
    RGFormat,
    type UniformNode,
} from "three/webgpu"

/** 땅을 위에서 본 그림의 크기. 한 칸이 한 점이고, 원점이 가운데다. */
const SIZE = 216
/** 길에서 이만큼 떨어진 곳까지 적는다. */
const REACH = 4
/** 길을 가리는 것을 비우는 너비. 안쪽은 가장 많이 비고, 바깥쪽은 그대로다. */
const CLEAR = [0.6, 1.9] as const

type Value = ShaderNodeObject<UniformNode<number>>

/** 켜진 길의 어디까지가 보이는지 */
interface Lit {
    passed: Value
    head: Value
    end: Value
    glow: Value
}

/**
 * 길이 지나는 자리를 위에서 본 그림으로 적어 둔다.
 * 길을 가리는 나무가 이 그림을 보고, 길이 비치는 곳만 스스로 비운다.
 */
export class Trace {
    /** 점마다 길과 가까운 정도와, 길을 따라 온 비율 */
    private readonly marks = new Uint8Array(SIZE * SIZE * 2)
    private readonly gaps = new Float32Array(SIZE * SIZE)
    private readonly map = new DataTexture(this.marks, SIZE, SIZE, RGFormat)

    constructor() {
        this.map.minFilter = LinearFilter
        this.map.magFilter = LinearFilter
        this.map.needsUpdate = true
    }

    /** spots에는 같은 간격으로 나눈 자리가 x, y, z, (빈칸)의 순서로 들어 있다. */
    draw(spots: Float32Array): void {
        const marks = this.marks
        const gaps = this.gaps
        marks.fill(0)
        gaps.fill(REACH)
        const count = spots.length / 4
        for (let i = 0; i < count; i++) {
            const x = spots[i * 4] + SIZE / 2 - 0.5
            const z = spots[i * 4 + 2] + SIZE / 2 - 0.5
            // 맨 가장자리는 비워 둔다. 그림 밖까지 번지지 않는다.
            const right = Math.min(Math.floor(x + REACH), SIZE - 2)
            const bottom = Math.min(Math.floor(z + REACH), SIZE - 2)
            for (let v = Math.max(Math.ceil(z - REACH), 1); v <= bottom; v++) {
                for (
                    let u = Math.max(Math.ceil(x - REACH), 1);
                    u <= right;
                    u++
                ) {
                    const n = v * SIZE + u
                    const gap = Math.hypot(u - x, v - z)
                    if (gap >= gaps[n]) continue
                    gaps[n] = gap
                    marks[n * 2] = 255 * (1 - gap / REACH)
                    marks[n * 2 + 1] = (255 * i) / (count - 1)
                }
            }
        }
        this.map.needsUpdate = true
    }

    /** 카메라에서 볼 때 이 점이 높이 level에 켜진 길을 가리는 정도 (0~1) */
    hidden(
        { passed, head, end, glow }: Lit,
        level: number,
    ): ShaderNodeObject<Node> {
        const drop = max(cameraPosition.y.sub(positionWorld.y), 0.5)
        const reach = cameraPosition.y.sub(level).div(drop)
        const from = vec2(cameraPosition.x, cameraPosition.z)
        const spot = vec2(positionWorld.x, positionWorld.z)
            .sub(from)
            .mul(reach)
            .add(from)
        const mark = texture(this.map, spot.div(SIZE).add(0.5))
        const along = mark.g.mul(end)
        return smoothstep(1 - CLEAR[1] / REACH, 1 - CLEAR[0] / REACH, mark.r)
            .mul(smoothstep(passed.sub(1), passed.add(2), along))
            .mul(smoothstep(head, head.sub(3), along))
            .mul(glow)
    }
}
