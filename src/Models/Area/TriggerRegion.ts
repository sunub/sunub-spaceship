import type { RigidBody } from "@dimforge/rapier3d-compat"
import type { Vector3 } from "three/webgpu"
import type { Audio } from "@/Environment/Audio"
import EventEmitter from "@/utils/EventEmitter"

/** 경계에서 enter/exit가 반복되지 않도록 나갈 때만 더해 주는 여유 거리 */
const EXIT_MARGIN = 0.3

/**
 * 바닥에 놓인 원형 구역.
 * 대상의 중심이 반지름 안에 들어오면 "enter", 벗어나면 "exit"를 보낸다.
 */
export class TriggerRegion extends EventEmitter {
    private isIn: boolean = false
    private targetBody: RigidBody | null = null

    constructor(
        private readonly position: Vector3,
        private readonly radius: number,
        private readonly audio: Audio,
    ) {
        super()
    }

    public get isActive(): boolean {
        return this.isIn
    }

    setTargetBody(body: RigidBody) {
        this.targetBody = body
    }

    update() {
        if (!this.targetBody) return

        const { x, z } = this.targetBody.translation()
        const distance = Math.hypot(x - this.position.x, z - this.position.z)

        if (!this.isIn && distance <= this.radius) {
            this.isIn = true
            this.trigger("enter")
            if (!this.audio.isPlaying("portal")) {
                this.audio.play("portal")
            }
        } else if (this.isIn && distance > this.radius + EXIT_MARGIN) {
            this.isIn = false
            this.trigger("exit")
            if (this.audio.isPlaying("portal")) {
                this.audio.stop("portal")
            }
        }
    }

    dispose() {
        this.targetBody = null
    }
}
