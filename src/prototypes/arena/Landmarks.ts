import type { Collider } from "@dimforge/rapier3d-compat"
import { Group, MathUtils, Object3D, Quaternion, Vector3 } from "three/webgpu"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import { Book } from "./Book"
import { type PlaceId, placeOf } from "./places"
import { SmallWorld } from "./SmallWorld"

/** 카메라가 있는 쪽. 건축물은 이쪽을 보고 선다. */
const FACING = Math.atan2(13, 16.2)
/** 장소의 가운데에서 뒤로 물린 거리. 앞쪽을 우주선이 설 자리로 비워 둔다. */
const BACK = 1.9
/** 원 안에서 먼저 눈에 들어오도록 키운 크기 */
const SIZE = 1.25
/** 우주선 높이에서 본 책의 절반 너비와 깊이, 작은 땅의 반지름 */
const BOOK = [2, 1.45] as const
const LAND = 2.38
const TALL = 1.5

interface Landmark {
    readonly id: PlaceId
    readonly model: Book | SmallWorld
    near: number
}

/** 비어 있던 장소에 세우는 건축물. 우주선이 와 있는 동안에만 깨어난다. */
export class Landmarks {
    readonly group = new Group()
    private readonly walls = new Map<PlaceId, Collider>()
    private readonly all: readonly Landmark[] = [
        { id: "blog", model: new Book(), near: 0 },
        { id: "site", model: new SmallWorld(), near: 0 },
    ]

    constructor() {
        this.group.name = "Landmarks"
        const back = new Vector3(0, 0, -BACK).applyAxisAngle(
            Object3D.DEFAULT_UP,
            FACING,
        )
        for (const { id, model } of this.all) {
            const [x, z] = placeOf(id).center
            model.group.position.set(x, 0, z).add(back)
            model.group.rotation.y = FACING
            model.group.scale.setScalar(SIZE)
            this.group.add(model.group)
        }
    }

    /** 우주선이 건축물을 뚫고 지나가지 않게 한다. */
    buildWalls(physics: IPhysicsService): void {
        const { ColliderDesc, RigidBodyDesc } = physics.rapier
        const turn = new Quaternion().setFromAxisAngle(
            Object3D.DEFAULT_UP,
            FACING,
        )
        for (const { id, model } of this.all) {
            const { x, z } = model.group.position
            const body = physics.createPhysicsBody(
                RigidBodyDesc.fixed()
                    .setTranslation(x, TALL, z)
                    .setRotation(turn),
            )
            const wall =
                id === "blog"
                    ? ColliderDesc.cuboid(BOOK[0], TALL, BOOK[1])
                    : ColliderDesc.cylinder(TALL, LAND)
            wall.setCollisionGroups((0x0002 << 16) | 0xffff)
            this.walls.set(id, physics.createCollider(wall, body))
        }
    }

    /** 보이는 크기보다 이만큼 크게 막는다. */
    fit(around: number): void {
        const [x, z] = BOOK
        const book = { x: x + around, y: TALL, z: z + around }
        this.walls.get("blog")?.setHalfExtents(book)
        this.walls.get("site")?.setRadius(LAND + around)
    }

    update(delta: number, at: PlaceId | null): void {
        for (const mark of this.all) {
            const goal = mark.id === at ? 1 : 0
            mark.near = MathUtils.damp(mark.near, goal, 2.4, delta)
            mark.model.update(delta, mark.near)
        }
    }
}
