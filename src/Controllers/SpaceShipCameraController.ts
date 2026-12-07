import { inject, injectable } from "inversify"
import { type Object3D, Vector3 } from "three/webgpu"
import type { ICameraControllable } from "@/Camera/instances/ICameraService"
import { GAME_CONTEXT } from "@/core/DI/DITypes"
import type { EventBus } from "@/core/EventBus/EventBus"
import { GameEvents } from "@/core/EventBus/EventBusType"

@injectable()
export class SpaceShipCameraController {
    private _target: Object3D | null = null
    private _offset: Vector3 = new Vector3(8, 20, 10)
    private _lerpSpeed: number = 0.12

    constructor(
        @inject(GAME_CONTEXT.CORE.Camera)
        private readonly camera: ICameraControllable,
        @inject(GAME_CONTEXT.CORE.EventBus) private readonly eventBus: EventBus,
    ) {
        this._setupListeners()
    }

    private _setupListeners(): void {
        this.eventBus.on(GameEvents.KEYBOARD_INPUT, (payload) => {
            if (Math.abs(payload.roll) > 0 || Math.abs(payload.thrust) > 0) {
                this.ensureFollowMode()
            }
        })
    }

    public setTarget(
        target: Object3D,
        offset?: Vector3,
        lerpSpeed?: number,
    ): void {
        this._target = target
        if (offset) this._offset = offset
        if (lerpSpeed !== undefined) this._lerpSpeed = lerpSpeed
    }

    public ensureFollowMode(): void {
        if (!this._target) return

        if (this.camera.getCameraMode() !== "follow") {
            this.camera.setFollowMode(
                this._target,
                this._offset,
                this._lerpSpeed,
            )
        }

        this.camera.stopManualControl()
    }

    public async transitionToFollow(
        target: Object3D,
        offset: Vector3,
        duration: number = 2.0,
    ): Promise<void> {
        this.setTarget(target, offset)
        const targetPos = target.getWorldPosition(new Vector3())
        this.camera.setFollowMode(target, offset, this._lerpSpeed)

        await this.camera.transitionTo("follow", offset, targetPos, duration)
    }
}
