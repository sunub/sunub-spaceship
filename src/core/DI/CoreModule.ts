import { ContainerModule } from "inversify"
import { Camera } from "@/Camera"
import type { ICameraService } from "@/Camera/instances/ICameraService"
import { CSSRenderer } from "@/core/CSSRenderer"
import { Game } from "@/core/Game"
import { Lighting } from "@/core/Lighting"
import { Physics } from "@/core/Physics"
import { Rendering } from "@/core/Rendering"
import { Scene } from "@/core/Scene"
import { Audio } from "@/Environment/Audio"
import { GameLoop } from "@/Services/GameLoop"
import type { IPhysicsEngine } from "@/Services/IPhysicsEngine"
import { Entry } from "../Entry/Entry"
import { EventBus } from "../EventBus/EventBus"
import { GameBootstrapper } from "../GameBootstrapper"
import { GAME_CONTEXT } from "./DITypes"

export const CoreModule = new ContainerModule(({ bind }) => {
    bind<GameBootstrapper>(GAME_CONTEXT.CORE.GameBootstrapper).to(
        GameBootstrapper,
    )
    bind<CSSRenderer>(GAME_CONTEXT.CORE.CSSRenderer)
        .to(CSSRenderer)
        .inSingletonScope()
    bind<Lighting>(GAME_CONTEXT.CORE.Lighting).to(Lighting).inSingletonScope()
    bind<Game>(GAME_CONTEXT.CORE.Game).to(Game).inSingletonScope()
    bind<Scene>(GAME_CONTEXT.CORE.Scene).to(Scene).inSingletonScope()
    bind<ICameraService>(GAME_CONTEXT.CORE.Camera).to(Camera).inSingletonScope()
    bind<IPhysicsEngine>(GAME_CONTEXT.CORE.Physics)
        .to(Physics)
        .inSingletonScope()
    bind<Rendering>(GAME_CONTEXT.CORE.Rendering)
        .to(Rendering)
        .inSingletonScope()
    bind<Audio>(GAME_CONTEXT.CORE.Audio).to(Audio).inSingletonScope()
    bind<Entry>(GAME_CONTEXT.CORE.Entry).to(Entry).inSingletonScope()
    bind<EventBus>(GAME_CONTEXT.CORE.EventBus).to(EventBus).inSingletonScope()
    bind<GameLoop>(GAME_CONTEXT.CORE.GameLoop).to(GameLoop).inSingletonScope()
})
