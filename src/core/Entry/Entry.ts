import { EventEmitter } from "node:events"
import { inject, injectable } from "inversify"
import { Vector3 } from "three/webgpu"
import type { EventBus } from "@/core/EventBus/EventBus"
import { GameEvents } from "@/core/EventBus/EventBusType"
import type { ResourceModel } from "@/Models"
import type { IResourceService } from "@/Services/IResouceService"
import type { ISceneManager } from "@/Services/ISceneManager"
import { GAME_CONTEXT } from "../DI/DITypes"
import { showFailure } from "./failure"
import { Atmosphere } from "./model/Atmosphere"
import { AtmosphereLand } from "./model/AtmosphereLand/AtmosphereLand"
import { AtmosphereTreeLights } from "./model/AtmosphereTreeLights"
import { Background } from "./model/Background"
import { LoadingAnimation } from "./model/LoadingAnimation"
import { Planet } from "./model/Planet"

@injectable()
export class Entry extends EventEmitter {
    public loadingAnimation!: LoadingAnimation
    private gameLoader!: HTMLProgressElement | null
    private loadingPercentage!: HTMLParagraphElement | null
    private assetsRemainingLabel!: HTMLParagraphElement | null
    private assetsLoadedCount!: HTMLParagraphElement | null
    private loadingText!: HTMLParagraphElement | null
    private _sceneObjects: Array<ResourceModel> = []
    private pendingProgress: { current: number; total: number } | null = null
    private progressUpdateQueued = false

    constructor(
        @inject(GAME_CONTEXT.MANAGER.SceneManager)
        private sceneManager: ISceneManager,
        @inject(GAME_CONTEXT.SERVICE.ResourceService)
        private resourceService: IResourceService,
        @inject(GAME_CONTEXT.CORE.EventBus) private eventBus: EventBus,
    ) {
        super()
    }

    public enableStartButton(callback: () => Promise<void>) {
        const button = document.getElementById("entry-button")
        if (button) {
            button.removeAttribute("disabled")
            // 파일을 다 받은 뒤에도 준비가 더 있다. 누를 수 있게 된 다음에 알린다.
            const text = document.getElementById("loading-txt")
            if (text) text.innerText = "Ready to Launch"
            document
                .getElementById("loading-zone")
                ?.setAttribute("aria-busy", "false")

            if (process.env.NODE_ENV === "development") {
                this.startDevelopmentMode(callback)
                return
            }

            button.addEventListener("click", async () => {
                button.setAttribute("disabled", "true")
                try {
                    await callback()
                } catch (error) {
                    console.error(error)
                    await showFailure(true)
                }
            })
        }
    }

    private async startDevelopmentMode(callback: () => Promise<void>) {
        console.log("🚀 Starting in development mode...")
        // 개발 모드에서는 Start 버튼을 자동으로 클릭하여 빠르게 진입할 수 있도록 합니다.
        // 실제 게임에서는 사용자가 Start 버튼을 클릭해야 진입하도록 유지됩니다.
        await callback()
    }

    public updateProgressUI(current: number, total: number) {
        this.pendingProgress = { current, total }
        if (this.progressUpdateQueued) {
            return
        }
        this.progressUpdateQueued = true
        requestAnimationFrame(() => this.flushProgressUI())
    }

    private flushProgressUI() {
        if (!this.gameLoader) {
            this.gameLoader = document.getElementById(
                "game-loader",
            ) as HTMLProgressElement
        }
        if (!this.loadingPercentage) {
            this.loadingPercentage = document.getElementById(
                "loading-percentage",
            ) as HTMLParagraphElement
        }
        if (!this.assetsRemainingLabel) {
            this.assetsRemainingLabel = document.getElementById(
                "assets-remaining-label",
            ) as HTMLParagraphElement
        }
        if (!this.assetsLoadedCount) {
            this.assetsLoadedCount = document.getElementById(
                "assets-loaded-count",
            ) as HTMLParagraphElement
        }
        const { current, total } = this.pendingProgress ?? {
            current: 0,
            total: 0,
        }
        this.progressUpdateQueued = false
        this.pendingProgress = null

        const percent = Math.floor((current / total) * 100)
        if (this.gameLoader) {
            this.gameLoader.value = percent
        }

        if (this.loadingPercentage) {
            this.loadingPercentage.innerText = `${percent}%`
        }

        if (this.assetsRemainingLabel) {
            this.assetsRemainingLabel.innerText = `Assets Remaining: ${total - current}`
        }

        if (this.assetsLoadedCount) {
            this.assetsLoadedCount.innerText = `${current}/${total}`
        }

        if (current >= total) {
            this.loadingAnimation.setLoaded()
        }
    }

    public async setupEntryScene() {
        const objects_pos = new Vector3(0, 39.0, 0)
        this.initializeSceneObjects()
        this.loadingAnimation = new LoadingAnimation(objects_pos)
        await this.loadingAnimation.initialize()
        this.sceneManager.add(this.loadingAnimation.pivotGroup)
        this.sceneManager.add(this.loadingAnimation.instancedMesh)

        const object_initializers_promises = this._sceneObjects.map(
            async (obj) => {
                await obj.initialize()
            },
        )
        await Promise.all(object_initializers_promises)
    }

    public showPreparingLaunchState() {
        const button = document.getElementById("entry-button")
        if (button) {
            button.setAttribute("disabled", "true")
        }

        if (!this.loadingText) {
            this.loadingText = document.getElementById(
                "loading-txt",
            ) as HTMLParagraphElement
        }

        if (this.loadingText) {
            this.loadingText.innerText = "Preparing Launch"
        }
    }

    private initializeSceneObjects() {
        const objects_pos = new Vector3(0, 39.0, 0)
        const objects_scale = new Vector3(0.5, 0.5, 0.5)

        this._sceneObjects = [
            new Planet(
                this.resourceService,
                this.sceneManager,
                objects_pos,
                objects_scale,
            ),
            new Atmosphere(
                this.resourceService,
                this.sceneManager,
                objects_pos,
                objects_scale,
            ),
            new AtmosphereLand(
                this.resourceService,
                this.sceneManager,
                objects_pos,
                objects_scale,
            ),
            new AtmosphereTreeLights(
                this.resourceService,
                this.sceneManager,
                objects_pos,
                objects_scale,
            ),
            new Background(this.resourceService, this.sceneManager),
        ]
    }

    public removeLoadingScreen() {
        const loadingScreen = document.getElementById("loading-screen")
        if (loadingScreen) {
            loadingScreen.style.opacity = "0"
            setTimeout(() => {
                loadingScreen.remove()
            }, 500)
        }
    }

    /**
     * DOM을 페이드 아웃 후 제거하여 reflow 스파이크를 방지합니다.
     * GameLoop에 Entry dispose를 알려 LoadingAnimation GPU 업로드를 스킵합니다.
     */
    public dispose() {
        // EventBus를 통해 GameLoop에 Entry dispose 알림 (순환 의존 방지)
        this.eventBus.emit(GameEvents.ENTRY_DISPOSED, undefined)

        const entrySceneDOM = document.querySelector(
            ".entry-screen",
        ) as HTMLElement | null
        if (entrySceneDOM) {
            // CSS transition으로 페이드 아웃 후 DOM 제거 (대규모 reflow 분산)
            entrySceneDOM.classList.add("leaving")
            entrySceneDOM.style.transition = "opacity 0.3s ease-out"
            entrySceneDOM.style.opacity = "0"
            entrySceneDOM.style.pointerEvents = "none"
            entrySceneDOM.addEventListener(
                "transitionend",
                () => {
                    entrySceneDOM.remove()
                },
                { once: true },
            )
        }

        const loadingZone = document.querySelector(
            "#loading-zone",
        ) as HTMLElement | null
        if (loadingZone) {
            loadingZone.style.transition = "opacity 0.3s ease-out"
            loadingZone.style.opacity = "0"
            loadingZone.style.pointerEvents = "none"
            loadingZone.addEventListener(
                "transitionend",
                () => {
                    loadingZone.remove()
                },
                { once: true },
            )
        }

        this.removeAllListeners()
    }

    public update(delta: number) {
        this._sceneObjects.forEach((obj) => {
            obj.update(delta)
        })
        this.loadingAnimation.update(delta)
    }
}
