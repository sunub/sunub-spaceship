import type { RigidBody } from "@dimforge/rapier3d-compat"
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js"
import {
    CircleGeometry,
    CylinderGeometry,
    Group,
    InstancedMesh,
    MathUtils,
    Matrix4,
    Mesh,
    type Object3D,
    Quaternion,
    RingGeometry,
    TorusGeometry,
    Vector3,
} from "three/webgpu"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import {
    arena,
    BLUE,
    coreLook,
    crystalLook,
    gateLook,
    type LinkLook,
    linkLook,
    PINK,
    padLook,
    ringLook,
    shareLook,
    slitLook,
    stoneLook,
    stripLook,
    toyLook,
} from "./looks"
import { LIMIT, type Match, type Side } from "./match"
import { ARENA } from "./places"

const SIDES: readonly Side[] = ["a", "b"]
const COIN_STEP = 0.175
/** 한쪽에 쌓아 보여 주는 코인의 수. 더 걸려도 비율은 계속 바뀐다. */
const COIN_ROOM = 14
const DROP = 0.75
const UP = new Vector3(0, 1, 0)

interface Seat {
    spot: Vector3
    turn: number
    phase: number
    look: number
}

interface Strand {
    id: number
    mesh: Mesh
    look: LinkLook
    live: boolean
    gone: boolean
    end: Vector3
}

/** Blender에서 만든 경기장. 규칙은 모르고, Match의 상태를 그대로 보여 준다. */
export class Building {
    readonly root = new Group()
    readonly gates: Record<Side, Vector3> = {
        a: new Vector3(),
        b: new Vector3(),
    }
    readonly signs: Record<Side, HTMLElement> = {
        a: document.createElement("p"),
        b: document.createElement("p"),
    }
    /** 서버 위에 뜨는 연결 수 */
    readonly count = document.createElement("p")

    private readonly port = new Vector3()
    private readonly stacks: Record<Side, Vector3> = {
        a: new Vector3(),
        b: new Vector3(),
    }
    private readonly gateFlash: Record<Side, { value: number }> = {
        a: { value: 0 },
        b: { value: 0 },
    }
    private readonly rings: Object3D[] = []
    private readonly seats: Seat[] = []
    private readonly strands: Strand[] = []
    private readonly signObjects: CSS2DObject[] = []
    private readonly wall: Mesh
    private readonly ringGlow: { value: number }
    private readonly padGlow: { value: number }
    private ducks!: InstancedMesh
    private coins!: InstancedMesh
    /** 떨어지고 있는 코인: 쪽, 몇 번째, 지난 시간 */
    private readonly falling: { side: Side; index: number; age: number }[] = []
    private spin = 0
    private cheer = 0

    private readonly matrix = new Matrix4()
    private readonly spot = new Vector3()
    private readonly turned = new Quaternion()
    private readonly size = new Vector3()

    constructor(model: Object3D, match: Match) {
        this.root.name = "BettingDuckArena"
        this.root.position.set(ARENA.x, 0, ARENA.z)
        this.root.rotation.y = ARENA.turn

        const part = (name: string): Mesh => {
            const found = model.getObjectByName(`arena_${name}`)
            if (!(found instanceof Mesh)) {
                throw new Error(`arena.glb에 ${name}이 없습니다.`)
            }
            return found
        }
        const mark = (name: string): Vector3 => {
            const found = model.getObjectByName(`mark_${name}`)
            if (!found) throw new Error(`arena.glb에 ${name}이 없습니다.`)
            return found.position.clone()
        }

        const stone = stoneLook()
        const toy = toyLook()
        const crystal = crystalLook()
        const strip = stripLook()
        const slit = slitLook()
        const wear = (
            name: string,
            material: Mesh["material"],
            casts = false,
        ): Mesh => {
            const mesh = part(name)
            mesh.material = material
            mesh.castShadow = casts
            mesh.receiveShadow = casts
            this.root.add(mesh)
            return mesh
        }

        wear("floor", stone).receiveShadow = true
        for (const name of ["stands", "pylons", "plinths", "server"]) {
            wear(name, stone, true)
        }
        wear("statue", toy, true)
        wear("crystals", crystal)
        wear("lights", strip)
        for (const i of [0, 1, 2]) {
            const ring = wear(`server_ring_${i}`, stone, true)
            const light = wear(`server_slit_${i}`, slit)
            light.position.set(0, 0, 0)
            light.quaternion.identity()
            ring.add(light)
            this.rings.push(ring)
        }
        wear("server_core", coreLook())
        for (const side of SIDES) {
            wear(`gate_${side}`, stone, true)
            const look = gateLook(side === "a" ? BLUE : PINK)
            this.gateFlash[side] = look.flash
            wear(`gate_light_${side}`, look.material)
            wear(`gate_coin_${side}`, toy, true)
            this.gates[side].copy(mark(`gate_${side}`))
            this.stacks[side].copy(mark(`stack_${side}`))
        }
        this.port.copy(mark("port"))
        this.wall = part("collider")

        const share = new Mesh(
            new RingGeometry(4.86, 5.5, 160, 1).rotateX(-Math.PI / 2),
            shareLook(),
        )
        share.position.y = 0.225
        const ring = ringLook()
        this.ringGlow = ring.strength
        const edge = new Mesh(
            new TorusGeometry(7.05, 0.07, 8, 128).rotateX(Math.PI / 2),
            ring.material,
        )
        edge.position.y = 0.1
        const pad = padLook()
        this.padGlow = pad.strength
        const plate = new Mesh(
            new CircleGeometry(1.5, 64).rotateX(-Math.PI / 2),
            pad.material,
        )
        plate.position.y = 0.32
        plate.renderOrder = 985
        this.root.add(share, edge, plate)

        this.addDucks(model, part("duck"), toy)
        this.addCoins(part("coin"), toy, match)
        this.addStrands()
        this.addSigns()
    }

    /** 우주선이 벽을 통과하지 못하게 한다. */
    buildWalls(physics: IPhysicsService): void {
        const { ColliderDesc, RigidBodyDesc } = physics.rapier
        const body: RigidBody = physics.createPhysicsBody(
            RigidBodyDesc.fixed()
                .setTranslation(ARENA.x, 0, ARENA.z)
                .setRotation(new Quaternion().setFromAxisAngle(UP, ARENA.turn)),
        )
        const shape = this.wall.geometry.clone().applyMatrix4(this.wall.matrix)
        const spots = shape.getAttribute("position")
        const vertices = new Float32Array(spots.count * 3)
        for (let i = 0; i < spots.count; i++) {
            vertices.set([spots.getX(i), spots.getY(i), spots.getZ(i)], i * 3)
        }
        const indices = shape.index
            ? new Uint32Array(shape.index.array)
            : Uint32Array.from({ length: spots.count }, (_, i) => i)
        const walls = ColliderDesc.trimesh(vertices, indices)
        walls.setCollisionGroups((0x0002 << 16) | 0xffff)
        physics.createCollider(walls, body)
    }

    /** 코인 하나가 떨어져 쌓이고, 관중이 뛴다. */
    drop(side: Side, match: Match): void {
        const index = match.coins[side] - 1
        if (index < COIN_ROOM) this.falling.push({ side, index, age: 0 })
        this.gateFlash[side].value = 1
        arena.flash.value = 1
        this.cheer = 1
    }

    celebrate(): void {
        this.cheer = 2.2
        arena.flash.value = 1
    }

    /**
     * @param ship 경기장 기준의 우주선 자리
     * @param here 우주선이 경기장 안에 있는지
     * @param invited 지금 이곳으로 오는 길이 켜져 있는지
     */
    update(
        delta: number,
        match: Match,
        ship: Vector3,
        here: boolean,
        invited: boolean,
    ): void {
        const { damp } = MathUtils
        const alive = match.down ? 0 : 1
        arena.time.value += delta
        arena.power.value = damp(
            arena.power.value,
            alive,
            alive ? 2.6 : 6,
            delta,
        )
        arena.load.value = damp(arena.load.value, match.load, 5, delta)
        arena.share.value = damp(arena.share.value, match.share("a"), 4, delta)
        arena.flash.value = damp(arena.flash.value, 0, 3, delta)
        arena.awake.value = damp(arena.awake.value, here ? 1 : 0, 3, delta)
        for (const side of SIDES) {
            this.gateFlash[side].value = damp(
                this.gateFlash[side].value,
                0,
                2.5,
                delta,
            )
        }
        this.padGlow.value = damp(
            this.padGlow.value,
            match.down ? 1 : 0,
            4,
            delta,
        )
        const beat = Math.sin(arena.time.value * 2.6) * 0.5 + 0.5
        this.ringGlow.value = damp(
            this.ringGlow.value,
            // 서버가 멈추면 함께 꺼져, 고치는 자리인 가운데 원만 남는다.
            match.down ? 0.25 : here ? 5 : invited ? 2.6 + beat * 2.4 : 1.6,
            match.down ? 14 : 6,
            delta,
        )

        // 연결이 쌓일수록 서버가 힘겹게 돈다.
        this.spin += delta * arena.power.value * (1.5 - arena.load.value * 1.25)
        for (const [i, ring] of this.rings.entries()) {
            ring.rotation.y = this.spin * (i % 2 ? -1 : 1) * (1 + i * 0.25)
        }

        this.moveCoins(delta)
        this.moveDucks(delta, ship, here)
        this.moveStrands(delta, match, ship)
        for (const sign of this.signObjects) sign.visible = here
    }

    private addDucks(model: Object3D, duck: Mesh, look: Mesh["material"]) {
        model.traverse((item) => {
            if (!item.name.startsWith("mark_seat_")) return
            this.seats.push({
                spot: item.position.clone(),
                turn: 2 * Math.atan2(item.quaternion.y, item.quaternion.w),
                phase: Math.random() * Math.PI * 2,
                look: 0,
            })
        })
        this.ducks = new InstancedMesh(duck.geometry, look, this.seats.length)
        this.ducks.frustumCulled = false
        this.ducks.castShadow = false
        this.root.add(this.ducks)
    }

    private addCoins(coin: Mesh, look: Mesh["material"], match: Match) {
        this.coins = new InstancedMesh(coin.geometry, look, COIN_ROOM * 2)
        this.coins.frustumCulled = false
        this.coins.castShadow = false
        for (const side of SIDES) {
            for (let i = 0; i < COIN_ROOM; i++) {
                this.placeCoin(side, i, i < match.coins[side] ? 1 : -1)
            }
        }
        this.root.add(this.coins)
    }

    /** t: -1이면 없음, 0이면 떨어지기 시작, 1이면 쌓임 */
    private placeCoin(side: Side, index: number, t: number): void {
        const base = this.stacks[side]
        const bounce = t < 0.7 ? 1 - (t / 0.7) ** 2 : 0
        const hop = t >= 0.7 ? Math.sin(((t - 0.7) / 0.3) * Math.PI) * 0.07 : 0
        this.spot.set(
            base.x + Math.sin(index * 2.4) * 0.05,
            base.y + index * COIN_STEP + bounce * 4.6 + hop,
            base.z + Math.cos(index * 1.7) * 0.05,
        )
        this.turned.setFromAxisAngle(UP, index * 1.9 - 1.57 + bounce * 6)
        this.matrix.compose(
            this.spot,
            this.turned,
            this.size.setScalar(t < 0 ? 0 : 1),
        )
        this.coins.setMatrixAt(
            index + (side === "a" ? 0 : COIN_ROOM),
            this.matrix,
        )
        this.coins.instanceMatrix.needsUpdate = true
    }

    private moveCoins(delta: number): void {
        for (const coin of this.falling) {
            coin.age += delta
            this.placeCoin(coin.side, coin.index, Math.min(coin.age / DROP, 1))
        }
        while (this.falling.length && this.falling[0].age >= DROP) {
            this.falling.shift()
        }
    }

    private moveDucks(delta: number, ship: Vector3, here: boolean): void {
        const time = arena.time.value
        this.cheer = MathUtils.damp(this.cheer, 0, 1.3, delta)
        for (const [i, seat] of this.seats.entries()) {
            // 오리는 +X를 본다. 우주선 쪽으로 몸을 조금 돌린다.
            const toward = Math.atan2(
                -(ship.z - seat.spot.z),
                ship.x - seat.spot.x,
            )
            const bend = here
                ? MathUtils.clamp(
                      MathUtils.euclideanModulo(
                          toward - seat.turn + Math.PI,
                          Math.PI * 2,
                      ) - Math.PI,
                      -0.9,
                      0.9,
                  )
                : 0
            seat.look = MathUtils.damp(
                seat.look,
                bend,
                4 * arena.power.value,
                delta,
            )
            const jump =
                Math.abs(Math.sin(time * 7 + seat.phase)) *
                Math.min(this.cheer, 1) *
                0.55
            const rest =
                Math.sin(time * 1.7 + seat.phase) * 0.02 * arena.power.value
            this.spot.copy(seat.spot)
            this.spot.y += jump + rest
            this.turned.setFromAxisAngle(UP, seat.turn + seat.look)
            this.matrix.compose(
                this.spot,
                this.turned,
                this.size.setScalar(0.56),
            )
            this.ducks.setMatrixAt(i, this.matrix)
        }
        this.ducks.instanceMatrix.needsUpdate = true
    }

    private addStrands(): void {
        const shape = new CylinderGeometry(1, 1, 1, 6, 40, true).translate(
            0,
            0.5,
            0,
        )
        for (let i = 0; i < LIMIT + 2; i++) {
            const look = linkLook()
            const mesh = new Mesh(shape, look.material)
            mesh.frustumCulled = false
            mesh.renderOrder = 992
            look.from.value.copy(this.port)
            this.root.add(mesh)
            this.strands.push({
                id: -1,
                mesh,
                look,
                live: false,
                gone: true,
                end: new Vector3(),
            })
        }
    }

    private moveStrands(delta: number, match: Match, ship: Vector3): void {
        for (const link of match.links) {
            if (this.strands.some((strand) => strand.id === link.id)) continue
            const free = this.strands.find((strand) => strand.id < 0)
            if (!free) continue
            free.id = link.id
            free.live = link.live
            free.gone = false
            free.look.grown.value = 0
            free.look.stale.value = 0
        }
        for (const strand of this.strands) {
            if (strand.id < 0) {
                strand.mesh.visible = false
                continue
            }
            const link = match.links.find((item) => item.id === strand.id)
            strand.gone = !link
            strand.live = link?.live ?? false
            if (strand.live) strand.end.copy(ship)
            const { grown, stale, to } = strand.look
            to.value.lerp(strand.end, strand.live ? 1 : 0.2)
            grown.value = MathUtils.damp(
                grown.value,
                strand.gone ? 0 : 1,
                strand.gone ? 6 : 9,
                delta,
            )
            stale.value = MathUtils.damp(
                stale.value,
                strand.live ? 0 : 1,
                4,
                delta,
            )
            strand.mesh.visible = true
            if (strand.gone && grown.value < 0.01) strand.id = -1
        }
    }

    private addSigns(): void {
        const [server] = this.rings
        for (const [sign, spot, height] of [
            [this.signs.a, this.gates.a, 4.9],
            [this.signs.b, this.gates.b, 4.9],
            [this.count, server.position, 4.7],
        ] as const) {
            sign.className = "sign"
            const object = new CSS2DObject(sign)
            object.position.set(spot.x, height, spot.z)
            object.visible = false
            this.signObjects.push(object)
            this.root.add(object)
        }
    }
}
