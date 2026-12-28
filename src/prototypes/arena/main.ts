import type { RigidBody } from "@dimforge/rapier3d-compat"
import type { ICameraService } from "@/Camera/instances/ICameraService"
import { GAME_CONTEXT } from "@/core/DI/DITypes"
import { DIContainer } from "@/core/DI/inversify.config"
import type { EventBus } from "@/core/EventBus/EventBus"
import { GameEvents } from "@/core/EventBus/EventBusType"
import type { Physics } from "@/core/Physics"
import type { ProjectData } from "@/core/ProjectRegistry"
import type { InputManager } from "@/Inputs/InputManager"
import type { EnvironmentManager } from "@/Manager/EnvironmentManager"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import type { IProjectManager } from "@/Services/IProjectManager"
import type { ISceneManager } from "@/Services/ISceneManager"
import type { IWorldManager } from "@/Services/IWorldManager"
import { Field } from "./Field"
import { setTurning, TURNING, type Turning } from "./turning"

const { CORE, MANAGER, SERVICE } = GAME_CONTEXT

const world = DIContainer.get<IWorldManager>(MANAGER.WorldManager)
const scene = DIContainer.get<ISceneManager>(MANAGER.SceneManager)
const physics = DIContainer.get<IPhysicsService>(SERVICE.PhysicsService)
const engine = () => DIContainer.get<Physics>(CORE.Physics).world
const turn = (turning: Turning) => setTurning(world, turning)

/**
 * 기존 필드에 둘레의 무한한 바닥과 경기장, 길 안내를 더한다.
 * 기존 코드는 고치지 않으며, 게임을 시작하기 전에 한 번 부른다.
 */
export function addVoyage(): void {
    const environment = DIContainer.get<EnvironmentManager>(
        MANAGER.EnvironmentManager,
    )
    const field = new Field({
        scene,
        camera: DIContainer.get<ICameraService>(CORE.Camera),
        physics,
        engine,
        world,
        projects: DIContainer.get<IProjectManager>(MANAGER.ProjectManager),
        input: DIContainer.get<InputManager>(MANAGER.InputManager),
        fog: () => environment.fog,
    })
    world.addGameObject(field)
    const bus = DIContainer.get<EventBus>(CORE.EventBus)
    // 구역을 여는 신호를 가로채, 예전 창 대신 기록과 같은 모양의 창을 연다.
    const emit = bus.emit.bind(bus)
    bus.emit = (event, payload) => {
        if (event !== GameEvents.PROJECT_INTERACTION_REQUESTED) {
            return emit(event, payload)
        }
        field.visit((payload as { project: ProjectData }).project)
    }
    bus.on(GameEvents.PLAYER_READY, ({ spaceshipRigidBody }) => {
        field.setBody(spaceshipRigidBody)
        turn(TURNING)
        // 값을 정할 때까지 개발 서버에서는 늘 띄운다. 빌드한 화면에는 나오지 않는다.
        if (import.meta.env.DEV) void tune(field, spaceshipRigidBody)
    })
}

/** 길과 조종, 충돌 범위를 맞춰 보는 창과, 물리 엔진의 모양을 그리는 선을 연다. */
async function tune(field: Field, ship: RigidBody): Promise<void> {
    const { bounds } = field
    if (!bounds) return
    const [{ BoundsView }, { openTunePane }] = await Promise.all([
        import("./BoundsView"),
        import("./TunePane"),
    ])
    const view = new BoundsView(physics, engine(), ship, bounds)
    scene.add(view.group)
    world.addGameObject(view)
    openTunePane(field.path, turn, bounds, view)
}
