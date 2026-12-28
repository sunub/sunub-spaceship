import { inject, injectable } from "inversify"
import {
    ColorManagement,
    DepthTexture,
    HalfFloatType,
    NoToneMapping,
    type Object3D,
    RenderTarget,
    type TextureDataType,
    Vector2,
} from "three/webgpu"
import type { ICameraService } from "@/Camera/instances/ICameraService"
import type { Game } from "@/core/Game"
import type { Lighting } from "@/core/Lighting"
import type { Rendering } from "@/core/Rendering"
import type { Audio } from "@/Environment/Audio"
import type { EnvironmentManager } from "@/Manager/EnvironmentManager"
import { MeshDefaultMaterial } from "@/Materials/MeshDefaultMaterial"
import type { GameLoop } from "@/Services/GameLoop"
import type { IPhysicsEngine } from "@/Services/IPhysicsEngine"
import type { IResourceService } from "@/Services/IResouceService"
import type { IWorldManager } from "@/Services/IWorldManager"
import { entrySources, modelSources, textureSources } from "@/sources"
import { PerformanceTracker } from "@/utils/PerformanceTracker"
import type { Source } from "@/utils/Resources"
import { GAME_CONTEXT } from "./DI/DITypes"
import type { IDOMService } from "./DOMManger"
import type { Entry } from "./Entry"
import { showFailure } from "./Entry/failure"
import type { Scene } from "./Scene"

@injectable()
export class GameBootstrapper {
    private benchmarkLongTasks: { duration: number; startTime: number }[] = []

    constructor(
        @inject(GAME_CONTEXT.CORE.Camera) private camera: ICameraService,
        @inject(GAME_CONTEXT.MANAGER.WorldManager)
        private worldManager: IWorldManager,
        @inject(GAME_CONTEXT.MANAGER.DOMManager)
        private domManager: IDOMService,
        @inject(GAME_CONTEXT.SERVICE.ResourceService)
        private resourceService: IResourceService,
        @inject(GAME_CONTEXT.CORE.Physics) private physics: IPhysicsEngine,

        @inject(GAME_CONTEXT.CORE.Rendering) private rendering: Rendering,
        @inject(GAME_CONTEXT.CORE.Lighting) private lighting: Lighting,
        @inject(GAME_CONTEXT.CORE.Game) private game: Game,
        @inject(GAME_CONTEXT.CORE.Entry) private entry: Entry,

        @inject(GAME_CONTEXT.CORE.GameLoop) private gameLoop: GameLoop,

        @inject(GAME_CONTEXT.CORE.Audio) private audio: Audio,
        @inject(GAME_CONTEXT.MANAGER.EnvironmentManager)
        private environmentManager: EnvironmentManager,
        @inject(GAME_CONTEXT.CORE.Scene) private scene: Scene,
    ) {}

    public async run() {
        console.log("🚀 System Booting...")
        this.resourceService.items = {}
        this.setupBenchmarkObserver()

        // Phase 1: 필수 시스템 초기화
        await this.rendering.setRenderer(this.domManager.canvas)
        this.watchGraphics()
        await this.camera.initialize()
        this.rendering.setCamera(this.camera)
        this.lighting.initialize()
        this.audio.initCriticalAudio()

        await this.runSingleProcessMode()

        // MeshDefaultMaterial는 Floor(terrain) + Fog가 모두 준비되어 있어야 생성 가능합니다.
        // Terrain은 WorldManager에서 먼저 한 번만 초기화한 뒤, 나머지 오브젝트를 생성합니다.
        this.environmentManager.setup()
        await this.worldManager.prepareTerrain()
        this.worldManager.attachPreparedObjects()
        this.worldManager.setWorldVisibility(false)
        MeshDefaultMaterial.setup({
            lighting: this.lighting,
            terrian: this.worldManager.terrain,
            fog: this.environmentManager.fog,
        })

        // Phase 3: 게임 오브젝트 생성 및 환경 설정
        await this.game.prepareGameObjects({
            skipTerrainInitialization: true,
            stageSceneObjects: true,
        })
        this.game.setupEnvironment()

        // Phase 3b: 본 게임 씬 WebGPU 파이프라인 사전 컴파일 (Enter 버튼 활성화 전)
        await this.precompilePreparedGameObjects()
        this.markBootMetric("sunub-precompile-ready")

        // Phase 4: 시작 버튼 활성화 → 클릭 시 게임 시작
        this.entry.enableStartButton(async (quiet) => {
            this.entry.showPreparingLaunchState()
            if (quiet) this.audio.startSilent()
            this.gameLoop.setMode("transition")

            if (process.env.NODE_ENV !== "development") {
                // 버튼 효과음은 즉시 재생 (이미 초기화 완료)
                this.audio.play("button")
            }

            this.game.revealPreparedGameObjects()
            await this.waitForNextFrames(1)
            this.entry.dispose()

            // 카메라 전환 우선 실행 (프레임 확보가 최우선)
            await this.game.startGame()
            this.gameLoop.setMode("full")

            // 전환 완료 후 DOM 조작/이벤트 리스너 등록 수행
            // requestAnimationFrame으로 다음 렌더 프레임에 UI를 표시하여
            // 카메라 전환 이후 확실한 타이밍에 실행합니다.
            this.scheduleNonCriticalStartup(() => {
                this.audio.initNonCriticalAudio()
                this.audio.showDisplay()
                this.audio.showPanel()
                this.audio.handleSoundControl()
            })
        })
        this.markBootMetric("sunub-start-ready")
    }

    /** 그래픽 장치가 끊기면 화면이 멈춘 채로 남는다. 소리도 멈추고 까닭을 알린다. */
    private watchGraphics(): void {
        const { renderer } = this.rendering
        const report = renderer.onDeviceLost
        renderer.onDeviceLost = (info) => {
            report.call(renderer, info)
            this.gameLoop.stop()
            this.audio.systemMute(true)
            void showFailure(true)
        }
    }

    private async runSingleProcessMode() {
        const allSources = this.getAllSources()
        const entrySources = this.getEntrySources()
        const loaderMode = this.getLoaderMode()

        const totalResources = allSources.length + entrySources.length

        const progress = this.createProgressTracker(totalResources)
        const createPhaseProgressHandler = (offset: number) => {
            return (loadCount: number) => {
                progress.update(offset + loadCount)
            }
        }

        PerformanceTracker.startPhase("Entry Load")
        await this.loadResources(
            entrySources,
            0,
            "Entry Load",
            loaderMode,
            createPhaseProgressHandler,
            Math.min(entrySources.length, 6),
        )
        PerformanceTracker.endPhase("Entry Load")

        await this.entry.setupEntryScene()
        this.rendering.setPostProcessing()
        await this.rendering.preparePresentation()
        this.gameLoop.start("entry")
        await this.waitForNextFrames(1)
        this.markBootMetric("sunub-entry-ready")

        const rapierReadyPromise = import("@dimforge/rapier3d-compat").then(
            async (rapierModule) => {
                await rapierModule.init()
                return rapierModule
            },
        )

        PerformanceTracker.startPhase("SingleProcess Load")
        await this.loadResources(
            allSources,
            entrySources.length,
            "SingleProcess Load",
            loaderMode,
            createPhaseProgressHandler,
            6,
        )
        PerformanceTracker.endPhase("SingleProcess Load")
        this.markBootMetric("sunub-resources-loaded")

        const rapierModule = await rapierReadyPromise
        await this.initializePhysics(rapierModule)

        PerformanceTracker.printReport()
    }

    private createProgressTracker(totalCount: number) {
        let latestLoaded = 0
        return {
            update: (loadedCount: number) => {
                const nextLoaded = Math.min(loadedCount, totalCount)
                if (nextLoaded > latestLoaded) {
                    latestLoaded = nextLoaded
                    this.entry.updateProgressUI(latestLoaded, totalCount)
                }
            },
        }
    }

    private async loadResources(
        sources: Source[],
        progressOffset: number,
        resourcePhase: string,
        loaderMode: "parallel" | "generator",
        createPhaseProgressHandler: (
            offset: number,
        ) => (loadCount: number) => void,
        concurrency?: number,
    ) {
        const updatePhaseProgress = createPhaseProgressHandler(progressOffset)
        const sourcesToLoad = this.withBenchmarkCacheBust(
            sources,
            resourcePhase,
            loaderMode,
        )

        if (loaderMode === "generator") {
            let loadedCount = 0
            for await (const _resource of this.resourceService.loadGenerator(
                sourcesToLoad,
                {
                    resourcePhase,
                },
            )) {
                loadedCount++
                updatePhaseProgress(loadedCount)
            }
            return
        }

        await this.resourceService.load(
            sourcesToLoad,
            (loadedCount) => updatePhaseProgress(loadedCount),
            {
                resourcePhase,
                concurrency,
            },
        )
    }

    private async initializePhysics(
        rapierModule: typeof import("@dimforge/rapier3d-compat"),
    ) {
        this.physics.setupRapier(rapierModule)
        await this.physics.initialize()
    }

    private getEntrySources(): Source[] {
        return entrySources
    }

    private getAllSources(): Source[] {
        const interleaved: Source[] = []
        const maxLength = Math.max(modelSources.length, textureSources.length)
        for (let i = 0; i < maxLength; i++) {
            if (i < modelSources.length) {
                interleaved.push(modelSources[i])
            }
            if (i < textureSources.length) {
                interleaved.push(textureSources[i])
            }
        }
        return interleaved
    }

    private getLoaderMode(): "parallel" | "generator" {
        if (typeof window === "undefined") {
            return "parallel"
        }
        const params = new URLSearchParams(window.location.search)
        return params.get("loader") === "generator" ? "generator" : "parallel"
    }

    private withBenchmarkCacheBust(
        sources: Source[],
        resourcePhase: string,
        loaderMode: "parallel" | "generator",
    ): Source[] {
        if (!this.isBenchmarkMode()) {
            return sources
        }

        const params = new URLSearchParams(window.location.search)
        const benchId = params.get("bench") ?? "benchmark"

        return sources.map(([name, type, path, callback], index) => {
            const url = new URL(path, window.location.origin)
            url.searchParams.set(
                "benchAsset",
                `${benchId}-${loaderMode}-${resourcePhase}-${index}`,
            )
            return [name, type, url.pathname + url.search, callback]
        })
    }

    private markBootMetric(name: string): void {
        if (typeof window === "undefined") {
            return
        }
        performance.mark(name)
        const targetWindow = window as any
        if (!targetWindow.__sunubBootMetrics) {
            targetWindow.__sunubBootMetrics = {}
        }
        targetWindow.__sunubBootMetrics[name] = performance.now()

        if (name === "sunub-start-ready" && this.isBenchmarkMode()) {
            this.reportBenchmarkMetrics()
        }
    }

    private setupBenchmarkObserver(): void {
        if (!this.isBenchmarkMode()) {
            return
        }

        this.benchmarkLongTasks = []
        const PerformanceObserverCtor = (window as any).PerformanceObserver
        if (!PerformanceObserverCtor) {
            return
        }

        try {
            const observer = new PerformanceObserverCtor((list: any) => {
                this.benchmarkLongTasks.push(
                    ...list.getEntries().map((entry: PerformanceEntry) => ({
                        startTime: entry.startTime,
                        duration: entry.duration,
                    })),
                )
            })
            observer.observe({ type: "longtask", buffered: true })
        } catch (_) {}
    }

    private reportBenchmarkMetrics(): void {
        const metrics = (window as any).__sunubBootMetrics ?? {}
        const longTaskDurationMs = this.benchmarkLongTasks.reduce(
            (total, entry) => total + entry.duration,
            0,
        )
        const payload = {
            loaderMode: this.getLoaderMode(),
            entryReadyMs: metrics["sunub-entry-ready"] ?? null,
            resourcesLoadedMs: metrics["sunub-resources-loaded"] ?? null,
            startReadyMs: metrics["sunub-start-ready"] ?? null,
            longTaskCount: this.benchmarkLongTasks.length,
            longTaskDurationMs,
        }

        console.info(`[sunub-loader-benchmark] ${JSON.stringify(payload)}`)
    }

    private isBenchmarkMode(): boolean {
        if (typeof window === "undefined") {
            return false
        }
        return new URLSearchParams(window.location.search).has("bench")
    }

    /**
     * Phase 3에서 준비된 본 게임 오브젝트(지형, 산, 풀, 크리스탈, 아웃포스트, 우주선)의
     * WebGPU 셰이더 및 GPURenderPipeline(그림자 파이프라인 포함)을
     * Entry 화면을 오염시키지 않고 비동기로 사전 컴파일합니다.
     *
     * three@0.182.0 WebGPURenderer.compileAsync 동작 기준:
     * - _projectObject는 visible === false 및 frustumCulled 대상(Entry 프러스텀 밖)을 스킵하므로
     *   컴파일 수집 구간 동안만 일시적으로 visible = true, frustumCulled = false를 적용합니다.
     * - PostProcessing(PassNode)은 HalfFloatType(rgba16float) + DepthTexture + renderer.samples,
     *   NoToneMapping + ColorManagement.workingColorSpace로 씬을 렌더링합니다.
     *   동일한 포맷/상태의 오프스크린 RenderTarget으로 컴파일해야 WebGPUBackend.getRenderCacheKey가
     *   일치하여 전환 시 동기 재컴파일이 발생하지 않습니다.
     * - compileAsync는 Promise.all(compilationPromises) 직전까지 동기 실행되므로
     *   await 전에 가시성/frustumCulled/renderer 상태를 즉시 복원하여 진행 중인 GameLoop("entry")의
     *   화면 렌더링 오염을 원천 차단합니다.
     */
    private async precompilePreparedGameObjects(): Promise<void> {
        const renderer = this.rendering.renderer
        const camera = this.camera.getInstance()
        if (!renderer || !camera) {
            return
        }

        const drawingSize = renderer.getDrawingBufferSize(new Vector2())
        const warmupWidth = Math.max(1, Math.floor(drawingSize.width))
        const warmupHeight = Math.max(1, Math.floor(drawingSize.height))

        const depthTexture = new DepthTexture(warmupWidth, warmupHeight)
        depthTexture.isRenderTargetTexture = true
        depthTexture.name = "warmup_depth"

        const rendererWithOutputType = renderer as unknown as {
            getOutputBufferType?: () => TextureDataType
        }
        const outputBufferType =
            typeof rendererWithOutputType.getOutputBufferType === "function"
                ? rendererWithOutputType.getOutputBufferType()
                : HalfFloatType

        const warmupRenderTarget = new RenderTarget(warmupWidth, warmupHeight, {
            type: outputBufferType,
            samples: renderer.samples,
        })
        warmupRenderTarget.texture.name = "warmup_output"
        warmupRenderTarget.depthTexture = depthTexture

        const prevRenderTarget = renderer.getRenderTarget()
        const prevToneMapping = renderer.toneMapping
        const prevOutputColorSpace = renderer.outputColorSpace
        const culledObjects: Object3D[] = []

        // Enter 클릭 시 재부착 비용을 없애기 위해 미리 씬에 부착해 두고 visible = false로 유지
        this.game.attachPreparedGameObjects()

        // compileAsync()가 비동기 createRenderPipelineAsync()를 진행하는 동안
        // GameLoop의 동시 render()가 미완성 파이프라인(undefined)으로 setPipeline()을 호출하지 않도록 일시 중지
        this.rendering.setRenderPaused(true)
        let compilePromise: Promise<void> | undefined
        try {
            await this.rendering.waitForIdle()
            try {
                this.game.setPreparedGameObjectsVisible(true)
                this.scene.updateMatrixWorld(true)

                this.scene.traverseVisible((obj) => {
                    if (obj.frustumCulled) {
                        culledObjects.push(obj)
                        obj.frustumCulled = false
                    }
                })

                renderer.setRenderTarget(warmupRenderTarget)
                renderer.toneMapping = NoToneMapping
                renderer.outputColorSpace = ColorManagement.workingColorSpace

                // three@0.182 WebGPUBackend.finishRender()가 종료된 currentPass를 null로 비우지 않아
                // compileAsync() 중 ViewportTextureNode.copyFramebufferToTexture()가 이미 끝난 패스에
                // .end()를 재호출하는 Dawn 오류를 방지
                const rendererInternals = renderer as unknown as {
                    _renderContexts?: {
                        get: (
                            scene: Scene,
                            cam: typeof camera,
                            rt: RenderTarget,
                            mrt: unknown,
                        ) => unknown
                    }
                    _mrt?: unknown
                    backend?: {
                        get?: (
                            key: unknown,
                        ) => { currentPass?: unknown } | undefined
                    }
                }
                const warmupContext = rendererInternals._renderContexts?.get(
                    this.scene,
                    camera,
                    warmupRenderTarget,
                    rendererInternals._mrt ?? null,
                )
                const warmupContextData = warmupContext
                    ? rendererInternals.backend?.get?.(warmupContext)
                    : undefined
                if (warmupContextData?.currentPass) {
                    warmupContextData.currentPass = null
                }

                compilePromise = renderer.compileAsync(this.scene, camera)
            } finally {
                renderer.setRenderTarget(prevRenderTarget)
                renderer.toneMapping = prevToneMapping
                renderer.outputColorSpace = prevOutputColorSpace

                for (let i = 0; i < culledObjects.length; i++) {
                    culledObjects[i].frustumCulled = true
                }

                this.game.setPreparedGameObjectsVisible(false)
            }

            await compilePromise
        } finally {
            this.rendering.setRenderPaused(false)
            depthTexture.dispose()
            warmupRenderTarget.dispose()
        }
    }

    private async waitForNextFrames(frameCount: number = 1): Promise<void> {
        for (let i = 0; i < frameCount; i++) {
            await new Promise<void>((resolve) => {
                requestAnimationFrame(() => resolve())
            })
        }
    }

    private scheduleNonCriticalStartup(callback: () => void): void {
        const idleCallback = window.requestIdleCallback
        if (typeof idleCallback === "function") {
            idleCallback(() => callback(), { timeout: 500 })
            return
        }

        requestAnimationFrame(() => callback())
    }
}
