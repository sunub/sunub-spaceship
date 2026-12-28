import { attribute, color, exp, smoothstep, uniform } from "three/tsl"
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    Group,
    Mesh,
    MeshBasicNodeMaterial,
} from "three/webgpu"
import { ground } from "./land"
import { PATH } from "./looks"
import { LIFT, PACE } from "./PathLight"

/** 고리가 한 번 열리고 사라지기까지의 시간(초) */
const TIME = 1.2
/** 고리의 부드러운 가장자리가 잘리지 않도록 바깥에 두는 여백 */
const EDGE = 1.6
const AROUND = 96
const ACROSS = 14

/** 바닥에서 한 번 퍼지고 사라지는 고리. 길이 끝나고 장소가 신호를 이어받는다. */
export class Pulse {
    readonly group = new Group()

    private readonly radius = uniform(1)
    private readonly light = uniform(0)
    private readonly geometry = new BufferGeometry()
    private readonly spots = new BufferAttribute(
        new Float32Array((ACROSS + 1) * (AROUND + 1) * 3),
        3,
    )
    /** 가운데에서 잰 거리. WGSL이 쓰는 말이라 from으로는 부를 수 없다. */
    private readonly reaches = new BufferAttribute(
        new Float32Array((ACROSS + 1) * (AROUND + 1)),
        1,
    )
    private full = 1
    private time = TIME

    constructor() {
        this.group.name = "Pulse"
        this.group.add(this.makeRing())
        this.group.visible = false
    }

    /** wait는 길의 남은 빛이 들어가기를 기다리는 시간(초)이다. */
    play(x: number, z: number, radius: number, wait = 0): void {
        this.full = radius
        this.time = -wait
        this.light.value = 0
        // 비탈에서 묻히지 않도록 꼭짓점마다 바닥의 높이를 잰다.
        for (let i = 0; i <= ACROSS; i++) {
            const reach = (i / ACROSS) * (radius + EDGE)
            for (let j = 0; j <= AROUND; j++) {
                const n = i * (AROUND + 1) + j
                const angle = (j / AROUND) * Math.PI * 2
                const px = x + Math.cos(angle) * reach
                const pz = z + Math.sin(angle) * reach
                this.spots.setXYZ(n, px, ground(px, pz) + LIFT, pz)
                this.reaches.setX(n, reach)
            }
        }
        this.spots.needsUpdate = true
        this.reaches.needsUpdate = true
        this.group.visible = true
    }

    update(delta: number): void {
        if (!this.group.visible) return
        this.time += delta
        const t = Math.max(this.time / TIME, 0)
        if (t >= 1) {
            this.group.visible = false
            this.light.value = 0
            return
        }
        // 움직임을 줄인 화면에서는 다 열린 고리가 켜졌다 꺼지기만 한다.
        this.radius.value = this.full * (PACE ? 1 - (1 - t) ** 3 : 1)
        this.light.value = Math.min(t * 8, 1) * (1 - t) ** 1.2
    }

    private makeRing(): Mesh {
        const index: number[] = []
        for (let i = 0; i < ACROSS; i++) {
            for (let j = 0; j < AROUND; j++) {
                const n = i * (AROUND + 1) + j
                const m = n + AROUND + 1
                index.push(n, n + 1, m, m, n + 1, m + 1)
            }
        }
        this.geometry.setAttribute("position", this.spots)
        this.geometry.setAttribute("reach", this.reaches)
        this.geometry.setIndex(index)

        const off = attribute("reach", "float").sub(this.radius)
        const line = exp(off.mul(off).mul(-26))
        // 고리 안쪽으로 옅게 남는 빛
        const wake = exp(off.mul(0.55)).mul(smoothstep(0.4, -0.4, off))
        const material = new MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
            blending: AdditiveBlending,
        })
        material.fog = false
        material.colorNode = color(PATH.core)
            .mul(line.mul(1.1).add(wake.mul(0.12)))
            .mul(this.light)
        const ring = new Mesh(this.geometry, material)
        ring.frustumCulled = false
        ring.renderOrder = 989
        return ring
    }
}
