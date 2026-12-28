import type { World as Engine, RigidBody } from "@dimforge/rapier3d-compat"
import { attribute } from "three/tsl"
import {
    BufferAttribute,
    type BufferGeometry,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    InstancedMesh,
    MathUtils,
    Matrix3,
    Matrix4,
    Mesh,
    type NodeMaterial,
    type Object3D,
    Sphere,
    Vector3,
} from "three/webgpu"
import { Grass } from "@/Models/Grass"
import type { ProjectOutpost } from "@/Models/ProjectOutpost"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import type { IProjectManager } from "@/Services/IProjectManager"
import type { IWorldManager } from "@/Services/IWorldManager"
import { offshore } from "./land"
import { ARENA, PLACES, placeOf, placeOfOutpost, WAYS } from "./places"

// 원래 필드의 산, 나무, 수정, 풀을 넓힌 땅에 다시 놓는다.
// 원래 사이트도 쓰는 모델과 코드는 고치지 않고, 만들어진 것의 자리만 바꾼다.

/** 나무와 수정, 풀은 크기를 그대로 두고 자리만 이만큼 벌린다. */
const STRETCH = 1.5

/** 원래 산은 한 모델이지만 일곱 덩어리로 떨어져 있다. 덩어리마다의 가운데 */
const HILLS = {
    southeast: [36.7, 37.6],
    south: [-2.7, 42.1],
    north: [14.7, -38],
    east: [40.6, -12.9],
    west: [-37.3, 4.6],
    northwest: [-32, -34.5],
    corner: [36.2, -38.7],
} as const

/** 산을 놓는 자리: 덩어리, x, z, 돌린 각도(도), 크기 */
const RANGES: readonly (readonly [
    keyof typeof HILLS,
    number,
    number,
    number,
    number,
])[] = [
    // 원래의 일곱 덩어리. 땅이 넓어진 만큼 키워 둘레를 두른다.
    ["southeast", 64, 54, 0, 1.5],
    ["south", -8, 68, 0, 1.5],
    ["north", 0, -68, 0, 1.5],
    ["east", 70, -16, 0, 1.5],
    ["west", -64, -2, 0, 1.5],
    ["northwest", -59, -60, 0, 1.5],
    ["corner", 56, -63, 0, 1.6],
    // 넓어진 모서리를 채우는 산
    ["southeast", -58, 62, 180, 1.3],
    ["south", 30, -74, 8, 1.15],
    // 장소 사이를 가르는 낮은 산. 돌아 나가면 다음 곳이 보인다.
    ["corner", 17, -28, 90, 1.05],
    ["corner", -21, -25, 200, 0.95],
    ["corner", -24, 16, 40, 0.92],
    ["corner", 24, 34, 300, 0.95],
]

/** 넓어진 자리를 채우려고 더 놓는 수 */
const MORE = { trees: 24, crystals: 14, floats: 12 } as const
/** 더 놓는 것이 퍼지는 반지름 */
const SPREAD = 80
/**
 * 비워 두는 너비: 산의 둘레, 장소의 원 밖, 길의 양옆, 해안의 안쪽
 * 산과 나무 사이는 우주선이 지나갈 만큼 띄운다. 좁으면 그 사이에 낀다.
 */
const CLEAR = { hill: 4, place: 2.5, way: 3.2, shore: 7 } as const
/** 장소에 머무를 때 카메라가 있는 쪽. 그 사이에 나무가 서면 화면을 가린다. */
const VIEW = [0.62, 0.78] as const
const VIEW_LENGTH = 15
/** 나무와 수정이 서로 떨어지는 거리 */
const APART = { trees: 4.5, crystals: 2.4, floats: 2 } as const
/** 모델의 원점이 이만큼 떠 있으면 산 위에 선 나무다. 크기 1일 때의 높이로 견준다. */
const ROOTED = 5.8
const PERCHED = 0.5

/** 풀을 나누는 칸의 크기. 화면에 들어온 칸만 그린다. */
const PATCH = 25
/** 풀과 풀 사이. 무작위로 뿌리면 군데군데 뭉치므로 간격을 두고 심는다. */
const GAP = 0.46
/** 그려진 풀밭이 아닌 곳을 채우는 풀: 심는 비율과, 낮아지는 정도 */
const FILL = 0.65
const LOW = 0.35
/** 길에서 풀이 낮아지는 정도와, 그 너비의 절반(다 낮은 곳, 원래 높이가 되는 곳) */
const SHORT = 0.4
const TRAIL = [1.2, 3.4] as const
/** 산이 이보다 높이 덮은 곳에는 심지 않는다. */
const BURIED = 1.8
/** 풀 한 포기의 폭. 높이는 원래대로 두고, 성기게 심은 만큼 조금 넓힌다. */
const WIDTH = 1.2

const WALL = (0x0002 << 16) | 0xffff
const UP = new Vector3(0, 1, 0)

interface Tools {
    scene: { getObjectByName(name: string): Object3D | undefined }
    physics: IPhysicsService
    engine: () => Engine
    world: IWorldManager
    projects: IProjectManager
}

/** 떠다니는 수정은 저마다의 움직임을 품고 있어, 그 안의 자리를 바꾼다. */
interface FloatGroup {
    mesh: InstancedMesh
    motions: { basePosition: Vector3; phase: number }[]
}

/** 구역의 자리. 기존 구역의 코드는 고치지 않는다. */
interface OutpostSpot {
    mesh: Object3D
    trigger: { position: Vector3 }
}

/** 땅을 1칸씩 나눈 표의 한 변 */
const SPAN = 240
const cellOf = (x: number, z: number) =>
    (Math.round(z) + SPAN / 2) * SPAN + Math.round(x) + SPAN / 2

/** 아직 아무것도 놓지 않은 자리를 적어 둔다. */
class Room {
    private readonly taken = new Uint8Array(SPAN ** 2)

    block(x: number, z: number, reach: number): void {
        for (let u = Math.ceil(x - reach); u <= x + reach; u++) {
            for (let v = Math.ceil(z - reach); v <= z + reach; v++) {
                if (Math.hypot(u - x, v - z) > reach) continue
                this.taken[cellOf(u, v)] = 1
            }
        }
    }

    private free(x: number, z: number): boolean {
        if (offshore(x, z) > -CLEAR.shore) return false
        return this.taken[cellOf(x, z)] === 0
    }

    /** 바라는 자리에서 가장 가까운 빈자리를 맡는다. */
    take(x: number, z: number, apart: number): [number, number] | null {
        for (let reach = 0; reach <= 16; reach += 0.8) {
            const count = Math.max(Math.round(reach * 4), 1)
            for (let i = 0; i < count; i++) {
                const angle = (i / count) * Math.PI * 2 + reach
                const u = x + Math.cos(angle) * reach
                const v = z + Math.sin(angle) * reach
                if (!this.free(u, v)) continue
                this.block(u, v, apart)
                return [u, v]
            }
        }
        return null
    }
}

/** 산을 나눈 한 덩어리: 가운데와, 삼각형을 이루는 점의 번호 */
interface Piece {
    x: number
    z: number
    corners: number[]
}

/** 모델을 넓은 땅에 다시 놓는다. 모든 모델이 준비된 뒤, 셰이더를 준비하기 전에 부른다. */
export function widen(tools: Tools): void {
    const { scene, physics, world, projects } = tools
    const room = new Room()
    const group = (name: string): Object3D => {
        const found = scene.getObjectByName(name)
        if (!found) throw new Error(`필드에서 ${name}을 찾지 못했습니다.`)
        return found
    }
    const mountain = onlyMesh(group("mountainModelGroup"))
    const shell = onlyMesh(group("mountainOutlinerModelGroup"))
    clearWalls(tools)

    const hills = moveHills(mountain)
    moveHills(shell)
    addWalls(physics, [shell])
    reserve(room, mountain)

    addWalls(physics, plant(group("TreeLightsGroup"), "trees", room, hills))
    addWalls(
        physics,
        plant(group("BrightCrystalGroup"), "crystals", room, hills),
    )
    for (const item of world.gameObjects) {
        if ("instanceGroups" in item) {
            const groups = item.instanceGroups as FloatGroup[]
            for (const floats of groups) scatterFloats(floats, room)
        }
    }

    sow(onlyMesh(group("grassModelGroup")), mountain)
    for (const item of world.gameObjects) {
        if (!(item instanceof Grass)) continue
        item.updateParams({ width: item.params.width * WIDTH })
    }
    for (const outpost of projects.outposts) movePlace(outpost, group, world)
}

// ---------- 충돌체 ----------

/** 원래 자리에 남은 산, 나무, 수정의 충돌체를 없앤다. */
function clearWalls({ physics, engine, world }: Tools): void {
    const bodies = new Set<RigidBody>()
    const { ShapeType } = physics.rapier
    // 만든 쪽에 남아 있지 않은 것도 있어, 엔진에서 모양과 자리로 찾는다.
    engine().forEachCollider((collider) => {
        const body = collider.parent()
        if (!body?.isFixed() || body === world.terrain.rigidBody) return
        const { x, y, z } = body.translation()
        const loose = !x && !y && !z
        if (loose && collider.shapeType() === ShapeType.TriMesh) {
            bodies.add(body)
        }
    })
    for (const body of bodies) physics.removePhysicsBody(body)
}

/** 보이는 모양대로 막는다. 튕김과 미끄러움은 원래와 같다. */
function addWalls(physics: IPhysicsService, meshes: readonly Mesh[]): void {
    const { ColliderDesc, RigidBodyDesc } = physics.rapier
    const body = physics.createPhysicsBody(RigidBodyDesc.fixed())
    const place = new Matrix4()
    for (const mesh of meshes) {
        mesh.updateWorldMatrix(true, false)
        const { geometry } = mesh
        const indices = indicesOf(geometry)
        const count = mesh instanceof InstancedMesh ? mesh.count : 1
        for (let i = 0; i < count; i++) {
            if (mesh instanceof InstancedMesh) mesh.getMatrixAt(i, place)
            else place.identity()
            place.premultiply(mesh.matrixWorld)
            const wall = ColliderDesc.trimesh(spotsOf(geometry, place), indices)
                .setFriction(1)
                .setRestitution(0.1)
                .setCollisionGroups(WALL)
            physics.createCollider(wall, body)
        }
    }
}

// ---------- 산 ----------

/** 산을 옮긴 변환과, 그 산의 원래 가운데 */
interface Hill {
    from: readonly [number, number]
    move: Matrix4
}

/** 덩어리마다 새 자리로 옮기고, 모자란 곳에는 같은 덩어리를 돌려 더 놓는다. */
function moveHills(mesh: Mesh): Hill[] {
    mesh.updateWorldMatrix(true, false)
    const { geometry, matrixWorld } = mesh
    const back = matrixWorld.clone().invert()
    const pieces = split(geometry, matrixWorld)
    const names = ["position", "normal", "uv"] as const
    const values = names.map((): number[] => [])
    const index: number[] = []
    const spot = new Vector3()
    const turned = new Matrix3()
    const hills = RANGES.map(([name, x, z, turn, size]): Hill => {
        const from = HILLS[name]
        const piece = pieces.reduce((best, next) =>
            Math.hypot(next.x - from[0], next.z - from[1]) <
            Math.hypot(best.x - from[0], best.z - from[1])
                ? next
                : best,
        )
        const move = moving(from, [x, z], turn * MathUtils.DEG2RAD, size)
        const inside = back.clone().multiply(move).multiply(matrixWorld)
        turned.getNormalMatrix(inside)
        const fresh = new Map<number, number>()
        for (const corner of piece.corners) {
            let at = fresh.get(corner)
            if (at === undefined) {
                at = values[0].length / 3
                fresh.set(corner, at)
                for (const [i, name] of names.entries()) {
                    const old = geometry.getAttribute(name)
                    if (name === "uv") {
                        values[i].push(old.getX(corner), old.getY(corner))
                        continue
                    }
                    spot.fromBufferAttribute(old, corner)
                    if (name === "position") spot.applyMatrix4(inside)
                    else spot.applyMatrix3(turned).normalize()
                    values[i].push(spot.x, spot.y, spot.z)
                }
            }
            index.push(at)
        }
        return { from, move }
    })
    // 불러온 모델은 다른 곳에서도 쓸 수 있으므로 새로 만들어 바꿔 끼운다.
    const moved = geometry.clone()
    for (const [i, name] of names.entries()) {
        const size = name === "uv" ? 2 : 3
        moved.setAttribute(
            name,
            new BufferAttribute(new Float32Array(values[i]), size),
        )
    }
    moved.setIndex(index)
    moved.computeBoundingBox()
    moved.computeBoundingSphere()
    mesh.geometry = moved
    return hills
}

/** 이어진 삼각형끼리 묶는다. 자리가 같은 점은 한 점으로 본다. */
function split(geometry: BufferGeometry, place: Matrix4): Piece[] {
    const spots = spotsOf(geometry, place)
    const index = indicesOf(geometry)
    const same = new Map<string, number>()
    const root = Array.from({ length: spots.length / 3 }, (_, i) => {
        const key = [0, 1, 2].map((n) => spots[i * 3 + n].toFixed(3)).join()
        const first = same.get(key) ?? i
        same.set(key, first)
        return first
    })
    const find = (i: number): number => {
        let at = i
        while (root[at] !== at) {
            root[at] = root[root[at]]
            at = root[at]
        }
        return at
    }
    for (let i = 0; i < index.length; i += 3) {
        const first = find(index[i])
        root[find(index[i + 1])] = first
        root[find(index[i + 2])] = first
    }
    const groups = new Map<number, number[]>()
    for (const corner of index) {
        const key = find(corner)
        const corners = groups.get(key)
        if (corners) corners.push(corner)
        else groups.set(key, [corner])
    }
    return [...groups.values()].map((corners) => {
        const middle = (axis: number) => {
            const all = corners.map((corner) => spots[corner * 3 + axis])
            const least = all.reduce((a, b) => Math.min(a, b))
            const most = all.reduce((a, b) => Math.max(a, b))
            return (least + most) / 2
        }
        return { x: middle(0), z: middle(2), corners }
    })
}

/** 산과 장소, 길이 차지한 자리를 적어 둔다. */
function reserve(room: Room, mountain: Mesh): void {
    const spots = spotsOf(mountain.geometry, mountain.matrixWorld)
    for (let i = 0; i < spots.length; i += 3) {
        room.block(spots[i], spots[i + 2], CLEAR.hill)
    }
    for (const { center, reach } of PLACES) {
        for (let far = 0; far <= VIEW_LENGTH; far++) {
            const [x, z] = [
                center[0] + VIEW[0] * far,
                center[1] + VIEW[1] * far,
            ]
            room.block(x, z, reach + CLEAR.place)
        }
    }
    for (const [a, b] of WAYS) {
        const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))
        for (let i = 0; i <= steps; i++) {
            const t = i / steps
            room.block(
                MathUtils.lerp(a[0], b[0], t),
                MathUtils.lerp(a[1], b[1], t),
                CLEAR.way,
            )
        }
    }
}

// ---------- 나무와 수정 ----------

/** 원래 있던 것은 자리를 벌려 놓고, 같은 모델을 빈 곳에 더 놓는다. */
function plant(
    group: Object3D,
    kind: "trees" | "crystals",
    room: Room,
    hills: readonly Hill[],
): Mesh[] {
    const parts = group.children.filter((item) => item instanceof InstancedMesh)
    const [first] = parts
    if (!first) return []
    const old = Array.from({ length: first.count }, (_, i) => {
        const place = new Matrix4()
        first.getMatrixAt(i, place)
        return place
    })
    const at = new Vector3()
    const size = new Vector3()
    const places: Matrix4[] = []
    const put = (from: Matrix4, x: number, z: number, turn: number) => {
        const spot = room.take(x, z, APART[kind])
        if (!spot) return
        at.setFromMatrixPosition(from)
        places.push(moving([at.x, at.z], spot, turn, 1).multiply(from))
    }
    const perched = (from: Matrix4) => {
        at.setFromMatrixPosition(from)
        const { x } = size.setFromMatrixScale(from)
        return kind === "trees" && at.y - x * ROOTED > PERCHED
    }
    for (const from of old) {
        at.setFromMatrixPosition(from)
        if (perched(from)) {
            // 산 위에 선 나무는 그 산과 함께 옮긴다.
            const { move } = hills.reduce((best, hill) =>
                Math.hypot(at.x - hill.from[0], at.z - hill.from[1]) <
                Math.hypot(at.x - best.from[0], at.z - best.from[1])
                    ? hill
                    : best,
            )
            // 산은 커져도 나무의 크기는 그대로 두고, 밑동이 닿는 자리만 옮긴다.
            const root = size.x * ROOTED
            const foot = new Vector3(at.x, at.y - root, at.z)
            const [x, y, z] = [at.x, at.y, at.z]
            foot.applyMatrix4(move)
            places.push(
                new Matrix4()
                    .makeTranslation(foot.x - x, foot.y + root - y, foot.z - z)
                    .multiply(from),
            )
        } else put(from, at.x * STRETCH, at.z * STRETCH, 0)
    }
    const rooted = old.filter((from) => !perched(from))
    for (const [i, [x, z]] of scattered(MORE[kind]).entries()) {
        put(rooted[(i * 5) % rooted.length], x, z, i * 1.9)
    }
    return parts.map((part) => {
        const more = again(part, places.length)
        for (const [i, place] of places.entries()) more.setMatrixAt(i, place)
        return more
    })
}

function scatterFloats(group: FloatGroup, room: Room): void {
    const { mesh, motions } = group
    const wanted = [
        ...motions.map((motion) => {
            const { x, z } = motion.basePosition
            return { motion, x: x * STRETCH, z: z * STRETCH }
        }),
        ...scattered(MORE.floats, 1.3).map(([x, z], i) => ({
            motion: motions[(i * 5) % motions.length],
            x,
            z,
        })),
    ]
    group.motions = wanted.flatMap(({ motion, x, z }) => {
        const spot = room.take(x, z, APART.floats)
        if (!spot) return []
        const { y } = motion.basePosition
        const basePosition = new Vector3(spot[0], y, spot[1])
        return [{ ...motion, basePosition, phase: motion.phase + x }]
    })
    group.mesh = again(mesh, group.motions.length)
}

/** 같은 모델을 count개 놓을 수 있게 새로 만들어 바꿔 끼운다. */
function again(mesh: InstancedMesh, count: number): InstancedMesh {
    const more = new InstancedMesh(mesh.geometry, mesh.material, count)
    more.name = mesh.name
    more.castShadow = mesh.castShadow
    more.receiveShadow = mesh.receiveShadow
    more.frustumCulled = mesh.frustumCulled
    more.instanceMatrix.setUsage(mesh.instanceMatrix.usage)
    mesh.parent?.add(more)
    mesh.removeFromParent()
    mesh.dispose()
    return more
}

/** 땅에 고르게 퍼진 자리. 해바라기 씨처럼 돌려 놓아 줄이 서지 않는다. */
function scattered(count: number, turn = 0): [number, number][] {
    return Array.from({ length: count }, (_, i) => {
        const reach = SPREAD * Math.sqrt((i + 0.7) / count)
        const angle = i * 2.39996 + turn
        return [Math.cos(angle) * reach, Math.sin(angle) * reach]
    })
}

// ---------- 풀 ----------

/**
 * 땅 전체를 해안까지 풀로 덮는다.
 * 원래 그려진 풀밭은 무늬 그대로 넓히고, 나머지는 더 성기고 조금 낮게 채운다.
 */
function sow(meadow: Mesh, mountain: Mesh): void {
    const { geometry, parent } = meadow
    const material = meadow.material as NodeMaterial
    // 원래는 안개와 그림자를 땅 한가운데에서 잰다. 넓은 땅에서는 먼 풀이 모두
    // 안개에 묻히므로, 풀마다 선 자리에서 재게 한다. 풀의 모양은 그대로다.
    material.positionNode = attribute("aInstancePosition", "vec3")
    material.needsUpdate = true
    const old = geometry.getAttribute("aInstancePosition")
    const base = old.getY(0)
    const buried = underHills(mountain)
    const trodden = alongWays()
    const drawn = new Uint8Array(SPAN ** 2)
    for (let i = 0; i < old.count; i++) {
        drawn[cellOf(old.getX(i) * STRETCH, old.getZ(i) * STRETCH)] = 1
    }
    const patches = new Map<string, number[]>()
    const put = (x: number, z: number, lower: number) => {
        const cell = cellOf(x, z)
        if (buried[cell] || bare(x, z)) return
        // 뿌리를 땅속으로 내려 그만큼 짧아 보이게 한다.
        const y = base - Math.max(lower, trodden[cell] * SHORT)
        const key = `${Math.floor(x / PATCH)},${Math.floor(z / PATCH)}`
        const spots = patches.get(key)
        if (spots) spots.push(x, y, z)
        else patches.set(key, [x, y, z])
    }
    for (let x = -SPAN / 2; x < SPAN / 2; x += GAP) {
        for (let z = -SPAN / 2; z < SPAN / 2; z += GAP) {
            const [u, v] = [x, z].map(
                (at) => at + MathUtils.randFloatSpread(GAP * 0.8),
            )
            if (drawn[cellOf(u, v)]) put(u, v, 0)
            else if (Math.random() < FILL) put(u, v, Math.random() * LOW)
        }
    }
    // 원래 모양은 꼭짓점을 가리키는 번호보다 자료가 짧다. WebGPU는 넘어가지만
    // WebGL2는 그리지 않으므로 길이를 맞춘다. 모양은 번호로만 정해져 그대로다.
    const corners = Math.max(...indicesOf(geometry)) + 1
    const blank = new BufferAttribute(new Float32Array(corners * 3), 3)
    for (const [key, spots] of patches) {
        const [u, v] = key.split(",").map((n) => (Number(n) + 0.5) * PATCH)
        const patch = new InstancedBufferGeometry()
        patch.setIndex(geometry.index)
        patch.setAttribute("position", blank)
        patch.setAttribute(
            "aInstancePosition",
            new InstancedBufferAttribute(new Float32Array(spots), 3),
        )
        patch.instanceCount = spots.length / 3
        patch.boundingSphere = new Sphere(new Vector3(u, 0, v), PATCH * 0.75)
        const mesh = new Mesh(patch, material)
        mesh.receiveShadow = true
        parent?.add(mesh)
    }
    meadow.removeFromParent()
}

/** 산이 풀보다 높이 덮은 칸. 심어도 보이지 않는다. */
function underHills(mountain: Mesh): Uint8Array {
    const covered = new Uint8Array(SPAN ** 2)
    const { geometry, matrixWorld } = mountain
    const spots = spotsOf(geometry, matrixWorld)
    const index = indicesOf(geometry)
    const corner = [new Vector3(), new Vector3(), new Vector3()] as const
    const [a, b, c] = corner
    const spot = new Vector3()
    for (let i = 0; i < index.length; i += 3) {
        for (const [n, at] of corner.entries()) {
            at.fromArray(spots, index[i + n] * 3)
        }
        const longest = Math.max(
            a.distanceTo(b),
            b.distanceTo(c),
            c.distanceTo(a),
        )
        const steps = Math.ceil(longest / 0.7)
        for (let u = 0; u <= steps; u++) {
            for (let v = 0; v <= steps - u; v++) {
                spot.copy(a).multiplyScalar(steps - u - v)
                spot.addScaledVector(b, u).addScaledVector(c, v)
                spot.divideScalar(Math.max(steps, 1))
                if (spot.y > BURIED) covered[cellOf(spot.x, spot.z)] = 1
            }
        }
    }
    return covered
}

/** 길에 가까운 정도 (0~1). 길에는 풀을 짧게 깔아 빛이 묻히지 않게 한다. */
function alongWays(): Float32Array {
    const near = new Float32Array(SPAN ** 2)
    const [inner, outer] = TRAIL
    for (const [a, b] of WAYS) {
        const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))
        for (let i = 0; i <= steps; i++) {
            const x = MathUtils.lerp(a[0], b[0], i / steps)
            const z = MathUtils.lerp(a[1], b[1], i / steps)
            for (let u = Math.ceil(x - outer); u <= x + outer; u++) {
                for (let v = Math.ceil(z - outer); v <= z + outer; v++) {
                    const gap = Math.hypot(u - x, v - z)
                    const cell = cellOf(u, v)
                    const share = 1 - MathUtils.smoothstep(gap, inner, outer)
                    near[cell] = Math.max(near[cell], share)
                }
            }
        }
    }
    return near
}

/** 풀이 나지 않는 자리: 경기장, 장소의 원, 해안 끝 */
function bare(x: number, z: number): boolean {
    const [u, v] = [x - ARENA.x, z - ARENA.z]
    const back = Math.sin(ARENA.turn) * u + Math.cos(ARENA.turn) * v < -2
    // 둥근 바닥, 그리고 뒤쪽의 관중석과 기둥
    if (Math.hypot(u, v) < (back ? 9.9 : 7.15)) return true
    const inside = PLACES.some(
        ({ id, center, reach }) =>
            id !== "arena" &&
            Math.hypot(x - center[0], z - center[1]) <
                reach + Math.random() * 0.8,
    )
    // 해안선은 보이게 두고, 그 앞에서 가지런히 끊기지 않게 한다.
    return inside || offshore(x, z) > -1.2 - 2.4 * Math.random() ** 2
}

// ---------- 장소 ----------

/** 구역의 원과 판정, 이름표를 옮기고, 그곳에 서 있던 모델도 함께 옮긴다. */
function movePlace(
    outpost: ProjectOutpost,
    group: (name: string) => Object3D,
    world: IWorldManager,
): void {
    const { position, id: name } = outpost.data
    const id = placeOfOutpost(name)
    if (!id) return
    const [x, z] = placeOf(id).center
    const by = new Vector3(x - position.x, 0, z - position.z)
    const { mesh, trigger } = outpost as unknown as OutpostSpot
    for (const spot of [position, mesh.position, trigger.position]) {
        spot.add(by)
    }
    if (id === "github") group("GithubGroup").position.add(by)
    if (id !== "about") return
    const crystal = group("CrystalStructureGroup")
    crystal.position.add(by)
    for (const item of world.gameObjects) {
        if (!("modelGroup" in item) || item.modelGroup !== crystal) continue
        const { rigidBody } = item as { rigidBody?: RigidBody | null }
        rigidBody?.setTranslation(crystal.position, true)
    }
}

// ---------- 도우미 ----------

/** 산 하나를 from에서 to로 옮기며 제자리에서 돌리고 키운다. */
function moving(
    from: readonly [number, number],
    to: readonly [number, number],
    turn: number,
    size: number,
): Matrix4 {
    return new Matrix4()
        .makeTranslation(to[0], 0, to[1])
        .multiply(new Matrix4().makeRotationAxis(UP, turn))
        .multiply(new Matrix4().makeScale(size, size, size))
        .multiply(new Matrix4().makeTranslation(-from[0], 0, -from[1]))
}

function onlyMesh(group: Object3D): Mesh {
    let found: Mesh | null = null
    group.traverse((item) => {
        if (item instanceof Mesh) found ??= item
    })
    if (!found) throw new Error(`${group.name}에 모양이 없습니다.`)
    return found
}

function spotsOf(geometry: BufferGeometry, place: Matrix4): Float32Array {
    const old = geometry.getAttribute("position")
    const spots = new Float32Array(old.count * 3)
    const spot = new Vector3()
    for (let i = 0; i < old.count; i++) {
        spot.fromBufferAttribute(old, i).applyMatrix4(place)
        spot.toArray(spots, i * 3)
    }
    return spots
}

function indicesOf(geometry: BufferGeometry): Uint32Array {
    if (geometry.index) return new Uint32Array(geometry.index.array)
    const { count } = geometry.getAttribute("position")
    return Uint32Array.from({ length: count }, (_, i) => i)
}
