import type * as RAPIER from "@dimforge/rapier3d-compat"

export interface IPhysicsEngine {
    world: RAPIER.World
    rapier: typeof RAPIER | null
    setupRapier(initializedRapier: typeof RAPIER): void
    initialize(): Promise<void>
    step(timestep?: number): void
    update(): void
}
