import { CompressedTexture } from "three"
import type { GLTF } from "three/examples/jsm/Addons.js"
import { Object3D } from "three/webgpu"
import type {
    LoaderType,
    LoadOptions,
    LoadProgressCallback,
    Source,
} from "@/utils/Resources"

export function isGltfModel(item: unknown): item is GLTF {
    return (
        typeof item === "object" &&
        item !== null &&
        "scene" in item &&
        "scenes" in item &&
        (item as Record<string, any>).scene instanceof Object3D
    )
}

export function isCompressedTexture(item: unknown): item is CompressedTexture {
    return item instanceof CompressedTexture
}

export interface IResourceService {
    items: Record<string, any>
    getItem<T = any>(name: string): T
    load(
        sources: Source[],
        onProgress?: LoadProgressCallback,
        options?: LoadOptions,
    ): Promise<Record<string, any>>
    loadGenerator(
        sources: Source[],
        options?: LoadOptions,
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
    >
}
