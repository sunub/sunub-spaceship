import type { Object3D, PerspectiveCamera, Vector3 } from "three"
import type { OrbitControls } from "three/examples/jsm/Addons.js"
import type { Size } from "@/utils/Size"

export type CameraMode = "orbit" | "follow" | "entry"
export type CustomOrbitControls = OrbitControls & {
    enableKeys?: boolean
}

export interface ICameraRenderable {
    getInstance(): PerspectiveCamera
    getIsTransitioning(): boolean
    handleResize(size: Size): void
}

export interface ICameraControllable {
    getCameraMode(): CameraMode
    setCameraMode(mode: CameraMode): void
    setFollowTargetObject(target: Object3D | null): void
    getFocusTarget(out: Vector3): Vector3

    transitionTo(
        newMode: CameraMode,
        targetOffset: Vector3,
        newTarget: Vector3,
        duration: number,
    ): Promise<void>
    updateTransition(deltaTime: number): void
    stopManualControl(): void

    setFollowMode(target: Object3D, offset: Vector3, lerpSpeed: number): void
}

export interface ICameraLifecycle {
    initialize(): Promise<void>
    update(): void
}

export interface ICameraDebuggable {
    setDebugTarget(x: number, y: number, z: number): void
    setDebugMode(mode: CameraMode): void
}

export interface ICameraService
    extends ICameraRenderable,
        ICameraControllable,
        ICameraLifecycle,
        ICameraDebuggable {}
