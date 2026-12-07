import { inject, injectable } from "inversify"
import { EXRLoader } from "three/examples/jsm/Addons.js"
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js"
import {
    type CompressedTexture,
    CubeTextureLoader,
    DataTexture,
    type PixelFormatGPU,
    RGB_BPTC_UNSIGNED_Format,
    RGBAFormat,
    type Texture,
    TextureLoader,
    type WebGPURenderer,
} from "three/webgpu"
import { GAME_CONTEXT } from "@/core/DI/DITypes.js"
import type { Rendering } from "@/core/Rendering.js"
import type { IResourceService } from "@/Services/IResouceService.js"
import { HDRLoader } from "./HDRLoader.js"
import { PerformanceTracker } from "./PerformanceTracker.js"

export type LoaderType =
    | "gltfModel"
    | "texture"
    | "cubeTexture"
    | "textureKtx"
    | "draco"
    | "hdr"
    | "exr"
    | "jpg"
    | "png"
    | "ktx2"
    | "font"

export type Source = [string, LoaderType, string, ((resource: any) => void)?]

export type LoadProgressInfo = {
    name: string
    type: LoaderType
    path: string
    index: number
    total: number
}

export type LoadProgressCallback = (
    loaded: number,
    total: number,
    info: LoadProgressInfo,
) => void

type ResourceYieldMode = "microtask" | "animationFrame" | "macrotask"

export type LoadOptions = {
    concurrency?: number
    resourcePhase?: string
    resourcePriority?: (source: Source, index: number) => number
    yieldAfter?: number
    yieldMode?: ResourceYieldMode
}

@injectable()
export class Resources implements IResourceService {
    private loaders = new Map<string, any>()
    public items: Record<string, any> = {}
    private static ktx2Loader: KTX2Loader | null = null
    private static ktx2SupportDetected = false
    private static ktx2Renderer: WebGPURenderer | undefined = undefined

    constructor(
        @inject(GAME_CONTEXT.CORE.Rendering) private rendering: Rendering,
    ) {}

    public getItem<T = any>(name: string): T {
        const item = this.items[name]
        if (!item) {
            throw new Error(`Resource '${name}' not found.`)
        }
        return item as T
    }

    public async load(
        sources: Source[],
        onProgress?: LoadProgressCallback,
        options: LoadOptions = {},
    ): Promise<Record<string, any>> {
        const loadedResources: Record<string, any> = {}
        const toLoad = sources.length
        if (toLoad === 0) {
            return loadedResources
        }

        const sourcePriority = options.resourcePriority

        let loadedCount = 0
        const maxConcurrency = this.resolveConcurrency(
            options.concurrency,
            toLoad,
        )
        const yieldAfter = Math.max(0, options.yieldAfter ?? 3)
        const yieldMode = options.yieldMode ?? "macrotask"
        let processedSinceYield = 0

        const getRenderer = () => {
            try {
                return this.rendering.renderer
            } catch (_) {
                console.warn(
                    "Resources: Renderer not found in registry, KTX2Loader might fail if not initialized.",
                )
                return undefined
            }
        }

        const queue = sources
            .map((source, index) => ({
                source,
                index,
                priority: sourcePriority ? sourcePriority(source, index) : 0,
            }))
            .sort((a, b) => {
                if (a.priority === b.priority) {
                    return a.index - b.index
                }
                return a.priority - b.priority
            })
            .map((entry) => entry)
        let queueIndex = 0

        const loadSingle = async () => {
            while (queueIndex < queue.length) {
                const queuedSource = queue[queueIndex++]
                if (!queuedSource) {
                    continue
                }

                const { source, index } = queuedSource
                const [name, type, path, callback] = source

                if (this.items[name]) {
                    loadedResources[name] = this.items[name]
                    loadedCount++
                    onProgress?.(loadedCount, toLoad, {
                        name,
                        type,
                        path,
                        index,
                        total: toLoad,
                    })
                    continue
                }

                const loader = this.getLoader(type, getRenderer())

                if (!loader) {
                    console.warn(`Resources: No loader found for type ${type}`)
                    loadedCount++
                    onProgress?.(loadedCount, toLoad, {
                        name,
                        type,
                        path,
                        index,
                        total: toLoad,
                    })
                    continue
                }

                try {
                    const file = await PerformanceTracker.trackResource(
                        name,
                        type,
                        path,
                        () =>
                            new Promise((resolve, reject) => {
                                if (type === "cubeTexture") {
                                    loader.load(
                                        [path],
                                        resolve,
                                        undefined,
                                        reject,
                                    )
                                } else {
                                    loader.load(
                                        path,
                                        resolve,
                                        undefined,
                                        reject,
                                    )
                                }
                            }),
                        options.resourcePhase,
                    )

                    if (callback) callback(file)
                    loadedResources[name] = file
                    this.items[name] = file
                } catch (error) {
                    console.error(
                        `Resources: Failed to load ${name} at ${path}`,
                        error,
                    )
                } finally {
                    loadedCount++
                    onProgress?.(loadedCount, toLoad, {
                        name,
                        type,
                        path,
                        index,
                        total: toLoad,
                    })
                }

                if (yieldAfter > 0 && ++processedSinceYield >= yieldAfter) {
                    processedSinceYield = 0
                    await this.yieldToBrowser(yieldMode)
                }
            }
        }

        await Promise.all(Array.from({ length: maxConcurrency }, loadSingle))
        return loadedResources
    }

    private yieldToBrowser(mode: ResourceYieldMode): Promise<void> {
        if (mode === "animationFrame") {
            return new Promise((resolve) =>
                requestAnimationFrame(() => resolve()),
            )
        }
        if (mode === "macrotask") {
            const globalScheduler =
                typeof window !== "undefined"
                    ? (window as any).scheduler
                    : (globalThis as any).scheduler
            if (globalScheduler?.yield) {
                return globalScheduler.yield()
            }
            return new Promise((resolve) => setTimeout(resolve, 0))
        }

        return Promise.resolve()
    }

    public async *loadGenerator(
        sources: Source[],
        options: LoadOptions = {},
    ): AsyncGenerator<
        {
            name: string
            type: LoaderType
            path: string
            index: number
            total: number
            file: any
        },
        void,
        unknown
    > {
        const toLoad = sources.length
        if (toLoad === 0) return

        const sourcePriority = options.resourcePriority
        const yieldAfter = Math.max(0, options.yieldAfter ?? 3)
        const yieldMode = options.yieldMode ?? "macrotask"
        let processedSinceYield = 0

        const getRenderer = () => {
            try {
                return this.rendering.renderer
            } catch (_) {
                return undefined
            }
        }

        const queue = sources
            .map((source, index) => ({
                source,
                index,
                priority: sourcePriority ? sourcePriority(source, index) : 0,
            }))
            .sort((a, b) => {
                if (a.priority === b.priority) {
                    return a.index - b.index
                }
                return a.priority - b.priority
            })

        for (const queuedSource of queue) {
            const { source, index } = queuedSource
            const [name, type, path, callback] = source

            let file = this.items[name]
            if (!file) {
                const loader = this.getLoader(type, getRenderer())
                if (loader) {
                    try {
                        file = await PerformanceTracker.trackResource(
                            name,
                            type,
                            path,
                            () =>
                                new Promise((resolve, reject) => {
                                    if (type === "cubeTexture") {
                                        loader.load(
                                            [path],
                                            resolve,
                                            undefined,
                                            reject,
                                        )
                                    } else {
                                        loader.load(
                                            path,
                                            resolve,
                                            undefined,
                                            reject,
                                        )
                                    }
                                }),
                            options.resourcePhase,
                        )

                        if (callback) callback(file)
                        this.items[name] = file
                    } catch (error) {
                        console.error(
                            `Resources: Failed to load ${name} at ${path}`,
                            error,
                        )
                    }
                }
            }

            yield {
                name,
                type,
                path,
                index,
                total: toLoad,
                file,
            }

            if (yieldAfter > 0 && ++processedSinceYield >= yieldAfter) {
                processedSinceYield = 0
                await this.yieldToBrowser(yieldMode)
            }
        }
    }

    private resolveConcurrency(
        requestedConcurrency: number | undefined,
        sourceCount: number,
    ): number {
        const cpu =
            typeof navigator === "undefined"
                ? 4
                : navigator.hardwareConcurrency || 4
        const defaultConcurrency = Math.max(2, Math.min(cpu, 6))
        if (sourceCount <= 1) return 1
        return Math.max(
            1,
            Math.min(sourceCount, requestedConcurrency ?? defaultConcurrency),
        )
    }

    private getSharedKTX2Loader(renderer?: WebGPURenderer) {
        if (!Resources.ktx2Loader) {
            const ktx2Loader = new KTX2Loader()
            ktx2Loader.setTranscoderPath("/basis/")
            const hardwareConcurrency =
                typeof navigator === "undefined"
                    ? 4
                    : navigator.hardwareConcurrency || 4
            const workerLimit = Math.max(
                1,
                Math.min(4, Math.ceil(hardwareConcurrency / 2)),
            )
            ktx2Loader.setWorkerLimit?.(workerLimit)

            const originalParse = ktx2Loader.parse.bind(ktx2Loader)
            ktx2Loader.parse = (buffer, onLoad, onError) => {
                return originalParse(
                    buffer,
                    onLoad
                        ? (texture) => {
                              onLoad(
                                  this.normalizeKTX2Texture(
                                      texture,
                                      Resources.ktx2Renderer,
                                  ) as CompressedTexture,
                              )
                          }
                        : undefined,
                    onError,
                )
            }

            Resources.ktx2Loader = ktx2Loader
        }

        if (renderer && !Resources.ktx2SupportDetected) {
            Resources.ktx2Renderer = renderer
            Resources.ktx2Loader.detectSupport(renderer)
            Resources.ktx2SupportDetected = true

            const backend = renderer.backend as
                | { isWebGLBackend?: boolean }
                | undefined

            // three@0.182 WebGLBackend's WebGLUtils.convert() only maps RGBA_BPTC_Format (BC7),
            // not RGB_BPTC_UNSIGNED_Format (BC6H / 36495). Disable BPTC on the WebGL fallback
            // so UASTC HDR transcodes to RGBA_HALF (normalized to DataTexture below) instead of 36495.
            if (
                backend?.isWebGLBackend === true &&
                Resources.ktx2Loader.workerConfig
            ) {
                Resources.ktx2Loader.workerConfig.bptcSupported = false
            }

            // Warm up basis_transcoder.wasm in parallel with the initial asset fetches
            Resources.ktx2Loader.init().catch(() => {})
        }

        return Resources.ktx2Loader
    }

    private normalizeKTX2Texture(
        texture: CompressedTexture,
        renderer?: WebGPURenderer,
    ): Texture {
        const backend = renderer?.backend as
            | { isWebGPUBackend?: boolean }
            | undefined

        // three@0.182 WebGPUTextureUtils.getFormat() omits RGB_BPTC_UNSIGNED_Format (36495),
        // even though WebGPUTextureUtils._getBlockData() already supports "bc6h-rgb-ufloat"
        // and createTexture() honors texture.internalFormat before calling getFormat().
        if (
            backend?.isWebGPUBackend === true &&
            texture.format === RGB_BPTC_UNSIGNED_Format
        ) {
            texture.internalFormat =
                "bc6h-rgb-ufloat" as unknown as PixelFormatGPU
            return texture
        }

        // KTX2Loader wraps uncompressed RGBA_HALF / RGBA32 fallbacks in a CompressedTexture,
        // which fails WebGPUTextureUtils._copyCompressedBufferToTexture() (no block data for RGBA)
        // and WebGLBackend compressedTexSubImage2D(). Convert 2D uncompressed fallbacks to DataTexture.
        const isUncompressed2DFallback =
            texture.isCompressedTexture === true &&
            !(texture as any).isCompressedArrayTexture &&
            !(texture as any).isCompressedCubeTexture &&
            (texture.format as number) === RGBAFormat

        if (isUncompressed2DFallback) {
            const baseMip = texture.mipmaps?.[0]
            if (baseMip?.data) {
                const dataTexture = new DataTexture(
                    baseMip.data,
                    baseMip.width,
                    baseMip.height,
                    RGBAFormat,
                    texture.type,
                )
                dataTexture.mipmaps = texture.mipmaps
                dataTexture.minFilter = texture.minFilter
                dataTexture.magFilter = texture.magFilter
                dataTexture.generateMipmaps = false
                dataTexture.colorSpace = texture.colorSpace
                dataTexture.premultiplyAlpha = texture.premultiplyAlpha
                dataTexture.flipY = texture.flipY
                dataTexture.wrapS = texture.wrapS
                dataTexture.wrapT = texture.wrapT
                dataTexture.needsUpdate = true
                return dataTexture
            }
        }

        return texture
    }

    private getLoader(type: LoaderType, renderer?: WebGPURenderer) {
        if (this.loaders.has(type)) return this.loaders.get(type)

        let loader: any

        switch (type) {
            case "gltfModel": {
                const gltfLoader = new GLTFLoader()
                const dracoLoader = new DRACOLoader()
                dracoLoader.setDecoderPath("/draco/")
                dracoLoader.preload()
                gltfLoader.setDRACOLoader(dracoLoader)

                const ktx2Loader = this.getSharedKTX2Loader(renderer)
                gltfLoader.setKTX2Loader(ktx2Loader)

                loader = gltfLoader
                break
            }

            case "jpg":
                loader = new TextureLoader()
                break

            case "png":
                loader = new TextureLoader()
                break

            case "draco":
                loader = new DRACOLoader()
                loader.setDecoderPath("/draco/")
                break

            case "texture":
                loader = new TextureLoader()
                break

            case "exr":
                loader = new EXRLoader()
                break

            case "ktx2":
                loader = this.getSharedKTX2Loader(renderer)
                break

            case "cubeTexture":
                loader = new CubeTextureLoader()
                break

            case "hdr":
                loader = new HDRLoader()
                break
        }

        if (loader) {
            this.loaders.set(type, loader)
        }

        return loader
    }
}
