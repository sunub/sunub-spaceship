import type { RigidBody, Shape } from "@dimforge/rapier3d-compat"
import type { Vector3 } from "three/webgpu"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import type { Ground, Point } from "./around"
import type { Bounds } from "./bounds"

/** 산과 나무, 건물에만 부딪히는 묶음. CollisionSensor와 같다. */
const WALLS = (0x0001 << 16) | 0x0002
/** 닿은 것만 잡을 때 쓰는 거리 */
const TOUCH = 0.01
const LEVEL = { x: 0, y: 0, z: 0, w: 1 } as const

/** 우주선이 떠 있는 높이에서, 길 둘레에 비워 둘 너비의 절반 */
const WAY_HEIGHT = 1.15
const WAY_WIDE = 0.55
/**
 * 한 번에 훑는 거리와, 그때 쓰는 여유. 여유만큼 공을 줄여 넣는다.
 * 멀리 훑거나 여유가 너무 작으면, 코앞의 물건을 놓친다.
 */
const WAY_PART = 5
const WAY_SLACK = 0.05

/** 막힌 앞을 비켜 갈 때 살피는 각도와 거리, 미끄러지는 빠르기 */
const DODGES = [0.5, 0.9, 1.3, 1.6, 2] as const
/** 옆을 살피는 크기와 거리 */
const DODGE_SIZE = 0.6
const DODGE_SIDE = [0.6, 1.3] as const
/** 스스로 멈추는 범위보다 이만큼 앞에 있는 것까지 비켜 간다. */
const DODGE_EARLY = 0.3
const DODGE_PACE = 6

/** 파고들었는지 볼 때, 우주선 충돌체의 절반 크기에서 줄이는 만큼 */
const PARED = 0.06
/** 파고든 우주선을 꺼낼 때 살피는 거리 */
const UNSTICK = [0.1, 0.2, 0.35, 0.55, 0.8, 1.2, 1.7] as const

/**
 * 이만큼(초) 지나도록 그만큼(칸, 라디안) 벗어나지 못하면 끼인 것으로 치고,
 * 몸통이 돌고도 조금 남는 자리로 옮긴다.
 */
const JAMMED = 0.3
const STUCK = [0.15, 0.08] as const
const ROOMY = 0.08

type Turn = { x: number; y: number; z: number; w: number }

const facingOf = ({ x, y, z, w }: Turn): number =>
    Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + z * z))

/** 우주선과 길이 산, 나무, 건축물에 걸리지 않게 한다. */
export class Hull implements Ground {
    /** 막힌 앞을 비켜 가는 쪽. 1은 왼쪽, -1은 오른쪽이다. */
    private side = 0
    /** 돌라는데 돌지 못한 시간(초)과, 그동안 머문 자리와 방향 */
    private jammed = 0
    private was = { x: 0, z: 0, facing: 0 }
    /** 마지막으로 아무것도 파고들지 않았던 자리와 방향 */
    private last = { x: 0, z: 0, turn: { ...LEVEL } as Turn }

    constructor(
        private readonly physics: IPhysicsService,
        private readonly body: RigidBody,
        private readonly bounds: Bounds,
    ) {}

    // ---------- 길이 지날 자리 ----------

    free([x, z]: Point, size = WAY_WIDE): boolean {
        const ball = new this.physics.rapier.Ball(size)
        return !this.touches({ x, y: WAY_HEIGHT, z }, LEVEL, ball)
    }

    open(a: Point, b: Point, wide = WAY_WIDE): boolean {
        const length = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (length < 0.01) return true
        const parts = Math.ceil(length / WAY_PART)
        const dx = (b[0] - a[0]) / parts
        const dz = (b[1] - a[1]) / parts
        const ball = new this.physics.rapier.Ball(wide - WAY_SLACK)
        for (let i = 0; i < parts; i++) {
            // castShape는 거리만큼 둘레의 것도 함께 잡는다. 빠르기를 키우고 거리를
            // 줄여야 지나가는 자리만 살핀다.
            const hit = this.physics.castShape(
                { x: a[0] + dx * i, y: WAY_HEIGHT, z: a[1] + dz * i },
                LEVEL,
                { x: dx / WAY_SLACK, y: 0, z: dz / WAY_SLACK },
                ball,
                WAY_SLACK,
                WALLS,
                this.body,
            )
            if (hit) return false
        }
        return true
    }

    /** 둘레에서 가장 가까운 빈자리 */
    clearing([x, z]: Point, size = WAY_WIDE): Point | null {
        for (let reach = 0.3; reach <= 3; reach += 0.3) {
            for (let i = 0; i < 16; i++) {
                const angle = (i / 16) * Math.PI * 2
                const at: Point = [
                    x + Math.cos(angle) * reach,
                    z + Math.sin(angle) * reach,
                ]
                if (this.free(at, size)) return at
            }
        }
        return null
    }

    // ---------- 우주선 ----------

    /**
     * 앞이 막혀 멈출 때 앞으로 미는 힘도 지운다. 조종 쪽은 빠르기만 0으로 만들어,
     * 그동안 쌓인 힘이 뱃머리를 물체 안으로 천천히 밀어 넣는다.
     */
    halt(): void {
        if (!this.bounds.stopped) return
        const facing = facingOf(this.body.rotation())
        const ahead = ({ x, z }: { x: number; z: number }) =>
            x * Math.cos(facing) - z * Math.sin(facing)
        if (ahead(this.body.userForce()) > 0) this.body.resetForces(true)
        if (ahead(this.body.linvel()) > 0) {
            this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
        }
    }

    /** 나무나 바위에 막힌 채 계속 나아가려 하면, 트인 쪽으로 미끄러지게 한다. */
    dodge(delta: number, ship: Vector3, pushing: boolean): void {
        const { x: vx, z: vz } = this.body.linvel()
        if (!pushing || Math.hypot(vx, vz) > 1.5) {
            this.side = 0
            return
        }
        const { x, y, z, w } = this.body.rotation()
        const turn = { x, y, z, w }
        const facing = facingOf(turn)
        const ball = new this.physics.rapier.Ball(DODGE_SIZE)
        const closed = (angle: number) =>
            DODGE_SIDE.some((reach) => {
                const spot = {
                    x: ship.x + Math.cos(facing + angle) * reach,
                    y: ship.y,
                    z: ship.z - Math.sin(facing + angle) * reach,
                }
                return this.touches(spot, LEVEL, ball)
            })
        if (!this.stopped(ship, facing, turn)) return
        // 몸통이 닿을 자리로 비켜 가면, 바로 꺼내져 제자리에서 떨게 된다.
        const hull = this.shape()
        const step = DODGE_PACE * delta
        const spotAt = (angle: number) => ({
            x: ship.x + Math.cos(facing + angle) * step,
            y: ship.y,
            z: ship.z - Math.sin(facing + angle) * step,
        })
        // 한번 고른 쪽을 지켜, 두 쪽 사이에서 떨지 않게 한다.
        const sides = this.side ? [this.side] : [1, -1]
        for (const angle of DODGES) {
            const side = sides.find(
                (side) =>
                    !closed(angle * side) &&
                    !this.touches(spotAt(angle * side), turn, hull),
            )
            if (!side) continue
            this.side = side
            const { x, z } = spotAt(angle * side)
            ship.x = x
            ship.z = z
            this.body.setTranslation({ x: ship.x, y: ship.y, z: ship.z }, true)
            return
        }
        this.side = 0
    }

    /**
     * 나무의 충돌체는 속이 빈 껍데기라, 화면이 끊길 때 가지 안으로 들어가면
     * 위아래로 눌려 돌지도 못한다. 들어간 것을 보면 바로 밖으로 꺼낸다.
     */
    unstick(ship: Vector3): void {
        const { x, y, z, w } = this.body.rotation()
        const turn = { x, y, z, w }
        const hull = this.shape()
        if (!this.touches(ship, turn, hull)) {
            this.last = { x: ship.x, z: ship.z, turn }
            return
        }
        const back = Math.atan2(this.last.z - ship.z, this.last.x - ship.x)
        for (const reach of UNSTICK) {
            for (let i = 0; i < 16; i++) {
                // 들어오기 전에 있던 쪽부터 좌우로 번갈아 넓혀 간다.
                const off = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * (Math.PI / 8)
                const spot = {
                    x: ship.x + Math.cos(back + off) * reach,
                    y: ship.y,
                    z: ship.z + Math.sin(back + off) * reach,
                }
                if (this.touches(spot, turn, hull)) continue
                this.pull(ship, spot.x, spot.z)
                return
            }
        }
        this.body.setRotation(this.last.turn, true)
        this.pull(ship, this.last.x, this.last.z)
    }

    /** 좁은 틈에 끼어 돌라는데도 돌지 못하면, 돌 만큼 넓은 자리로 옮긴다. */
    loosen(delta: number, ship: Vector3, turning: boolean): void {
        // 끼이면 비켜 가는 것과 꺼내는 것이 번갈아 일어나 제자리에서 떤다.
        // 그래서 빠르기가 아니라, 한동안 얼마나 벗어났는지를 본다.
        const was = this.was
        const facing = facingOf(this.body.rotation())
        const freed =
            Math.abs(Math.sin(facing - was.facing)) > STUCK[1] ||
            Math.hypot(ship.x - was.x, ship.z - was.z) > STUCK[0]
        if (!turning || freed) {
            this.was = { x: ship.x, z: ship.z, facing }
            this.jammed = 0
            return
        }
        this.jammed += delta
        if (this.jammed < JAMMED) return
        this.jammed = 0
        const { body } = this.bounds
        const room = Math.hypot(body.x, body.z) + ROOMY
        const spot = this.clearing([ship.x, ship.z], room)
        if (spot) this.pull(ship, ...spot)
    }

    private pull(ship: Vector3, x: number, z: number): void {
        const { body } = this
        ship.x = x
        ship.z = z
        body.setTranslation({ x, y: ship.y, z }, true)
        // 도는 힘은 남긴다. 함께 멈추면 돌아서 빠져나오려는 것을 막게 된다.
        body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }

    /** 파고들었는지 볼 때 쓰는 몸통 */
    private shape(): Shape {
        const { x, z } = this.bounds.body
        return new this.physics.rapier.Cuboid(x - PARED, 0.1, z - PARED)
    }

    /** 우주선이 스스로 멈추는 범위와 그 조금 앞에 무언가 있는지 */
    private stopped(ship: Vector3, facing: number, turn: Turn): boolean {
        const { front } = this.bounds
        const reach = front.forward + DODGE_EARLY / 2
        const spot = {
            x: ship.x + Math.cos(facing) * reach,
            y: ship.y + front.up,
            z: ship.z - Math.sin(facing) * reach,
        }
        const box = new this.physics.rapier.Cuboid(
            front.x + DODGE_EARLY / 2,
            front.y,
            front.z,
        )
        return this.touches(spot, turn, box)
    }

    /** 그 자리에 놓으면 무엇과 겹치는지 */
    private touches(
        at: { x: number; y: number; z: number },
        turn: Turn,
        shape: Shape,
    ): boolean {
        const hit = this.physics.castShape(
            { x: at.x, y: at.y, z: at.z },
            turn,
            { x: 0, y: 1, z: 0 },
            shape,
            TOUCH,
            WALLS,
            this.body,
        )
        return hit !== null
    }
}
