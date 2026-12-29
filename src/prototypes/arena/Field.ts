import type { World as Engine, RigidBody } from "@dimforge/rapier3d-compat"
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js"
import {
    cameraPosition,
    Fn,
    float,
    fract,
    max,
    mix,
    normalWorld,
    positionLocal,
    positionWorld,
    screenCoordinate,
    smoothstep,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl"
import {
    type BufferGeometry,
    CatmullRomCurve3,
    Color,
    MathUtils,
    Mesh,
    type MeshBasicMaterial,
    type MeshStandardMaterial,
    type NodeMaterial,
    Object3D,
    Quaternion,
    type UniformNode,
    Vector3,
} from "three/webgpu"
import type { ICameraService } from "@/Camera/instances/ICameraService"
import type { ProjectData } from "@/core/ProjectRegistry"
import type { FixedNightFog } from "@/Environment/Fog"
import type { InputManager } from "@/Inputs/InputManager"
import { InfiniteFloor } from "@/Models/Floor/InfiniteFloor"
import { ImagePlane } from "@/Models/ImagePlane/ImagePlane"
import { Text } from "@/Models/Text/Text"
import type { IGameObject } from "@/Services/IGameObject"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import type { IProjectManager } from "@/Services/IProjectManager"
import type { ISceneManager } from "@/Services/ISceneManager"
import type { IWorldManager } from "@/Services/IWorldManager"
import { ArenaPlay } from "./ArenaPlay"
import type { Point } from "./around"
import { Beacons } from "./Beacons"
import { Bounds, RANGE } from "./bounds"
import { Continent } from "./Continent"
import { type Cue, Guide, type Now, type Say, type Target } from "./Guide"
import { Hud, type Line } from "./Hud"
import { Hull } from "./Hull"
import { Landmarks } from "./Landmarks"
import { CROSSING, coast, ground, offshore, SEA, SHORE } from "./land"
import { COOL, cooled, PALE } from "./looks"
import { PathLight } from "./PathLight"
import { Pulse } from "./Pulse"
import { PLACES, type PlaceId, placeOf, placeOfOutpost, route } from "./places"
import { widen } from "./Terrain"

/** 첫 장면이 끝나는 자리. 우주선이 원래 쓰던 카메라다. */
const ENTRY = new Vector3(8, 27.5, 10)
/**
 * 날아다닐 때는 원래보다 낮게 눕히고, 우주선보다 조금 앞을 본다.
 * 앞이 두 배쯤 멀리 보여서 가고 싶은 곳을 눈으로 고를 수 있다.
 */
const FLY = new Vector3(13, 21, 16.2)
const GAZE = new Vector3(-1.2, 0, -1.5)
/** 다른 장소에 머물 때는 가까이 다가가 그곳을 본다. */
const STAY = new Vector3(8.6, 13.4, 10.8)
const STAY_TALL = new Vector3(11, 18.5, 13.8)
/** 경기장에 있을 때의 카메라 자리 */
const WATCH = new Vector3(10.4, 19.4, 13)
const WATCH_TALL = new Vector3(12.6, 26.5, 15.8)
/** 땅이 나타날 때의 카메라. 우주선 뒤로 물러나 낮게 눕고, 땅 쪽을 본다. */
const VISTA = new Vector3(21.2, 21, 26.5)
/** 세로로 긴 화면에서는 옆이 좁으므로, 경기장이 가운데에 오게 방향을 돌린다. */
const VISTA_TALL = new Vector3(14, 21, 30.8)
const VISTA_AHEAD = 22
/** 세로로 긴 화면에서는 우주선을 더 위에 두어, 아래에 제목이 놓일 자리를 낸다. */
const VISTA_AHEAD_TALL = 14
/** 첫 장면은 우주선 가까이에서 시작한다. */
const CLOSE = new Vector3(4.6, 6.4, 7.2)
const FOLLOW = 0.12
/** 나아가는 쪽을 이만큼(초) 먼저 보여 준다. 방향을 틀 때는 천천히 따라 돈다. */
const LEAD = 0.34
const LEAD_MAX = 4.2
const LEAD_TURN = 1.8

/** 멈춰 서서 길을 볼 때, 길이 뻗어 가는 쪽을 이만큼 더 보여 준다. */
const SHOW_WAY = 4
const WAY_AHEAD = 11
const SHOW_BELOW = 3.6
/** 화면의 아래쪽에 해당하는 방향 */
const BELOW = new Vector3(FLY.x, 0, FLY.z).normalize()
/** 세로로 긴 화면에서는 길을 따라가는 동안 카메라가 이만큼 물러난다. */
const BACK_OFF = 0.26

/** 우주선이 바닥에서 떠 있는 높이 */
const HOVER = 1.15
/** 상륙한 뒤 이만큼 들어오면 눕혔던 카메라를 되돌린다. 산이 앞을 가리기 전이다. */
const VISTA_END = -14
/** 해안까지 이만큼 남을 때마다 앞에서 물결이 밀려온다. 땅이 있다는 첫 낌새다. */
const OMENS = [104, 82, 62] as const
const OMEN_AHEAD = 25
/** 안개의 처음 값과, 땅이 나타날 때의 값 */
const MIST = [-24, 72] as const
const MIST_CLEAR = [-10, 200] as const
/** 장소를 떠난 것으로 치는 여유 */
const LEAVE = 1.2
/** 해안까지 이만큼 남으면 땅이 나타난다. Guide의 값과 같다. */
const SIGHT = 46
/** 바닥의 조작 그림을 옮기는 거리. 처음 화면에서 길의 오른쪽에 놓인다. */
const SIGNS = new Vector3(CROSSING[0][0] + 1.5, SEA + 0.5, CROSSING[0][1] - 1)
/** 다른 건축물과 크기를 맞춘 GitHub 고양이 */
const CAT = { turn: -1.4, size: 1.35 } as const
/** 스스로 날아갈 때의 빠르기(칸/초)와 시간의 한계 */
const CRUISE = 46
const CRUISE_TIME = [1.2, 3.6] as const
/** 경기장에 내릴 때 문 쪽으로 돌기 시작하는 때(0~1). 앞으로만 가도 문을 지나게 된다. */
const FACE_GATE = 0.72

const STEER = matchMedia("(pointer: coarse)").matches
    ? "가고 싶은 쪽을 누르고 있으면 움직입니다"
    : "WASD 키를 누르거나, 가고 싶은 쪽을 길게 누르면 움직입니다"
const AGAIN = matchMedia("(pointer: coarse)").matches
    ? "길 보기를 누르면 빛이 다시 켜집니다"
    : "G 키를 누르면 빛이 다시 켜집니다"
const STILL = matchMedia("(prefers-reduced-motion: reduce)").matches

/** 경기장을 덜 마치고 나온 사람에게 하는 말 */
const ELSEWHERE = matchMedia("(pointer: coarse)").matches
    ? "길 보기를 눌러 다른 곳에 가 보세요"
    : "G 키를 눌러 다른 곳에 가 보세요"
const UNFIXED: Line = {
    text: "서버가 아직 멈춰 있습니다",
    note: `돌아가서 고치거나, ${ELSEWHERE}`,
}
const UNTRIED: Line = {
    text: "경기장 문을 아직 지나지 않았습니다",
    note: `돌아가서 문을 지나 보거나, ${ELSEWHERE}`,
}
const UNFINISHED: Line = {
    text: "경기장에 아직 볼 것이 남았습니다",
    note: `돌아가서 문을 더 지나거나, ${ELSEWHERE}`,
}
const REMIND = 6
/** 경기장을 나와도 방금 한 말은 이만큼 읽을 수 있게 둔다(초). */
const READ = 2.5
/** 안내할 차례가 되면 하는 말과, 보여 주는 시간(초). 0이면 다음 말까지 둔다. */
const WORDS: Record<Say, readonly [Line, number]> = {
    follow: [{ text: "빛을 따라가 보세요", note: STEER }, 0],
    sight: [
        {
            text: "SUNUB",
            note: "직접 만들고 고친 것들이 있는 땅",
            title: true,
        },
        4.5,
    ],
    landed: [{ text: "빛나는 기둥마다 볼 것이 있습니다" }, 3.4],
    first: [
        {
            text: placeOf("arena").name,
            note: "실제 서비스에서 고친 문제를 직접 겪어 보는 경기장",
            name: true,
        },
        5,
    ],
    call: [
        {
            text: "이제 가고 싶은 곳으로 가세요",
            note: matchMedia("(pointer: coarse)").matches
                ? "길 보기를 누르면 가까운 곳까지 빛이 이어집니다"
                : "G 키를 누르면 가까운 곳까지 빛이 이어집니다",
        },
        6,
    ],
    all: [
        {
            text: "모두 둘러보셨습니다",
            note: "장소를 누르면 언제든 다시 갈 수 있습니다",
        },
        6,
    ],
}

/** 우주선을 가리는 나무와 산에 내는 구멍의 반지름. 안쪽은 다 비고, 바깥쪽은 그대로다. */
const HOLE = [1.6, 3.6] as const
/** 길을 가리는 나무를 비우는 정도. 조금 남겨야 나무가 토막 나 보이지 않는다. */
const THIN = 0.72
/** 처음에 권하는 곳 */
const FIRST: PlaceId = "arena"
/** 땅을 내다볼 때 이름이 뜨는 높이 */
const SIGN_HEIGHT = 11

/** 구역의 바닥에 그려진 원. 기존 구역의 코드는 고치지 않는다. */
interface OutpostRing {
    floorPlane: Mesh<BufferGeometry, MeshBasicMaterial>
    idleBorderMesh: Mesh<BufferGeometry, NodeMaterial>
}
const RING_DIM = 0.4

interface Cruise {
    curve: CatmullRomCurve3
    time: number
    length: number
    /** 내리면서 바라볼 곳. 없으면 날아온 쪽을 그대로 본다. */
    face: Vector3 | null
}

export interface World {
    scene: ISceneManager
    camera: ICameraService
    physics: IPhysicsService
    /** 물리 세계도 준비되는 동안 만들어지므로, 필요할 때 받는다. */
    engine: () => Engine
    world: IWorldManager
    projects: IProjectManager
    input: Pick<InputManager, "getPointerPress" | "isAction">
    /** 안개는 첫 화면이 준비되는 동안 만들어지므로, 필요할 때 받는다. */
    fog: () => FixedNightFog
}

/**
 * 입자로 된 무한한 바닥에서 시작해 대륙에 닿고, 장소를 찾아다니기까지를 잇는다.
 * 언제 무엇을 안내할지는 Guide가 정하고, 여기서는 그대로 보여 준다.
 */
export class Field implements IGameObject {
    private readonly guide = new Guide(
        PLACES.map((place) => place.id),
        FIRST,
    )
    readonly path = new PathLight()
    private readonly pulse = new Pulse()
    private readonly hud: Hud
    private readonly play: ArenaPlay
    private floor!: InfiniteFloor
    private continent!: Continent
    private beacons!: Beacons
    private landmarks!: Landmarks
    private body: RigidBody | null = null
    private hull: Hull | null = null
    /** 부딪히는 범위. 우주선이 준비되면 만든다. */
    bounds: Bounds | null = null
    private sky?: Object3D
    private readonly drop = uniform(0)
    private softened = false

    private started = false
    /** 아직 바다를 건너는 중인지, 땅이 나타났는지 */
    private crossing = true
    private sighted = false
    private omens = 0
    private at: PlaceId | null = null
    private away = 0
    private cruise: Cruise | null = null
    /** 지금 놓인 길과, 이름을 말해 준 목적지 */
    private way: Vector3[] = []
    private named: Target | null = null
    /** 남은 시간이 지나면 문구를 거둔다. 0이면 그대로 둔다. */
    private quiet = 0
    /** 지금 보이는 말을 더 읽게 둘 시간(초)과, 그다음에 할 말 */
    private unread = 0
    private next: readonly [Line | null, number] | null = null

    private readonly focus = new Object3D()
    private readonly offset = FLY.clone()
    private readonly close = STAY.clone()
    private readonly wide = VISTA.clone()
    /** 경기장을 보는 정도와, 땅을 내다보는 정도 (0~1) */
    private watch = 0
    private vista = 0
    private faraway = false
    /** 다른 장소에 머무는 정도와 그 자리 */
    private stay = 0
    private readonly stop = new Vector3()
    /** 창에 자리를 내준 정도 */
    private aside = 0
    /** 첫 장면의 카메라가 남아 있는 정도 */
    private entry = 1
    /** 나무의 밝기를 이 값까지만 허락한다. */
    private readonly glare = uniform(2.5)
    /** 우주선의 자리. 이곳을 가리는 나무를 비운다. */
    private readonly seat = uniform(new Vector3())
    /** 장소에 머물 때 카메라에서 우주선까지의 거리. 이보다 앞의 나무를 비운다. */
    private readonly front = uniform(0)

    private readonly ship = new Vector3()
    private readonly was = new Vector3()
    private speed = 0
    private readonly lead = new Vector3()
    private readonly drift = new Vector3()
    /** 길을 따라가는 정도 (0~1). 갈 곳이 화면에 들어오도록 카메라가 물러난다. */
    private guiding = 0
    /** 땅을 내다볼 때 가는 곳 위에 뜨는 이름 */
    private readonly goalText = document.createElement("p")
    private readonly goalSign = new CSS2DObject(this.goalText)
    private readonly now: Now

    constructor(private readonly tools: World) {
        this.hud = new Hud({
            onPath: () => this.call(),
            onLead: (id) => this.run(this.guide.choose(id, this.now)),
            onJump: (id) => this.jump(id),
            onSkip: () => this.skip(),
            onAct: () => this.act(),
            onRecord: (id) => this.hud.openRecord(id, this.play.here),
            seen: (id) => this.guide.seen.has(id),
        })
        this.play = new ArenaPlay(
            (line) => this.say(line),
            () => this.hud.openRecord("arena", this.play.here),
            () => this.run(this.guide.choose("arena", this.now)),
        )
        this.now = {
            delta: 0,
            moving: false,
            offshore: 0,
            at: null,
            away: 0,
            distance: (id) => {
                const [x, z] = placeOf(id).center
                return Math.hypot(this.ship.x - x, this.ship.z - z)
            },
            busy: false,
        }
        window.addEventListener("keydown", (event) => {
            if (event.repeat || this.hud.busy || !this.started) return
            if (event.metaKey || event.ctrlKey || event.altKey) return
            if (event.code === "KeyG") this.call()
            if (event.code === "KeyE" && this.play.here) this.play.act()
        })
    }

    async initialize(addToScene = true): Promise<void> {
        this.floor = new InfiniteFloor({ level: SEA, coast })
        this.continent = new Continent(this.tools.fog())
        this.beacons = new Beacons(PLACES)
        this.landmarks = new Landmarks()
        this.landmarks.buildWalls(this.tools.physics)
        await this.play.load(this.tools.physics)
        if (addToScene) this.attachToScene()
    }

    attachToScene(): void {
        // 땅이 먼저 준비되는 단계에서도 불리므로, 모델이 없으면 다음으로 미룬다.
        const { root } = this.play
        if (!root || root.parent) return
        for (const item of [
            root,
            this.floor.group,
            this.continent.group,
            this.path.group,
            this.pulse.group,
            this.beacons.group,
            this.landmarks.group,
            this.goalSign,
        ]) {
            this.tools.scene.add(item)
        }
        this.goalText.className = "goal-sign"
        this.goalSign.visible = false
    }

    setVisible(visible: boolean): void {
        // 미리 보여 두어야 셰이더가 준비된다. 시작한 뒤에는 차례에 따라 직접 바꾼다.
        const { root } = this.play
        if (!root || this.body) return
        if (!this.softened) this.soften()
        root.visible = visible
        this.floor.group.visible = visible
        this.continent.group.visible = visible
        this.path.group.visible = visible
        this.pulse.group.visible = visible
        this.beacons.group.visible = visible
        this.landmarks.group.visible = visible
    }

    /** 땅에서 먼 바다에 우주선을 세운다. 처음부터 W만 누르면 길을 따라가게 된다. */
    setBody(body: RigidBody): void {
        this.body = body
        const { physics, engine, world } = this.tools
        const hull = body.collider(0)
        this.bounds = new Bounds(hull, this.landmarks, physics, engine(), world)
        this.bounds.fit(RANGE)
        this.hull = new Hull(physics, body, this.bounds)
        this.openShores()
        this.moveSigns()
        this.hushOutposts()
        this.showLand(false)
        this.settle(CROSSING[0], CROSSING[1])
        this.read()
        this.was.copy(this.ship)
        this.play.place(this.ship)
        this.floor.open = 0
        this.floor.update(0, this.ship)
        void this.tools.camera.transitionTo("follow", CLOSE, this.ship, 0)
    }

    updatePhysics(delta: number): void {
        const { body } = this
        const hull = this.hull
        if (!body || !hull || !this.started) return
        if (this.cruise) this.fly(this.cruise, delta)
        this.read()
        // 바닥의 높이를 따라 떠 있는다. 해안에서는 절벽 앞에서 미리 떠오른다.
        const y = ground(this.ship.x, this.ship.z) + HOVER
        body.setTranslation({ x: this.ship.x, y, z: this.ship.z }, true)
        this.ship.y = y
        if (this.cruise) this.play.place(this.ship)
        else {
            const { input } = this.tools
            const pressed = input.getPointerPress().isDown
            const pushing = pressed || input.isAction("MoveForward")
            const turning =
                pressed ||
                input.isAction("TurnLeft") !== input.isAction("TurnRight")
            hull.halt()
            if (!this.play.here) hull.dodge(delta, this.ship, pushing)
            this.play.updatePhysics(delta, body, this.ship)
            this.read()
            hull.unstick(this.ship)
            hull.loosen(delta, this.ship, turning)
        }
    }

    update(delta: number): void {
        if (!this.floor || !this.body) return
        if (!this.started) this.start()
        this.read()
        this.sense(delta)
        this.away = this.path.update(delta, this.ship)
        this.look(delta)
        if (this.cruise) this.pass()
        else this.watchArena()
        this.hud.recordable = this.play.here && !this.play.done
        if (!this.sighted) this.foretell()
        this.run(this.guide.update(this.now))

        this.floor.open = MathUtils.damp(this.floor.open, 1, 1.1, delta)
        this.floor.update(delta, this.ship)
        // 별 하늘은 원점 둘레에만 있다. 먼 바다에서도 둘러싸도록 함께 옮긴다.
        this.sky ??= this.tools.scene.getObjectByName("backgroundGroup")
        this.sky?.position.set(this.ship.x, 10, this.ship.z)
        // 누른 쪽을 가리키는 고리는 땅의 높이에만 그려진다. 바다에서는 내려 준다.
        this.drop.value = this.ship.y - HOVER
        this.continent.update(delta)
        this.point()
        this.beacons.update(delta)
        this.landmarks.update(delta, this.at)
        this.pulse.update(delta)
        this.play.update(delta, this.guide.target === "arena")
        this.frame(delta)
        this.talk(delta)
    }

    private lowerRing(everything: Object3D | null): void {
        const ring = everything?.children.find(
            (item): item is Mesh =>
                item instanceof Mesh && item.renderOrder === 999,
        )
        if (!ring) {
            console.warn("조작 고리를 찾지 못해 높이를 맞추지 않습니다.")
            return
        }
        // 자리는 조작 쪽에서 매번 다시 정하므로, 그릴 때 내린다. 눕힌 판의 z가 위쪽이다.
        const look = ring.material as NodeMaterial
        look.positionNode = positionLocal.add(vec3(0, 0, this.drop))
        look.needsUpdate = true
    }

    /** 길이 이어진 곳을 빛기둥과 이름으로 알린다. */
    private point(): void {
        const { target, seen, step } = this.guide
        const goal = target === "shore" ? null : target
        const advised = seen.has(FIRST) ? null : FIRST
        this.beacons.point(goal, advised)
        this.hud.goal = goal && placeOf(goal).name
        // 이름은 첫 길이 켜질 때부터 보인다. 길이 꺼진 뒤에도 권하는 곳에는 남긴다.
        const named = goal ?? (step === "first" ? advised : null)
        this.goalSign.visible = named !== null && this.vista > 0.3
        if (!named) return
        const { name, center } = placeOf(named)
        this.goalText.textContent = name
        this.goalSign.position.set(center[0], SIGN_HEIGHT, center[1])
    }

    /** 빠르기와, 카메라가 먼저 보여 줄 쪽 */
    private sense(delta: number): void {
        const { lead, ship, was } = this
        const drift = this.drift
        drift.subVectors(ship, was).divideScalar(Math.max(delta, 0.001))
        drift.y = 0
        was.copy(ship)
        this.speed = MathUtils.damp(this.speed, drift.length(), 12, delta)
        drift.multiplyScalar(LEAD).clampLength(0, LEAD_MAX)
        const { guide, path } = this
        const led = guide.target !== null && path.remaining > 1
        this.guiding = MathUtils.damp(this.guiding, led ? 1 : 0, 1.4, delta)
        if (led) {
            path.spot(WAY_AHEAD, drift).sub(ship).setY(0)
            // 비스듬히 내려다보므로 화면 아래쪽은 위쪽의 반도 보이지 않는다.
            // 길이 아래로 뻗을수록 더 많이 내려다본다.
            const down = drift.dot(BELOW) / Math.max(drift.length(), 0.01)
            drift.setLength(SHOW_WAY + SHOW_BELOW * Math.max(down, 0))
        }
        lead.x = MathUtils.damp(lead.x, drift.x, LEAD_TURN, delta)
        lead.z = MathUtils.damp(lead.z, drift.z, LEAD_TURN, delta)
    }

    // ---------- 차례 ----------

    private start(): void {
        this.started = true
        this.hud.start()
        this.hud.crossing = true
    }

    /** Guide가 판단하는 데 필요한 것을 모은다. */
    private look(delta: number): void {
        const { now, ship } = this
        now.delta = delta
        now.moving = this.speed > 1.5
        now.offshore = offshore(ship.x, ship.z)
        now.away = this.guide.target ? this.away : 0
        now.busy = this.hud.busy || this.cruise !== null
        const inside = this.at && placeOf(this.at)
        if (inside && now.distance(inside.id) > inside.reach + LEAVE) {
            this.at = null
            if (inside.id !== "arena") this.say(null)
        }
        if (!this.at && !this.cruise) {
            const near = PLACES.find(
                ({ id, reach }) => now.distance(id) < reach,
            )
            if (near) this.meet(near.id)
        }
        now.at = this.at
    }

    /** 장소에 닿았다. 무엇이 있는 곳인지 말해 준다. */
    private meet(id: PlaceId): void {
        this.at = id
        this.beacons.arrive(id)
        // 경기장은 들어온 다음에 할 일을 스스로 말한다.
        if (id === "arena") return
        const { center, reach } = placeOf(id)
        this.say(this.greeting())
        // 길을 따라온 때에는 길의 빛이 모인 다음에 퍼진다.
        if (this.guide.target !== id) this.pulse.play(...center, reach)
    }

    private run(cues: readonly Cue[]): void {
        for (const cue of cues) {
            switch (cue.type) {
                case "lay":
                    this.way = this.wayTo(cue.to)
                    this.path.lay(this.way)
                    this.name(cue.to)
                    break
                case "arrive":
                    this.greet(cue.at)
                    break
                case "fade":
                    this.path.hide()
                    this.named = null
                    break
                case "sight":
                    this.sight()
                    break
                case "blink":
                    this.beacons.blink()
                    break
                case "say":
                    // 경기장 안에서는 경기장의 말을 가리지 않는다.
                    if (this.play.here) break
                    // 나오면서 하는 말은 경기장의 마지막 말을 읽고 난 다음에 한다.
                    if (cue.say === "call" || cue.say === "all") {
                        this.follow(...this.words(cue.say))
                    } else this.say(...WORDS[cue.say])
            }
        }
        this.hud.showPath(this.guide.target !== null)
    }

    /** 경기장을 덜 마치고 나온 사람에게 다 끝난 것처럼 말하지 않는다. */
    private words(say: "call" | "all"): readonly [Line, number] {
        const left = this.leftover
        return left ? [left, REMIND] : WORDS[say]
    }

    private get leftover(): Line | null {
        if (this.play.down) return UNFIXED
        if (this.play.untried) return UNTRIED
        return this.play.begun ? UNFINISHED : null
    }

    /**
     * 경기장에 들어오고 나가는 것을 살핀다. 속도 때문에 밀려 나오기 쉬우므로, 덜 마치고
     * 나올 때마다 알린다. 다른 곳으로 길을 켜고 나왔으면 떠나려는 것이니 말하지 않는다.
     */
    private watchArena(): void {
        const inside = this.play.here
        this.play.visit(this.ship)
        if (!inside || this.play.here) return
        const left = this.guide.target === null ? this.leftover : null
        this.follow(left, left ? REMIND : 0)
    }

    /** 길을 켜거나 끈다. 바다에서 끄면 갈 곳이 보이지 않으므로 다시 켜는 법을 알린다. */
    private call(): void {
        this.run(this.guide.call(this.now))
        if (!this.crossing) return
        if (this.guide.target) this.say(...WORDS.follow)
        else this.say({ text: "길을 껐습니다", note: AGAIN })
    }

    /** 와 있는 곳에서 할 말 */
    private greeting(): Line | null {
        if (this.play.here) return this.play.greeting()
        if (!this.at || this.at === "arena") return null
        const { name, line } = placeOf(this.at)
        return { text: name, note: line, action: "자세히 보기", name: true }
    }

    /**
     * 부른 길이 어디로 가는지 한 번 말해 준다. 어딘가에 와 있을 때는 그곳의 말과
     * 단추를 가리지 않는다. 가는 곳의 이름은 왼쪽 아래에 늘 보인다.
     */
    private name(to: Target): void {
        if (to === this.named) return
        this.named = to
        if (to === "shore" || this.at || this.play.here) return
        const { name, line } = placeOf(to)
        this.say({ text: name, note: line, name: true }, 3.6)
    }

    /** 구역을 열려고 했다. 아직 멀리 있으면 그곳까지 길을 이어 준다. */
    visit(project: ProjectData): void {
        const id = placeOfOutpost(project.id)
        if (!id || this.cruise || this.crossing) return
        if (this.at === id) this.hud.openRecord(id, false)
        else this.run(this.guide.choose(id, this.now))
    }

    /** 길이 끝나고, 도착한 곳이 신호를 이어받는다. */
    private greet(at: Target): void {
        this.named = null
        if (at === "shore") {
            this.path.arrive()
            this.land()
            return
        }
        const { center, reach } = placeOf(at)
        this.path.arrive(center)
        this.pulse.play(center[0], center[1], reach, this.gathering)
    }

    /** 남은 빛이 모일 때까지 고리가 기다리는 시간(초) */
    private get gathering(): number {
        return this.path.state === "arriving" ? 0.7 : 0
    }

    private land(): void {
        this.pulse.play(this.ship.x, this.ship.z, 7, this.gathering)
        if (!this.crossing) return
        this.sight()
        this.crossing = false
        this.beacons.shown = true
        this.hud.crossing = false
    }

    /** 아직 보이지 않는 땅 쪽에서 물결이 밀려온다. */
    private foretell(): void {
        if (this.now.offshore > (OMENS[this.omens] ?? -1)) return
        this.omens++
        const { x, z } = this.ship
        const ahead = OMEN_AHEAD / Math.hypot(x - SHORE[0], z - SHORE[1])
        this.floor.ripple(
            x + (SHORE[0] - x) * ahead,
            z + (SHORE[1] - z) * ahead,
            1,
        )
    }

    /** 안개가 걷히고, 바닥의 점이 모여 땅이 된다. */
    private sight(): void {
        if (this.sighted) return
        this.sighted = true
        this.showLand(true)
        this.floor.ripple(SHORE[0], SHORE[1], 1)
    }

    private act(): void {
        if (this.play.here) this.play.act()
        else this.tools.projects.handleInteraction()
    }

    // ---------- 옮겨 가기 ----------

    /** 바다를 건너는 차례를 넘긴다. 화면을 끊지 않고 빠르게 날아간다. */
    private skip(): void {
        this.run(this.guide.skip(this.now))
        this.travel("shore")
    }

    private jump(id: PlaceId): void {
        this.run(this.guide.skip(this.now))
        this.travel(id)
    }

    private wayTo(to: Target): Vector3[] {
        const start: Point = [this.ship.x, this.ship.z]
        // 나무에 바짝 붙어 있으면 어느 쪽이나 막힌 것으로 나온다. 먼저 한 발 떼고 살핀다.
        const hull = this.hull
        if (!hull) return []
        const free = hull.free(start) ? null : hull.clearing(start)
        if (!free) return route(this.ship, to, hull)
        const way = route(new Vector3(free[0], 0, free[1]), to, hull)
        return [new Vector3(start[0], 0, start[1]), ...way]
    }

    private travel(to: Target): void {
        const points = this.wayTo(to)
        const last = points[points.length - 1]
        const before = points[points.length - 2]
        const way = last.clone().sub(before).setY(0)
        const face = to === "arena" ? this.play.gateAhead(last, way) : null
        const toward = face ?? last.clone().add(way)
        if (STILL) {
            void this.hud.cover(() => {
                this.depart()
                this.land()
                this.settle([last.x, last.z], [toward.x, toward.z])
                this.read()
                this.play.place(this.ship)
            })
            return
        }
        this.depart()
        const curve = new CatmullRomCurve3(points, false, "centripetal")
        const time = curve.getLength() / CRUISE
        this.cruise = {
            curve,
            time: 0,
            length: MathUtils.clamp(time, ...CRUISE_TIME),
            face,
        }
    }

    /**
     * 있던 곳에서 먼저 나온다. 옮겨 간 다음에 나오면, 경기장의 연결이 도착한 곳까지
     * 늘어나고 그곳에서 할 말도 지워진다.
     */
    private depart(): void {
        if (this.at || this.play.here) this.say(null)
        this.play.leave()
        this.at = null
    }

    private fly(cruise: Cruise, delta: number): void {
        cruise.time += delta
        const t = Math.min(cruise.time / cruise.length, 1)
        const eased = t * t * (3 - 2 * t)
        const spot = cruise.curve.getPointAt(eased)
        const way = cruise.curve.getTangentAt(eased)
        if (cruise.face) {
            const gate = cruise.face.clone().sub(spot).setY(0).normalize()
            way.lerp(gate, MathUtils.smoothstep(eased, FACE_GATE, 1))
        }
        this.settle([spot.x, spot.z], [spot.x + way.x, spot.z + way.z])
        if (t === 1) this.cruise = null
    }

    /** 스스로 날아가는 동안에도 땅이 나타나고 상륙하는 장면은 그대로 보여 준다. */
    private pass(): void {
        const { offshore } = this.now
        if (!this.sighted && offshore < SIGHT) {
            this.sight()
            this.say(...WORDS.sight)
        }
        if (this.crossing && offshore < 0) this.land()
    }

    /** 우주선을 spot에 세우고 toward를 보게 한다. */
    private settle(
        spot: readonly [number, number],
        toward: readonly [number, number],
    ): void {
        const { body } = this
        if (!body) return
        const angle = Math.atan2(spot[1] - toward[1], toward[0] - spot[0])
        const turn = new Quaternion().setFromAxisAngle(
            Object3D.DEFAULT_UP,
            angle,
        )
        const y = ground(...spot) + HOVER
        body.setTranslation({ x: spot[0], y, z: spot[1] }, true)
        body.setRotation(turn, true)
        body.setLinvel({ x: 0, y: 0, z: 0 }, true)
        body.setAngvel({ x: 0, y: 0, z: 0 }, true)
        if (this.started) return
        // 첫 카메라가 우주선의 자리를 보고 움직이므로, 모델도 바로 옮겨 둔다.
        const pivot = this.tools.scene.getObjectByName("ShipPivot")
        pivot?.position.set(spot[0], y, spot[1])
        pivot?.quaternion.copy(turn)
        pivot?.updateMatrixWorld(true)
    }

    private read(): void {
        if (!this.body) return
        const { x, y, z } = this.body.translation()
        this.ship.set(x, y, z)
    }

    // ---------- 땅 ----------

    /** 지금 바닥의 둘레를 막던 보이지 않는 벽을 연다. */
    private openShores(): void {
        const walls = this.tools.world.terrain.rigidBody
        if (!walls) return
        const { ShapeType } = this.tools.physics.rapier
        for (let i = 0; i < walls.numColliders(); i++) {
            const wall = walls.collider(i)
            if (wall.shapeType() === ShapeType.Cuboid) wall.setEnabled(false)
        }
    }

    /** 땅을 비스듬히 볼 때 튀는 것을 가라앉힌다. 셰이더를 준비하기 전에 부른다. */
    private soften(): void {
        const { scene } = this.tools
        const trees = scene.getObjectByName("TreeLightsGroup")
        const rims = scene.getObjectByName("mountainOutlinerModelGroup")
        if (!trees || !rims) return
        this.softened = true
        widen(this.tools)
        this.lowerRing(trees.parent)
        // 나무의 빛이 길과 빛기둥보다 밝지 않게 한다.
        const done = new Set<unknown>()
        const grain = fract(
            fract(screenCoordinate.xy.dot(vec2(0.06711056, 0.00583715))).mul(
                52.9829189,
            ),
        )
        trees.traverse((item) => {
            if (!(item instanceof Mesh)) return
            const look = item.material as NodeMaterial
            if (done.has(look) || !look.outputNode) return
            done.add(look)
            const plain = vec4(look.outputNode)
            // 아래를 보는 면은 보랏빛으로 어둡게 해, 덩어리가 납작해 보이지 않게 한다.
            const up = normalWorld.y.mul(0.5).add(0.5)
            const shade = mix(vec3(0.42, 0.38, 0.82), vec3(1), up)
            const tone = plain.rgb
                .min(this.glare)
                .mul(shade)
                .mul(vec3(0.84, 0.8, 1))
            look.outputNode = Fn(() => {
                // 카메라 바로 앞에 선 나무는 성기게 비워, 보러 온 곳을 가리지 않게 한다.
                const gap = cameraPosition.distance(positionWorld)
                const { front } = this
                const clear = smoothstep(
                    front.mul(0.63),
                    front.mul(0.92).add(0.01),
                    gap,
                )
                const hole = this.hole()
                // 켜진 길을 가리는 나무는 길이 비치는 곳만 옅게 한다.
                const seen = float(1).sub(this.path.hidden().mul(THIN))
                grain.greaterThan(clear.min(hole).min(seen)).discard()
                return vec4(tone, plain.a)
            })()
            look.needsUpdate = true
        })
        // 땅과 함께 높아진 산 뒤로 들어가도 우주선을 놓치지 않게 한다.
        scene.getObjectByName("mountainModelGroup")?.traverse((item) => {
            if (!(item instanceof Mesh)) return
            const look = item.material as NodeMaterial
            if (done.has(look) || !look.outputNode) return
            done.add(look)
            const plain = vec4(look.outputNode)
            look.outputNode = Fn(() => {
                grain.greaterThan(this.hole()).discard()
                return plain
            })()
            look.needsUpdate = true
        })
        // GitHub의 고양이는 보랏빛 땅과 밝기가 같아 묻히므로 조금 밝히고,
        // 옆모습으로는 알아볼 수 없어 카메라 쪽을 보게 한다. 발은 땅에 둔다.
        scene.getObjectByName("GithubGroup")?.traverse((item) => {
            if (!(item instanceof Mesh)) return
            item.geometry.computeBoundingBox()
            const foot = item.geometry.boundingBox?.min.y ?? 0
            item.rotation.y = CAT.turn
            item.position.y += foot * (1 - CAT.size)
            item.scale.multiplyScalar(CAT.size)
            const look = item.material as NodeMaterial
            if (done.has(look) || !look.outputNode) return
            done.add(look)
            const plain = vec4(look.outputNode)
            look.outputNode = vec4(plain.rgb.mul(1.9), plain.a)
            look.needsUpdate = true
        })
        // 떠 있는 수정과 소개의 수정은 청록이 너무 튄다. 이 화면에서만 파랑으로 누른다.
        for (const name of ["FloatCrystalGroup", "CrystalStructureGroup"]) {
            scene.getObjectByName(name)?.traverse((item) => {
                if (!(item instanceof Mesh)) return
                const look = item.material as NodeMaterial
                if (done.has(look)) return
                done.add(look)
                this.cool(look)
            })
        }
        // 산 밑의 그늘은 위에서 볼 때만 그늘이다. 옆에서는 검은 띠로 서 보인다.
        rims.scale.y = 0.04
    }

    /** 우주선을 가리는 것에서 우주선 둘레만 비운다. 1이면 그대로다. */
    private hole() {
        const sight = this.seat.sub(cameraPosition)
        const from = positionWorld.sub(cameraPosition)
        const at = from.dot(sight).div(sight.dot(sight))
        const off = from.sub(sight.mul(at)).length()
        const wide = off.div(at.max(0.05))
        return max(
            smoothstep(HOLE[0], HOLE[1], wide),
            smoothstep(0.93, 0.98, at),
        )
    }

    private cool(look: NodeMaterial | MeshStandardMaterial): void {
        if ("outputNode" in look && look.outputNode) {
            const plain = vec4(look.outputNode)
            look.outputNode = vec4(cooled(plain.rgb), plain.a)
        } else if ("emissive" in look) {
            const { color, emissive } = look
            color.g = Math.min(color.g, MathUtils.lerp(color.r, color.b, COOL))
            // 아주 센 빛은 화면에 옮길 때 초록이 다시 올라와 청록이 된다. 더 낮춘다.
            emissive.g = Math.min(emissive.g, emissive.r)
        }
        look.needsUpdate = true
    }

    /**
     * 구역에 있는 동안 끝없이 솟던 고리를 멈춘다.
     * 도착은 한 번 퍼지는 고리로 알리고, 그 뒤에는 그곳의 물건만 보이게 한다.
     * 바닥의 원은 길과 헷갈리지 않는 색으로 바꾼다.
     */
    private hushOutposts(): void {
        const pale = new Color(PALE)
        for (const outpost of this.tools.projects.outposts) {
            Object.assign(outpost, { startPulseEffect: () => {} })
            // 테두리는 세기가 여섯 배까지 오르므로 그만큼 낮춘다.
            const { floorPlane, idleBorderMesh } =
                outpost as unknown as OutpostRing
            floorPlane.material.color.copy(pale)
            idleBorderMesh.material.colorNode?.traverse((node) => {
                const { value } = node as Partial<UniformNode<Color>>
                if (value instanceof Color) {
                    value.copy(pale).multiplyScalar(RING_DIM)
                }
            })
        }
    }

    /** 바닥에 그려진 조작 그림을 처음 서는 자리 옆으로 옮긴다. */
    private moveSigns(): void {
        for (const item of this.tools.world.gameObjects) {
            if (!(item instanceof ImagePlane || item instanceof Text)) continue
            if (!item.modelGroup) continue
            item.modelGroup.position.add(SIGNS)
            // 좁은 화면에서는 그림이 잘리므로 글로만 알려 준다.
            if (window.innerWidth < 700) item.modelGroup.visible = false
        }
    }

    /** 바다에서는 입자로 된 바닥만 남긴다. */
    private showLand(shown: boolean): void {
        const { world, projects } = this.tools
        for (const item of world.gameObjects) {
            if (item === (this as IGameObject) || "shipPivot" in item) continue
            if (item instanceof ImagePlane || item instanceof Text) continue
            if ("setVisible" in item) item.setVisible?.(shown)
            else if ("visible" in item) item.visible = shown
        }
        projects.setOutpostsVisible(shown)
        if (this.play.root) this.play.root.visible = shown
        this.continent.group.visible = shown
        this.landmarks.group.visible = shown
        this.beacons.shown = false
    }

    // ---------- 화면 ----------

    private frame(delta: number): void {
        // 상륙한 뒤에도 땅 안쪽으로 나아가기 전까지는 그대로 둔다.
        // 어디에 무엇이 있는지 둘러보고, 첫 길이 그려지는 것도 볼 수 있다.
        const near = this.now.offshore > VISTA_END
        const { step } = this.guide
        const resting = this.crossing || step === "land" || step === "first"
        const far = this.sighted && resting && near
        if (STILL) this.cut(far)
        else {
            this.vista = MathUtils.damp(
                this.vista,
                far ? 1 : 0,
                far ? 1.5 : 1.9,
                delta,
            )
        }
        const goal = this.play.here ? 1 : 0
        this.watch = MathUtils.damp(this.watch, goal, 2.4, delta)
        if (Math.abs(this.watch - goal) < 0.002) this.watch = goal

        const lens = this.tools.camera.getInstance()
        const tall = MathUtils.clamp((1.1 - lens.aspect) / 0.5, 0, 1)
        const eye = this.offset.lerpVectors(WATCH, WATCH_TALL, tall)
        eye.lerpVectors(FLY, eye, this.watch)
        const staying = this.at && !this.play.here ? 1 : 0
        if (this.at && staying) {
            const [x, z] = placeOf(this.at).center
            this.stop.set(x, 1, z)
        }
        this.stay = MathUtils.damp(this.stay, staying, 1.6, delta)
        this.close.lerpVectors(STAY, STAY_TALL, tall)
        eye.lerp(this.close, this.stay * (1 - this.watch))
        this.front.value = this.close.length() * this.stay
        this.seat.value.copy(this.ship)
        this.entry = MathUtils.damp(this.entry, 0, 1.3, delta)
        eye.lerp(ENTRY, this.entry)
        // 세로로 긴 화면에서는 옆이 좁아 앞을 덜 내다보고, 길이 켜지면 물러나서 본다.
        eye.multiplyScalar(1 + BACK_OFF * tall * this.guiding * (1 - this.stay))
        const lead = 1 - tall * MathUtils.lerp(0.5, 0.2, this.guiding)
        this.focus.position
            .copy(this.ship)
            .addScaledVector(this.lead, lead * (1 - this.vista))
            .addScaledVector(GAZE, (1 - this.vista) * (1 - this.entry))
            .lerp(this.stop, this.stay * 0.6)
            .lerp(
                this.play.center,
                this.watch * MathUtils.lerp(0.72, 0.45, tall),
            )
        // 오른쪽에 창이 열리면, 보던 건물을 남은 왼쪽의 가운데로 옮긴다.
        const { aside } = this.hud
        this.aside = STILL ? aside : MathUtils.damp(this.aside, aside, 4, delta)
        const slide =
            (this.aside * eye.length() * 0.51) / Math.hypot(eye.x, eye.z)
        this.focus.position.x += eye.z * slide
        this.focus.position.z -= eye.x * slide
        if (this.vista > 0.001) {
            // 땅의 한가운데를 바라보는 쪽으로 눈을 든다.
            const reach = Math.hypot(this.ship.x, this.ship.z)
            const far = MathUtils.lerp(VISTA_AHEAD, VISTA_AHEAD_TALL, tall)
            const ahead = (far * this.vista) / Math.max(reach, 1)
            this.focus.position.x -= this.ship.x * ahead
            this.focus.position.z -= this.ship.z * ahead
            eye.lerp(this.wide.lerpVectors(VISTA, VISTA_TALL, tall), this.vista)
            eye.x += this.ship.x * ahead
            eye.z += this.ship.z * ahead
        }
        this.tools.camera.setFollowMode(this.focus, eye, FOLLOW)

        const fog = this.tools.fog()
        fog.near.value = MathUtils.lerp(MIST[0], MIST_CLEAR[0], this.vista)
        fog.far.value = MathUtils.lerp(MIST[1], MIST_CLEAR[1], this.vista)
        const gather = this.sighted ? 1 : 0
        this.floor.gather = STILL
            ? gather
            : MathUtils.damp(this.floor.gather, gather, 1.2, delta)
        this.continent.glow = Math.max(this.floor.gather * 0.35, this.vista)
        this.beacons.distant = this.vista
        // 경기장 옆의 나무는 경기장과 글자보다 눈에 띄지 않게 한다.
        this.glare.value =
            MathUtils.lerp(0.95, 0.72, this.vista) - this.watch * 0.25
        // 멀리서 본 땅에는 이름표가 한곳에 겹친다.
        this.hud.distant = this.vista > 0.3
        // 가까이에서는 이름표가 화면 끝에 걸리므로 감춘다.
        this.play.named = this.watch < 0.4 && this.vista < 0.3
    }

    /** 움직임을 줄인 화면에서는 카메라를 눕히는 대신, 어두워진 사이에 바꾼다. */
    private cut(far: boolean): void {
        if (far === this.faraway) return
        this.faraway = far
        void this.hud.cover(() => {
            this.vista = far ? 1 : 0
        })
    }

    private say(line: Line | null, seconds = 0): void {
        this.hud.say(line)
        this.quiet = seconds
        this.next = null
        // 단추가 있는 말은 그 자리에서만 쓸모가 있으므로 붙들지 않는다.
        this.unread = line && !line.action ? READ : 0
    }

    /** 방금 한 말을 읽을 시간을 준 다음에 말한다. */
    private follow(line: Line | null, seconds = 0): void {
        if (this.unread <= 0) {
            this.say(line, seconds)
            return
        }
        this.next = [line, seconds]
        this.quiet = this.unread
    }

    private talk(delta: number): void {
        this.unread -= delta
        if (this.quiet <= 0) return
        this.quiet -= delta
        if (this.quiet > 0) return
        const [line, seconds] = this.next ?? [this.greeting(), 0]
        this.say(line, seconds)
    }
}
