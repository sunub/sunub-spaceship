import { inject, injectable } from "inversify"
import Stats from "three/addons/libs/stats.module.js"
import {
    add,
    Fn,
    float,
    int,
    Loop,
    luminance,
    mix,
    nodeObject,
    pass,
    smoothstep,
    texture,
    uniform,
    uniformArray,
    uv,
    vec4,
} from "three/tsl"
import {
    HalfFloatType,
    Mesh,
    NodeMaterial,
    NodeUpdateType,
    PostProcessing,
    QuadMesh,
    ReinhardToneMapping,
    RendererUtils,
    RenderTarget,
    TempNode,
    Vector2,
    WebGPURenderer,
} from "three/webgpu"
import type { ICameraService } from "@/Camera/instances/ICameraService"
import { GAME_CONTEXT } from "@/core/DI/DITypes"
import type { EventBus } from "@/core/EventBus/EventBus"
import type { ResizeEvent } from "@/core/EventBus/EventBusType"
import { GameEvents } from "@/core/EventBus/EventBusType"
import { TweakPane } from "../Debug/TweakPane"
import { cheapDOF } from "../Passes/CheapDOF"
import type { Size } from "../utils/Size"
import type { Scene } from "./Scene"

const MAX_RENDER_PIXEL_RATIO = 1.5
const BLOOM_MIP_COUNT = 3
const BLOOM_KERNEL_SIZES = [6, 12, 18] as const
const BLOOM_FACTORS = [1.0, 0.6, 0.2]
const BLOOM_ENERGY_SCALE = 5 / 3

const _bloomQuadMesh = new QuadMesh()
const _bloomSize = new Vector2()
const _blurDirectionX = new Vector2(1.0, 0.0)
const _blurDirectionY = new Vector2(0.0, 1.0)
let _bloomRendererState: any

/**
 * BindGroup-stable, 3-mip Bloom node with fused composite.
 *
 * Compared to Three.js's stock BloomNode (5 mips, 12 submits/frame, 10 bindGroup
 * recreations/frame from swapping colorTexture between H/V on shared materials):
 * - Uses dedicated H/V NodeMaterials per mip so bound textures never mutate per frame (0 bindGroup churn).
 * - Uses 3 mips with energy-matched weights (6 blur submits instead of 10).
 * - Fuses the composite sum directly into the final PostProcessing shader (-1 submit/frame).
 */
class OptimizedBloomNode extends TempNode {
    public inputNode: any
    public strength: any
    public radius: any
    public threshold: any
    public smoothWidth: any

    private readonly _renderTargetBright: RenderTarget
    private readonly _renderTargetsHorizontal: RenderTarget[] = []
    private readonly _renderTargetsVertical: RenderTarget[] = []
    private readonly _blurTextures: any[] = []
    private readonly _blurInvSizes: any[] = []
    private _highPassFilterMaterial: NodeMaterial | null = null
    private readonly _separableBlurMaterialsHorizontal: NodeMaterial[] = []
    private readonly _separableBlurMaterialsVertical: NodeMaterial[] = []
    private _lastWidth = 0
    private _lastHeight = 0

    static get type() {
        return "OptimizedBloomNode"
    }

    constructor(inputNode: any, strength = 1, radius = 0, threshold = 0) {
        super("vec4")

        this.inputNode = inputNode
        this.strength = uniform(strength)
        this.radius = uniform(radius)
        this.threshold = uniform(threshold)
        this.smoothWidth = uniform(0.01)

        this._renderTargetBright = new RenderTarget(1, 1, {
            depthBuffer: false,
            type: HalfFloatType,
        })
        this._renderTargetBright.texture.name = "OptimizedBloom.bright"
        this._renderTargetBright.texture.generateMipmaps = false

        for (let i = 0; i < BLOOM_MIP_COUNT; i++) {
            const renderTargetHorizontal = new RenderTarget(1, 1, {
                depthBuffer: false,
                type: HalfFloatType,
            })
            renderTargetHorizontal.texture.name = `OptimizedBloom.h${i}`
            renderTargetHorizontal.texture.generateMipmaps = false
            this._renderTargetsHorizontal.push(renderTargetHorizontal)

            const renderTargetVertical = new RenderTarget(1, 1, {
                depthBuffer: false,
                type: HalfFloatType,
            })
            renderTargetVertical.texture.name = `OptimizedBloom.v${i}`
            renderTargetVertical.texture.generateMipmaps = false
            this._renderTargetsVertical.push(renderTargetVertical)

            this._blurTextures.push(texture(renderTargetVertical.texture))
            this._blurInvSizes.push(uniform(new Vector2()))
        }

        this.updateBeforeType = NodeUpdateType.FRAME
    }

    public setSize(width: number, height: number) {
        if (width === this._lastWidth && height === this._lastHeight) {
            return
        }

        this._lastWidth = width
        this._lastHeight = height

        let resx = Math.max(1, Math.round(width / 2))
        let resy = Math.max(1, Math.round(height / 2))

        this._renderTargetBright.setSize(resx, resy)

        for (let i = 0; i < BLOOM_MIP_COUNT; i++) {
            this._renderTargetsHorizontal[i].setSize(resx, resy)
            this._renderTargetsVertical[i].setSize(resx, resy)
            this._blurInvSizes[i].value.set(1 / resx, 1 / resy)

            resx = Math.max(1, Math.round(resx / 2))
            resy = Math.max(1, Math.round(resy / 2))
        }
    }

    public override updateBefore(frame: any) {
        if (!this._highPassFilterMaterial) {
            return
        }

        const { renderer } = frame

        _bloomRendererState = RendererUtils.resetRendererState(
            renderer,
            _bloomRendererState,
        )

        const size = renderer.getDrawingBufferSize(_bloomSize)
        this.setSize(size.width, size.height)

        // 1. Extract bright areas
        renderer.setRenderTarget(this._renderTargetBright)
        _bloomQuadMesh.material = this._highPassFilterMaterial
        _bloomQuadMesh.name = "Bloom [ High Pass ]"
        _bloomQuadMesh.render(renderer)

        // 2. Separable blur across mips using dedicated H/V materials (immutable textures)
        for (let i = 0; i < BLOOM_MIP_COUNT; i++) {
            renderer.setRenderTarget(this._renderTargetsHorizontal[i])
            _bloomQuadMesh.material = this._separableBlurMaterialsHorizontal[i]
            _bloomQuadMesh.name = `Bloom [ Blur Horizontal - ${i} ]`
            _bloomQuadMesh.render(renderer)

            renderer.setRenderTarget(this._renderTargetsVertical[i])
            _bloomQuadMesh.material = this._separableBlurMaterialsVertical[i]
            _bloomQuadMesh.name = `Bloom [ Blur Vertical - ${i} ]`
            _bloomQuadMesh.render(renderer)
        }

        RendererUtils.restoreRendererState(renderer, _bloomRendererState)
    }

    public override setup(builder: any) {
        const luminosityHighPass = Fn(() => {
            const texel = this.inputNode
            const v = luminance(texel.rgb)
            const alpha = smoothstep(
                this.threshold,
                this.threshold.add(this.smoothWidth),
                v,
            )
            return mix(vec4(0), texel, alpha)
        })

        this._highPassFilterMaterial =
            this._highPassFilterMaterial || new NodeMaterial()
        this._highPassFilterMaterial.fragmentNode =
            luminosityHighPass().context(builder.getSharedContext())
        this._highPassFilterMaterial.name = "OptimizedBloom_highPass"
        this._highPassFilterMaterial.needsUpdate = true

        if (this._separableBlurMaterialsHorizontal.length === 0) {
            for (let i = 0; i < BLOOM_MIP_COUNT; i++) {
                const horizontalInput =
                    i === 0
                        ? this._renderTargetBright.texture
                        : this._renderTargetsVertical[i - 1].texture

                this._separableBlurMaterialsHorizontal.push(
                    this._createSeparableBlurMaterial(
                        builder,
                        BLOOM_KERNEL_SIZES[i],
                        horizontalInput,
                        _blurDirectionX,
                        this._blurInvSizes[i],
                        `OptimizedBloom_h${i}`,
                    ),
                )

                this._separableBlurMaterialsVertical.push(
                    this._createSeparableBlurMaterial(
                        builder,
                        BLOOM_KERNEL_SIZES[i],
                        this._renderTargetsHorizontal[i].texture,
                        _blurDirectionY,
                        this._blurInvSizes[i],
                        `OptimizedBloom_v${i}`,
                    ),
                )
            }
        }

        const bloomFactors = uniformArray(BLOOM_FACTORS)
        const lerpBloomFactor = Fn(([factor, radius]: [any, any]) => {
            const mirrorFactor = float(1.2).sub(factor)
            return mix(factor, mirrorFactor, radius)
        })

        // Fused composite evaluated directly inside the final PostProcessing quad pass
        const compositePass = Fn(() => {
            const color0 = lerpBloomFactor(
                bloomFactors.element(int(0)),
                this.radius,
            ).mul(this._blurTextures[0])
            const color1 = lerpBloomFactor(
                bloomFactors.element(int(1)),
                this.radius,
            ).mul(this._blurTextures[1])
            const color2 = lerpBloomFactor(
                bloomFactors.element(int(2)),
                this.radius,
            ).mul(this._blurTextures[2])

            const sum = color0.add(color1).add(color2)
            return sum.mul(this.strength).mul(float(BLOOM_ENERGY_SCALE))
        })

        return compositePass()
    }

    public override dispose() {
        for (const rt of this._renderTargetsHorizontal) {
            rt.dispose()
        }
        for (const rt of this._renderTargetsVertical) {
            rt.dispose()
        }
        this._renderTargetBright.dispose()

        if (this._highPassFilterMaterial !== null) {
            this._highPassFilterMaterial.dispose()
            this._highPassFilterMaterial = null
        }

        for (const mat of this._separableBlurMaterialsHorizontal) {
            mat.dispose()
        }
        for (const mat of this._separableBlurMaterialsVertical) {
            mat.dispose()
        }
        this._separableBlurMaterialsHorizontal.length = 0
        this._separableBlurMaterialsVertical.length = 0
    }

    private _createSeparableBlurMaterial(
        builder: any,
        kernelRadius: number,
        inputTexture: any,
        directionVec: Vector2,
        invSize: any,
        name: string,
    ): NodeMaterial {
        const coefficients: number[] = []
        const sigma = kernelRadius / 3

        for (let i = 0; i < kernelRadius; i++) {
            coefficients.push(
                (0.39894 * Math.exp((-0.5 * i * i) / (sigma * sigma))) / sigma,
            )
        }

        const colorTexture = texture(inputTexture)
        const gaussianCoefficients = uniformArray(coefficients)
        const direction = uniform(directionVec)
        const uvNode = uv()
        const sampleTexel = (sampleUv: any) => colorTexture.sample(sampleUv)

        const separableBlurPass = Fn(() => {
            const diffuseSum = sampleTexel(uvNode)
                .rgb.mul(gaussianCoefficients.element(int(0)))
                .toVar()

            Loop(
                {
                    start: int(1),
                    end: int(kernelRadius),
                    type: "int",
                    condition: "<",
                },
                ({ i }: { i: any }) => {
                    const x = float(i)
                    const w = gaussianCoefficients.element(i)
                    const uvOffset = direction.mul(invSize).mul(x)
                    const sample1 = sampleTexel(uvNode.add(uvOffset)).rgb
                    const sample2 = sampleTexel(uvNode.sub(uvOffset)).rgb
                    diffuseSum.addAssign(add(sample1, sample2).mul(w))
                },
            )

            return vec4(diffuseSum, 1.0)
        })

        const separableBlurMaterial = new NodeMaterial()
        separableBlurMaterial.fragmentNode = separableBlurPass().context(
            builder.getSharedContext(),
        )
        separableBlurMaterial.name = name
        separableBlurMaterial.needsUpdate = true

        return separableBlurMaterial
    }
}

const optimizedBloom = (
    node: any,
    strength?: number,
    radius?: number,
    threshold?: number,
) =>
    nodeObject(
        new OptimizedBloomNode(nodeObject(node), strength, radius, threshold),
    )

@injectable()
export class Rendering {
    public renderer!: WebGPURenderer

    private postProcessing!: PostProcessing
    private scenePass: ReturnType<typeof pass> | null = null
    public bloomPass!: ReturnType<typeof optimizedBloom>
    private cheapDOFPass!: ReturnType<typeof cheapDOF>
    private isRendering = false
    private renderPaused = false
    private currentRenderPromise: Promise<void> | null = null
    private stats: any
    private fpsStats: Stats | null = null

    private bloomPanel: any
    private toneMappingPanel: any
    private blurPanel: any
    private camera!: ICameraService

    private disposables: Array<() => void> = []

    constructor(
        @inject(GAME_CONTEXT.UTILITY.Size) private size: Size,
        @inject(GAME_CONTEXT.CORE.Scene) private scene: Scene,
        @inject(GAME_CONTEXT.CORE.EventBus) private readonly eventBus: EventBus,
    ) {
        this.setupResizeEvent()
    }

    public setCamera(camera: ICameraService) {
        this.camera = camera
    }

    async setRenderer(canvas: HTMLCanvasElement) {
        this.renderer = new WebGPURenderer({
            canvas,
            forceWebGL: false,
            antialias: this.size.pixelRatio < 2,
        })

        this.renderer.setSize(this.size.width, this.size.height)
        this.renderer.setPixelRatio(
            this.getEffectivePixelRatio(this.size.pixelRatio),
        )
        this.renderer.sortObjects = true
        this.renderer.shadowMap.enabled = true
        this.renderer.toneMapping = ReinhardToneMapping
        this.renderer.toneMappingExposure = 1.07 ** 4

        this.renderer.setOpaqueSort((a: any, b: any) => {
            if (a instanceof Mesh && b instanceof Mesh) {
                return a.renderOrder - b.renderOrder
            }
            return 0
        })
        this.setStats()

        return this.renderer.init()
    }

    public setPostProcessing() {
        if (!this.camera) {
            throw new Error("Using 'setCamera' before 'setPostProcessing'")
        }

        this.disposePostProcessing()

        this.postProcessing = new PostProcessing(this.renderer)

        const scenePass = pass(this.scene, this.camera.getInstance())
        this.scenePass = scenePass
        const scenePassColor = scenePass.getTextureNode("output")

        this.bloomPass = optimizedBloom(scenePassColor)
        this.bloomPass.threshold.value = 0.61
        this.bloomPass.strength.value = 0.34
        this.bloomPass.radius.value = 0.95
        this.bloomPass.smoothWidth.value = 0.18

        // scenePassColor is already a TextureNode and PostProcessing handles
        // outputColorTransform (ReinhardToneMapping + sRGB), so passing it
        // directly avoids renderOutput(scenePass)'s redundant full-res RTT copy.
        this.cheapDOFPass = cheapDOF(scenePassColor)
        this.postProcessing.outputNode = this.cheapDOFPass.add(this.bloomPass)
        this.setupRenderingDebug()
    }

    public async preparePresentation(frameCount: number = 2) {
        if (!this.postProcessing) {
            this.setPostProcessing()
        }

        await this.renderer.compileAsync(this.scene, this.camera.getInstance())

        for (let i = 0; i < frameCount; i++) {
            await this.render()
            await this.waitForNextFrame()
        }
    }

    async setupEventBus() {
        const unsubscribe = this.eventBus.on(GameEvents.TERMINAL_CLOSED, () => {
            this.renderer.domElement.focus()
        })
        this.disposables.push(unsubscribe)
    }

    async setupRenderingDebug() {
        const urlParams = new URLSearchParams(window.location.search)
        const debugParam = urlParams.get("debug")

        if (debugParam !== "rendering") {
            return
        }

        const pane = TweakPane.getInstance()
        if (this.bloomPanel) this.bloomPanel.dispose()
        if (this.toneMappingPanel) this.toneMappingPanel.dispose()
        if (this.blurPanel) this.blurPanel.dispose()

        this.bloomPanel = pane.addFolder({
            title: "bloom",
            expanded: false,
        })

        this.bloomPanel.addBinding(this.bloomPass.threshold, "value", {
            label: "threshold",
            min: -2,
            max: 2,
            step: 0.01,
        })
        this.bloomPanel.addBinding(this.bloomPass.strength, "value", {
            label: "strength",
            min: -2,
            max: 3,
            step: 0.01,
        })
        this.bloomPanel.addBinding(this.bloomPass.radius, "value", {
            label: "radius",
            min: -2,
            max: 1,
            step: 0.01,
        })
        this.bloomPanel.addBinding(this.bloomPass.smoothWidth, "value", {
            label: "smoothWidth",
            min: -2,
            max: 1,
            step: 0.01,
        })

        this.toneMappingPanel = pane.addFolder({
            title: "toneMapping",
            expanded: false,
        })

        this.toneMappingPanel
            .addBinding(this.renderer, "toneMappingExposure", {
                label: "exposure",
                min: 0,
                max: 2,
                step: 0.01,
            })
            .on("change", (ev: any) => {
                this.renderer.toneMappingExposure = ev.value ** 4.0
            })

        this.blurPanel = pane.addFolder({
            title: "blur",
            expanded: false,
        })

        this.blurPanel
            .addBinding(this.cheapDOFPass.strength, "value", {
                label: "strength",
                min: 0,
                max: 3,
                step: 0.01,
            })
            .on("change", (ev: any) => {
                this.cheapDOFPass.strength.value = ev.value
            })
    }

    private setStats() {
        const urlSearchParams = new URLSearchParams(window.location.search)
        const debugParam = urlSearchParams.get("debug")

        if (debugParam !== "stats") {
            return
        }

        this.fpsStats = new Stats()
        document.body.appendChild(this.fpsStats.dom)

        this.fpsStats.dom.style.transform = "scale(2.0)"
        this.fpsStats.dom.style.transformOrigin = "top left"

        if (!location.hash.match(/stats/i)) return

        this.stats = {}
        this.stats.feed = {}
        this.stats.update = () => {
            this.stats.feed.drawCalls =
                this.renderer.info.render.drawCalls.toLocaleString()
            this.stats.feed.triangles =
                this.renderer.info.render.triangles.toLocaleString()
            this.stats.feed.geometries =
                this.renderer.info.memory.geometries.toLocaleString()
            this.stats.feed.textures =
                this.renderer.info.memory.textures.toLocaleString()
        }

        this.stats.update()

        const debugActive = location.hash.match(/stats/i)
        if (debugActive) {
            const debugPanel = TweakPane.getInstance().addFolder({
                title: "Stats",
                expanded: true,
            })

            for (const feedName in this.stats.feed) {
                debugPanel.addBinding(this.stats.feed, feedName, {
                    readonly: true,
                })
            }
        }
    }

    public setRenderPaused(paused: boolean): void {
        this.renderPaused = paused
    }

    public async waitForIdle(): Promise<void> {
        if (this.currentRenderPromise) {
            await this.currentRenderPromise
        }
    }

    public isRenderInFlight(): boolean {
        return this.isRendering || this.renderPaused
    }

    public async render() {
        if (this.isRendering || this.renderPaused) {
            return
        }

        this.isRendering = true

        const run = (async () => {
            try {
                if (this.postProcessing) {
                    await this.postProcessing.render()
                } else {
                    this.renderer.render(this.scene, this.camera.getInstance())
                }

                if (this.fpsStats) {
                    this.fpsStats.update()
                }

                if (this.stats) {
                    this.stats.update()
                }
            } finally {
                this.isRendering = false
                this.currentRenderPromise = null
            }
        })()

        this.currentRenderPromise = run
        await run
    }

    public setupResizeEvent() {
        const unsubscribe = this.eventBus.on(
            GameEvents.RESIZE,
            (resizeEvent: ResizeEvent) => this.resize(resizeEvent),
        )
        this.disposables.push(unsubscribe)
    }

    public resize(resizeEvent: ResizeEvent) {
        this.renderer.setSize(resizeEvent.width, resizeEvent.height)
        this.renderer.setPixelRatio(
            this.getEffectivePixelRatio(resizeEvent.pixelRatio),
        )
        // PassNode and OptimizedBloomNode auto-resize their render targets from
        // renderer.getSize()/getDrawingBufferSize() on the next frame, so avoid
        // tearing down and recompiling PostProcessing on every resize.
        if (!this.postProcessing && this.camera) {
            this.setPostProcessing()
        }
    }

    public dispose() {
        this.disposePostProcessing()
        this.disposables.forEach((dispose) => {
            dispose()
        })
        this.disposables = []
    }

    public update(): void {
        if (this.isRendering || this.renderPaused) {
            return
        }

        void this.render().catch((e) => {
            console.error("Renderer Error detected:", e)
        })
    }

    private getEffectivePixelRatio(pixelRatio: number): number {
        return Math.min(pixelRatio, MAX_RENDER_PIXEL_RATIO)
    }

    private disposePostProcessing(): void {
        if (this.bloomPass) {
            this.bloomPass.dispose()
        }
        if (this.scenePass) {
            this.scenePass.dispose()
            this.scenePass = null
        }
        if (this.postProcessing) {
            this.postProcessing.dispose()
        }
    }

    private waitForNextFrame(): Promise<void> {
        return new Promise((resolve) => {
            requestAnimationFrame(() => resolve())
        })
    }
}
