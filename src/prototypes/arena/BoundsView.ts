import type { Collider, RigidBody, World } from "@dimforge/rapier3d-compat"
import { positionWorld, smoothstep, uniform } from "three/tsl"
import {
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    EdgesGeometry,
    Group,
    LineBasicNodeMaterial,
    LineSegments,
    Vector3,
} from "three/webgpu"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import type { Bounds } from "./bounds"

/** 물체, 우주선 몸통, 앞을 살피는 상자의 색 */
const WALL = 0xffa63d
const BODY = 0x6dff9c
const CLEAR = 0x7fd0ff
const STOPPED = 0xff4d5e
/** 우주선에서 이만큼 떨어진 곳까지만 그린다. 다 그리면 땅이 보이지 않는다. */
const SEEN = [13, 19] as const
/** 앞 물체까지의 거리를 재는 한계 */
const FAR = 10
/** 산과 나무, 건물에만 닿는 묶음 */
const WALLS = (0x0001 << 16) | 0x0002

/**
 * 물리 엔진이 실제로 쓰는 모양을 선으로 그린다. 값을 맞춰 볼 때만 쓴다.
 * 물체와 몸통은 엔진이 내주는 선을 그대로 써서, 보이는 모양과 어긋난 곳이 드러난다.
 */
export class BoundsView {
    readonly group = new Group()
    /** 뱃머리에서 앞 물체까지 남은 거리. 멀면 10이다. */
    ahead = FAR
    /** 앞을 살피는 상자에 무언가 걸려 멈춘 상태 */
    stopped = false
    private readonly seat = uniform(new Vector3())
    private readonly walls = lines(WALL)
    private readonly body = lines(BODY)
    private readonly front = lines(CLEAR)

    constructor(
        private readonly physics: IPhysicsService,
        private readonly engine: World,
        private readonly ship: RigidBody,
        private readonly bounds: Bounds,
    ) {
        const { walls, body, front } = this
        this.group.name = "BoundsView"
        this.group.add(walls, body, front)
        const away = positionWorld.xz.distance(this.seat.xz)
        walls.material.opacityNode = smoothstep(...SEEN, away)
            .oneMinus()
            .mul(0.6)
        this.rebuild()
        // 점이 하나도 없이 처음 그려지면, 나중에 점을 넣어도 보이지 않는다.
        this.update()
    }

    /** 범위를 바꾼 뒤에 부른다. 움직이지 않는 것은 이때만 다시 그린다. */
    rebuild(): void {
        const { QueryFilterFlags } = this.physics.rapier
        const solid = (item: Collider) =>
            item.isEnabled() && item.collisionGroups() >>> 16 === 0x0002
        const { vertices } = this.engine.debugRender(
            QueryFilterFlags.EXCLUDE_DYNAMIC,
            solid,
        )
        draw(this.walls, vertices)
        const { x, y, z } = this.bounds.front
        const box = new BoxGeometry(x * 2, y * 2, z * 2)
        this.front.geometry.dispose()
        this.front.geometry = new EdgesGeometry(box)
        box.dispose()
    }

    update(): void {
        const { x, y, z } = this.ship.translation()
        const seat = this.seat.value.set(x, y, z)
        const { front } = this
        const { forward, up } = this.bounds.front
        front.quaternion.copy(this.ship.rotation())
        front.position.set(forward, up, 0).applyQuaternion(front.quaternion)
        front.position.add(seat)
        this.stopped = this.bounds.stopped
        front.material.color.set(this.stopped ? STOPPED : CLEAR)
        this.measure(seat)
        if (!this.group.visible) return
        const { QueryFilterFlags } = this.physics.rapier
        const { vertices } = this.engine.debugRender(
            QueryFilterFlags.EXCLUDE_FIXED,
        )
        draw(this.body, vertices)
    }

    private measure(seat: Vector3): void {
        const { Ray } = this.physics.rapier
        const nose = this.bounds.drawn.x
        const way = new Vector3(1, 0, 0).applyQuaternion(this.front.quaternion)
        const { y, z, up } = this.bounds.front
        this.ahead = FAR
        for (const side of [-1, 0, 1]) {
            for (const high of [-0.8, 0.8]) {
                const from = {
                    x: seat.x - way.z * z * side,
                    y: seat.y + up + y * high,
                    z: seat.z + way.x * z * side,
                }
                const hit = this.engine.castRay(
                    new Ray(from, way),
                    nose + FAR,
                    false,
                    undefined,
                    WALLS,
                    undefined,
                    this.ship,
                )
                if (!hit) continue
                this.ahead = Math.min(this.ahead, hit.timeOfImpact - nose)
            }
        }
    }
}

function lines(color: number) {
    const material = new LineBasicNodeMaterial({
        color,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
    })
    const drawn = new LineSegments<BufferGeometry, LineBasicNodeMaterial>(
        new BufferGeometry(),
        material,
    )
    drawn.frustumCulled = false
    drawn.renderOrder = 2000
    return drawn
}

function draw(target: LineSegments, vertices: Float32Array): void {
    const { geometry } = target
    const spots = geometry.getAttribute("position")
    if (spots?.array.length === vertices.length) {
        spots.array.set(vertices)
        spots.needsUpdate = true
        return
    }
    // 점의 수가 바뀌면 그대로 쓸 수 없어 새로 만든다.
    geometry.dispose()
    target.geometry = new BufferGeometry().setAttribute(
        "position",
        new BufferAttribute(vertices.slice(), 3),
    )
}
