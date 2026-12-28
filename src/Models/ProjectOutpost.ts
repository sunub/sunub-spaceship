import type { RigidBody } from "@dimforge/rapier3d-compat"
import gsap from "gsap"
import { inject, injectable } from "inversify"
import { uniform, vec3 } from "three/tsl"
import {
    CircleGeometry,
    Color,
    DoubleSide,
    Group,
    Mesh,
    MeshBasicMaterial,
    MeshBasicNodeMaterial,
    TorusGeometry,
} from "three/webgpu"
import { GAME_CONTEXT } from "@/core/DI/DITypes"
import type { EventBus } from "@/core/EventBus/EventBus"
import { GameEvents } from "@/core/EventBus/EventBusType"
import type { ProjectData } from "@/core/ProjectRegistry"
import type { Audio } from "@/Environment/Audio"
import type { ISceneManager } from "@/Services/ISceneManager"
import type { IGameObject } from "../Services/IGameObject"
import { ProjectHUD } from "../UI/ProjectHUD"
import { TriggerRegion } from "./Area/TriggerRegion"

/** 보이는 원과 진입 판정이 함께 쓰는 반지름 */
const ZONE_RADIUS = 4.5
const LABEL_HEIGHT = 4
const IDLE_FLOOR_OPACITY = 0.1
const ACTIVE_FLOOR_OPACITY = 0.2
/** 활성화된 원이 판정 범위나 이웃 구역을 넘지 않을 만큼만 키운다. */
const ACTIVE_SCALE = 1.05
const PULSE_END_SCALE = 1.12

@injectable()
export class ProjectOutpost implements IGameObject {
    private trigger!: TriggerRegion
    private hud!: ProjectHUD
    private mesh: Group = new Group()
    private isAttachedToScene: boolean = false

    private floorPlane!: Mesh
    private idleBorderMesh!: Mesh

    // Animation control
    private pulseTween: gsap.core.Tween | null = null
    private idleTween: gsap.core.Tween | null = null

    private pulseGeometry!: TorusGeometry

    private projectData!: ProjectData
    private isSetup: boolean = false

    constructor(
        @inject(GAME_CONTEXT.MANAGER.SceneManager)
        private readonly sceneManager: ISceneManager,
        @inject(GAME_CONTEXT.CORE.Audio) private readonly audio: Audio,
        @inject(GAME_CONTEXT.CORE.EventBus) private readonly eventBus: EventBus,
    ) {}

    public setup(projectData: ProjectData): void {
        this.projectData = projectData
        this.mesh.position.copy(projectData.position)
        this.mesh.position.y = 0.05
        this.mesh.name = projectData.title

        this.setupVisuals()
        this.setupHUD()
        this.setupTrigger()

        this.isSetup = true
    }

    private setupVisuals(): void {
        // 1. Floor Plane
        const segments = 64
        const planeGeo = new CircleGeometry(ZONE_RADIUS, segments)
        const planeMat = new MeshBasicMaterial({
            color: 0x00ffff,
            transparent: true,
            opacity: IDLE_FLOOR_OPACITY,
            side: DoubleSide,
            depthWrite: false,
        })
        this.floorPlane = new Mesh(planeGeo, planeMat)
        this.floorPlane.rotation.x = -Math.PI / 2
        this.floorPlane.renderOrder = 998
        this.mesh.add(this.floorPlane)

        // 2. Idle Border
        const borderGeo = new TorusGeometry(ZONE_RADIUS, 0.1, 16, 128)
        const uBorderColor = uniform(new Color(0x00ffff))
        const uBorderOpacity = uniform(0.3)
        const uBorderIntensity = uniform(1.5)

        const borderMat = new MeshBasicNodeMaterial()
        borderMat.transparent = true
        borderMat.depthWrite = false
        borderMat.colorNode = vec3(uBorderColor).mul(uBorderIntensity)
        borderMat.opacityNode = uBorderOpacity

        this.idleBorderMesh = new Mesh(borderGeo, borderMat)
        this.idleBorderMesh.rotation.x = -Math.PI / 2
        this.idleBorderMesh.renderOrder = 999
        this.mesh.add(this.idleBorderMesh)

        this.startIdleAnimation(uBorderIntensity, uBorderOpacity)

        // 3. Pulse Geometry Cache
        this.pulseGeometry = new TorusGeometry(ZONE_RADIUS, 0.08, 16, 128)
    }

    private setupHUD(): void {
        this.hud = new ProjectHUD(this.projectData.title)
        this.mesh.add(this.hud.container)
        this.hud.container.position.set(0, LABEL_HEIGHT, 0)
    }

    private setupTrigger(): void {
        this.trigger = new TriggerRegion(
            this.mesh.position.clone(),
            ZONE_RADIUS,
            this.audio,
        )
    }

    async initialize(addToScene: boolean = true): Promise<void> {
        if (!this.isSetup) {
            console.error(
                "[ProjectOutpost] setup() must be called before initialize()",
            )
            return
        }

        console.log(`[ProjectOutpost] Initializing: ${this.projectData.title}`)

        if (addToScene) {
            this.attachToScene()
        }

        this.trigger.on("enter", () => {
            console.log(`[ProjectOutpost] Enter: ${this.projectData.title}`)
            this.animateTransition(true)
            this.hud.setActive(true)
            this.startPulseEffect()
        })

        this.trigger.on("exit", () => {
            console.log(`[ProjectOutpost] Exit: ${this.projectData.title}`)
            this.animateTransition(false)
            this.hud.setActive(false)
            this.stopPulseEffect()
        })

        this.hud.onInteract(() => {
            this.eventBus.emit(GameEvents.PROJECT_INTERACTION_REQUESTED, {
                project: this.projectData,
            })
        })
    }

    public attachToScene(): void {
        if (this.isAttachedToScene) {
            return
        }

        this.sceneManager.add(this.mesh)
        this.isAttachedToScene = true
    }

    public setVisible(visible: boolean): void {
        this.mesh.visible = visible
    }

    private startIdleAnimation(uIntensity: any, uOpacity: any) {
        this.idleTween = gsap.to(uIntensity, {
            value: 6.0,
            duration: 2.0,
            yoyo: true,
            repeat: -1,
            ease: "sine.inOut",
        })

        gsap.to(uOpacity, {
            value: 0.6,
            duration: 2.0,
            yoyo: true,
            repeat: -1,
            ease: "sine.inOut",
        })
    }

    private animateTransition(isEnter: boolean) {
        if (isEnter) {
            gsap.to(this.floorPlane.scale, {
                x: ACTIVE_SCALE,
                y: ACTIVE_SCALE,
                duration: 0.6,
                ease: "power2.out",
            })
            gsap.to(this.floorPlane.material, {
                opacity: ACTIVE_FLOOR_OPACITY,
                duration: 0.6,
            })
            gsap.to(this.idleBorderMesh.scale, {
                x: ACTIVE_SCALE,
                y: ACTIVE_SCALE,
                duration: 0.6,
                ease: "power2.out",
            })
        } else {
            gsap.to(this.floorPlane.scale, {
                x: 1,
                y: 1,
                duration: 0.4,
                ease: "power2.in",
            })
            gsap.to(this.floorPlane.material, {
                opacity: IDLE_FLOOR_OPACITY,
                duration: 0.4,
            })
            gsap.to(this.idleBorderMesh.scale, {
                x: 1,
                y: 1,
                duration: 0.4,
                ease: "power2.in",
            })
        }
    }

    private startPulseEffect() {
        if (this.pulseTween) return

        this.pulseTween = gsap.to(
            {},
            {
                duration: 0.4,
                repeat: -1,
                onRepeat: () => this.spawnPulseRing(),
                onStart: () => this.spawnPulseRing(),
            },
        )
    }

    private stopPulseEffect() {
        if (this.pulseTween) {
            this.pulseTween.kill()
            this.pulseTween = null
        }
    }

    private spawnPulseRing() {
        const uColor = uniform(new Color(0x00ffff))
        const uOpacity = uniform(0)
        const uIntensity = uniform(1.0)

        const material = new MeshBasicNodeMaterial()
        material.transparent = true
        material.depthWrite = false
        material.depthTest = false
        material.colorNode = vec3(uColor).mul(uIntensity)
        material.opacityNode = uOpacity

        const ring = new Mesh(this.pulseGeometry, material)
        ring.rotation.x = -Math.PI / 2
        ring.position.set(0, 0, 0)
        ring.renderOrder = 999
        ring.scale.setScalar(ACTIVE_SCALE)

        this.mesh.add(ring)

        const lifeTime = 2.0

        gsap.to(ring.position, {
            y: 2.5,
            duration: lifeTime,
            ease: "none",
        })

        gsap.to(ring.scale, {
            x: PULSE_END_SCALE,
            y: PULSE_END_SCALE,
            duration: lifeTime,
            ease: "power1.out",
        })

        const tl = gsap.timeline({
            onComplete: () => {
                // Check if mesh still exists/part of scene to avoid errors?
                if (this.mesh) {
                    this.mesh.remove(ring)
                }
                material.dispose()
            },
        })

        tl.to(uOpacity, { value: 0.8, duration: 0.4, ease: "power2.out" }, 0)
        tl.to(uIntensity, { value: 15.0, duration: 0.4, ease: "power2.out" }, 0)
        tl.to(
            uOpacity,
            { value: 0, duration: lifeTime - 0.4, ease: "power2.in" },
            0.4,
        )
        tl.to(
            uIntensity,
            { value: 1.0, duration: lifeTime - 0.4, ease: "power2.in" },
            0.4,
        )
    }

    setTrackingTarget(shipBody: RigidBody) {
        if (!shipBody) return
        this.trigger.setTargetBody(shipBody)
    }

    get data(): ProjectData {
        return this.projectData
    }
    get isInside(): boolean {
        return this.trigger.isActive
    }

    update(_deltaTime: number): void {
        this.trigger.update()
    }

    dispose(): void {
        this.stopPulseEffect()
        if (this.idleTween) this.idleTween.kill()

        this.pulseGeometry.dispose()

        if (this.sceneManager) {
            this.sceneManager.remove(this.mesh)
        }
        if (this.trigger) {
            this.trigger.dispose()
        }
    }

    public setOnInteraction(callback: () => void) {
        this.hud.onInteract(callback)
    }
}
