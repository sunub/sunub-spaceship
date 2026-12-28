import type { Collider, World } from "@dimforge/rapier3d-compat"
import { Mesh, type Object3D, Vector3 } from "three/webgpu"
import { CrystalStructure } from "@/Models/CrystalStructure"
import { Mountain } from "@/Models/Mountain"
import { MountainOutliner } from "@/Models/Mountain/MountainOutliner"
import { SpaceShip } from "@/Models/SpaceShip"
import type { CollisionSensor } from "@/Models/SpaceShip/model/CollisionSensor"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import type { IWorldManager } from "@/Services/IWorldManager"
import type { Landmarks } from "./Landmarks"

/** 부딪히는 범위. 길이는 모두 칸이고, 우주선의 길이는 2.4칸이다. */
export interface Range {
    /** 뱃머리 앞을 이만큼 살펴, 무언가 있으면 멈춘다. */
    front: number
    /** 앞을 살피는 너비의 절반. 보이는 우주선은 0.69다. */
    side: number
    /** 우주선 몸통의 크기. 보이는 크기에 대한 비율(%) */
    body: number
    /** 수정, 책, 작은 땅의 보이는 크기에 더하는 여유 */
    around: number
    /** 산을 보이는 모양대로 막는다. 끄면 원래의 투명한 껍데기로 막는다. */
    exact: boolean
}

/** 원래 사이트의 범위. 건축물은 가장 비슷한 여유로 적었다. */
export const ORIGINAL_RANGE: Range = {
    front: 1.17,
    side: 1,
    body: 70,
    around: 0.3,
    exact: false,
}
/** 이 화면에서 쓰는 범위. 보이는 모양에 맞췄다. */
export const RANGE: Range = {
    front: 0.35,
    side: 0.45,
    body: 70,
    around: 0,
    exact: true,
}

/** 원래 몸통 충돌체는 보이는 크기의 70%다. */
const DRAWN = 0.7
/** 원래 몸통의 무게 */
const MASS = 5
/** 앞을 살피는 상자가 시작하는 곳과, 높이의 가운데와 절반. 보이는 우주선에 맞췄다. */
const NEAR = 0.6
const UP = -0.15
const TALL = 0.45
/**
 * 앞을 훑는 거리. PhysicsService.castShape는 이 거리만큼 상자를 사방으로 부풀린 뒤
 * 앞으로 한 번 더 민다. 그래서 거리는 작게 두고, 상자의 크기로 범위를 정한다.
 */
const SLACK = 0.05
/** 우주선 높이에서 본 수정의 반지름 */
const CRYSTAL = 2

const WALL = (0x0002 << 16) | 0xffff

const models = (world: IWorldManager) => {
    const { gameObjects: all } = world
    return {
        crystal: all.find((item) => item instanceof CrystalStructure),
        mountain: all.find((item) => item instanceof Mountain),
        shell: all.find((item) => item instanceof MountainOutliner),
        ship: all.find((item) => item instanceof SpaceShip),
    }
}

/** 우주선과 산, 건축물이 부딪히는 범위를 한곳에서 정한다. */
export class Bounds {
    /** 스스로 멈추는 앞쪽 상자의 절반 크기와 자리 */
    readonly front = { x: 0, y: TALL, z: 0, forward: 0, up: UP }
    /** 우주선 몸통의 절반 크기 */
    readonly body = { x: 0, y: 0, z: 0 }
    /** 보이는 우주선의 절반 길이와 너비 */
    readonly drawn: { x: number; z: number }
    /** 원래 사이트도 쓰는 코드라 그 파일은 고치지 않고, 만들어진 것의 값만 바꾼다. */
    private readonly sensor: CollisionSensor | undefined
    private readonly crystal: Collider | undefined
    /** 산을 감싼 투명한 껍데기와, 보이는 모양대로 만든 충돌체 */
    private readonly shell: Collider | undefined
    private readonly slopes: readonly Collider[]

    constructor(
        private readonly hull: Collider,
        private readonly landmarks: Landmarks,
        physics: IPhysicsService,
        engine: World,
        world: IWorldManager,
    ) {
        const { x, y, z } = hull.halfExtents()
        this.drawn = { x: x / DRAWN, z: z / DRAWN }
        this.body.y = y
        const { crystal, mountain, shell, ship } = models(world)
        this.sensor = (ship as { sensor?: CollisionSensor } | undefined)?.sensor
        this.crystal = crystal?.rigidBody?.collider(0)
        this.shell = findShell(engine, meshes(shell?.modelGroup)[0])
        this.slopes = meshes(mountain?.modelGroup).map((mesh) =>
            buildSlope(physics, mesh),
        )
        const { sensor, shell: skin, slopes } = this
        if (!sensor || !this.crystal || !skin || !slopes.length) {
            console.warn("충돌체를 찾지 못해 일부는 원래 범위로 둡니다.")
        }
    }

    /** 앞에 무언가 있어 스스로 멈춘 상태 */
    get stopped(): boolean {
        return this.sensor?.isObstacleDetected ?? false
    }

    fit(range: Range): void {
        this.fitFront(range.front, range.side)
        this.fitBody(range.body / 100)
        this.crystal?.setRadius(CRYSTAL + range.around)
        this.landmarks.fit(range.around)
        // 껍데기를 찾지 못했으면 산이 두 겹이 되지 않게 그대로 둔다.
        if (!this.shell || !this.slopes.length) return
        this.shell.setEnabled(!range.exact)
        for (const slope of this.slopes) slope.setEnabled(range.exact)
    }

    private fitFront(reach: number, side: number): void {
        const { front } = this
        const far = this.drawn.x + reach
        front.x = (far - NEAR) / 2
        front.z = side
        front.forward = (far + NEAR) / 2
        this.sensor?.setup({
            detectionRange: SLACK,
            halfExtents: {
                x: front.x - SLACK * 1.5,
                y: front.y - SLACK,
                z: front.z - SLACK,
            },
            offset: { forward: front.forward - SLACK / 2, up: front.up },
        })
    }

    private fitBody(size: number): void {
        const { body, drawn } = this
        body.x = drawn.x * size
        body.z = drawn.z * size
        this.hull.setHalfExtents(body)
        // 크기에 따라 도는 무게가 바뀌면 맞춰 둔 조종이 달라진다. 원래 값으로 둔다.
        const x = drawn.x * DRAWN
        const z = drawn.z * DRAWN
        const { y } = body
        const heavy = (a: number, b: number) => (MASS / 3) * (a * a + b * b)
        const spin = { x: heavy(y, z), y: heavy(x, z), z: heavy(x, y) }
        const middle = { x: 0, y: 0, z: 0 }
        this.hull.setMassProperties(MASS, middle, spin, { ...middle, w: 1 })
    }
}

function meshes(group: Object3D | null | undefined): Mesh[] {
    const found: Mesh[] = []
    group?.traverse((item) => {
        if (item instanceof Mesh) found.push(item)
    })
    return found
}

/** 껍데기의 충돌체는 만든 쪽에 남아 있지 않아, 삼각형의 수로 찾는다. */
function findShell(engine: World, mesh?: Mesh): Collider | undefined {
    const corners = mesh?.geometry.index?.count
    let found: Collider | undefined
    if (!corners) return found
    engine.forEachCollider((collider) => {
        const { shape } = collider
        if (!("indices" in shape)) return
        const { length } = shape.indices as Uint32Array
        if (length === corners) found = collider
    })
    return found
}

function buildSlope(physics: IPhysicsService, mesh: Mesh): Collider {
    const { ColliderDesc, RigidBodyDesc } = physics.rapier
    mesh.updateWorldMatrix(true, false)
    const spots = mesh.geometry.getAttribute("position")
    const vertices = new Float32Array(spots.count * 3)
    const spot = new Vector3()
    for (let i = 0; i < spots.count; i++) {
        spot.fromBufferAttribute(spots, i).applyMatrix4(mesh.matrixWorld)
        spot.toArray(vertices, i * 3)
    }
    const { index } = mesh.geometry
    const indices = index
        ? new Uint32Array(index.array)
        : Uint32Array.from({ length: spots.count }, (_, i) => i)
    // 튕김과 미끄러움은 원래의 껍데기와 같다.
    const slope = ColliderDesc.trimesh(vertices, indices)
        .setFriction(1)
        .setRestitution(0.1)
        .setCollisionGroups(WALL)
    const body = physics.createPhysicsBody(RigidBodyDesc.fixed())
    return physics.createCollider(slope, body)
}
