import type { Mesh, Object3D } from "three/webgpu"
import type { Floor } from "@/Models"
import type { IGameObject } from "./IGameObject"

export interface IWorldManager {
    terrain: Floor
    gameObjects: (Mesh | IGameObject | Object3D)[]

    prepareTerrain(): Promise<Floor>
    prepareGameObjects(options?: {
        skipTerrainInitialization?: boolean
        addToScene?: boolean
        visible?: boolean
    }): Promise<void>
    attachPreparedObjects(): void
    setWorldVisibility(visible: boolean): void
    addGameObject(gameObject: IGameObject | Mesh | Object3D): void
    updatePhysics(deltaTime: number): void
    update(deltaTime: number): void
    syncVisibilityCulling(): void
}
