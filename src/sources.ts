import type { Texture } from "three/webgpu"
import { ClampToEdgeWrapping, LinearFilter, SRGBColorSpace } from "three/webgpu"
import type { Source } from "./utils/Resources"

const configureBakedKtx2 = (source: Texture) => {
    source.flipY = false
    source.colorSpace = SRGBColorSpace
    source.minFilter = LinearFilter
    source.magFilter = LinearFilter
    source.generateMipmaps = false
    source.wrapS = ClampToEdgeWrapping
    source.wrapT = ClampToEdgeWrapping
}

const configureIconTexture = (source: Texture) => {
    source.colorSpace = SRGBColorSpace
    source.minFilter = LinearFilter
    source.magFilter = LinearFilter
    source.generateMipmaps = false
    source.wrapS = ClampToEdgeWrapping
    source.wrapT = ClampToEdgeWrapping
}

// Largest-first ordering minimizes tail latency during Ground phase HTTP/2 loading.
export const modelSources = [
    [
        "treeLightsModel",
        "gltfModel",
        "/models/ground/tree_lights-compressed.glb",
    ],
    ["spaceshipModel", "gltfModel", "/models/player/spaceship-compressed.glb"],
    ["mountainModel", "gltfModel", "/models/floor/mountain-compressed.glb"],
    [
        "crystalStructure",
        "gltfModel",
        "/models/ground/crystal_structure-compressed.glb",
    ],
    ["grassModel", "gltfModel", "/models/floor/grass_optimized-compressed.glb"],
    [
        "brightCrystalModel",
        "gltfModel",
        "/models/ground/bright_crystal-compressed.glb",
    ],
    [
        "floatCrystalModel",
        "gltfModel",
        "/models/ground/float_crystal-compressed.glb",
    ],
    [
        "mountainOutlinerModel",
        "gltfModel",
        "/models/ground/mountain_outliner-compressed.glb",
    ],
    ["githubModel", "gltfModel", "/models/ground/github-compressed.glb"],
    ["floorModel", "gltfModel", "/models/floor/floor-compressed.glb"],
] as Source[]

export const textureSources = [
    [
        "mountainTexture",
        "ktx2",
        "/texture/mountain/baked_mountain.ktx2",
        configureBakedKtx2,
    ],
    [
        "crystalStructureFloatMetalTexture",
        "ktx2",
        "/texture/crystal_structure/baked_crystal_structure_float_metal.ktx2",
        configureBakedKtx2,
    ],
    [
        "crystalStructureBaseTexture",
        "ktx2",
        "/texture/crystal_structure/baked_crystal_structure_base.ktx2",
        configureBakedKtx2,
    ],
    [
        "treeLightsTexture",
        "ktx2",
        "/texture/tree_light/baked_tree_light.ktx2",
        configureBakedKtx2,
    ],
    [
        "mobileTouchMoveIconTexture",
        "png",
        "/icons/mobile_touch_move_icon.png",
        configureIconTexture,
    ],
    [
        "wasdIconTexture",
        "png",
        "/icons/wasdIcon.png",
        configureIconTexture,
    ],
] as Source[]

// Interleave fastest GLB and KTX2 at the head so Draco and Basis WASM decoders
// begin fetching in parallel on the very first wave instead of sequentially.
export const entrySources = [
    ["planet", "gltfModel", "/models/sky/planet_optimize-compressed.glb"],
    [
        "atmosphereTreeLightsTexture",
        "ktx2",
        "/texture/atmosphereTreeLight/baked_atmosphere_tree_lights.ktx2",
        configureBakedKtx2,
    ],
    [
        "atmosphereLand",
        "gltfModel",
        "/models/sky/atmosphereLand-compressed.glb",
    ],
    ["behindeTheScene", "ktx2", "/texture/behindTheScene/stars.ktx2"],
    ["atmosphere", "gltfModel", "/models/sky/atmosphere-compressed.glb"],
    [
        "atmosphereTreeLights",
        "gltfModel",
        "/models/sky/atmosphere_tree_lights-compressed.glb",
    ],
] as Source[]
