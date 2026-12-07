import type OperatorNode from "three/src/nodes/math/OperatorNode.js"
import {
    Fn,
    float,
    frontFacing,
    If,
    materialAlphaTest,
    max,
    mix,
    normalWorld,
    positionWorld,
    type ShaderNodeObject,
    uniform,
    vec3,
    vec4,
} from "three/tsl"
import type { Node, Side, TextureNode, UniformNode } from "three/webgpu"
import {
    BackSide,
    Color,
    type ConstNode,
    DoubleSide,
    FrontSide,
    MeshLambertNodeMaterial,
} from "three/webgpu"
import type { Lighting } from "../core/Lighting"
import type { FixedNightFog } from "../Environment/Fog"
import type { Floor } from "../Models"

interface MeshDefaultMaterialContext {
    lighting: Lighting
    terrian: Floor
    fog: FixedNightFog
}

type MeshDefaultNodeInput =
    | ShaderNodeObject<Node>
    | ShaderNodeObject<UniformNode<any>>

interface MeshDefaultMaterialParameters {
    colorNode?:
        | MeshDefaultNodeInput
        | ShaderNodeObject<TextureNode>
        | ShaderNodeObject<ConstNode<Color>>
        | ShaderNodeObject<OperatorNode>
    normalNode?: ShaderNodeObject<Node>
    alphaNode?: MeshDefaultNodeInput
    shadowNode?: ShaderNodeObject<Node>
    emissionNode?: MeshDefaultNodeInput
    hasCoreShadows?: boolean
    hasDropShadows?: boolean
    hasLightBounce?: boolean
    hasFog?: boolean
    hasWater?: boolean
    hasReveal?: boolean

    depthWrite?: boolean
    depthTest?: boolean
    side?: Side
    wireframe?: boolean
    transparent?: boolean
    shadowSide?: Side
    alphaTest?: number // [Fix] 인터페이스 속성 추가
    reorientDoubleSidedNormals?: boolean
}

function promoteConstToUniform(
    node: MeshDefaultNodeInput,
): ShaderNodeObject<Node> {
    const raw = node as unknown as {
        isConstNode?: boolean
        value?: { isColor?: boolean; clone?: () => unknown } | number | unknown
        nodeType?: string
    }

    if (raw?.isConstNode && raw.value !== undefined) {
        const val =
            typeof raw.value === "object" &&
            raw.value !== null &&
            "clone" in raw.value &&
            typeof (raw.value as { clone?: () => unknown }).clone === "function"
                ? (raw.value as { clone: () => unknown }).clone()
                : raw.value
        return uniform(
            val as any,
            raw.nodeType,
        ) as unknown as ShaderNodeObject<Node>
    }

    return node as unknown as ShaderNodeObject<Node>
}

export class MeshDefaultMaterial extends MeshLambertNodeMaterial {
    static revealDiscardNodeBuilder = (
        game: any,
        outputColor: ShaderNodeObject<Node>,
    ) => {
        return Fn(([col]: [ShaderNodeObject<Node>]) => {
            const distanceToCenter = positionWorld.xz
                .sub(game.reveal.position2Uniform)
                .length()
            distanceToCenter.greaterThan(game.reveal.distance).discard()

            const revealMix = distanceToCenter.step(
                game.reveal.distance.sub(game.reveal.thickness),
            )
            const revealColor = game.reveal.color.mul(game.reveal.intensity)
            return mix(col.rgb, revealColor, revealMix)
        })(outputColor)
    }

    private _colorNode: ShaderNodeObject<Node>
    private _normalNode: ShaderNodeObject<Node>
    private _alphaNode: ShaderNodeObject<Node>
    private _shadowNode: ShaderNodeObject<Node>
    private _emissionNode: ShaderNodeObject<Node>

    public hasCoreShadows: boolean
    public hasDropShadows: boolean
    public hasLightBounce: boolean
    public hasFog: boolean
    public hasWater: boolean
    public hasReveal: boolean
    public reorientDoubleSidedNormals: boolean

    private static context: MeshDefaultMaterialContext

    public static setup(context: MeshDefaultMaterialContext) {
        MeshDefaultMaterial.context = context
    }

    constructor(parameters: MeshDefaultMaterialParameters = {}) {
        super()
        const context = MeshDefaultMaterial.context
        if (!context) {
            throw new Error("MeshDefaultMaterial.setup() must be called first!")
        }

        this.depthWrite = parameters.depthWrite ?? true
        this.depthTest = parameters.depthTest ?? true
        this.side = parameters.side ?? FrontSide
        this.wireframe = parameters.wireframe ?? false
        this.transparent = parameters.transparent ?? false
        this.shadowSide = parameters.shadowSide ?? FrontSide

        this.hasCoreShadows = parameters.hasCoreShadows ?? true
        this.hasDropShadows = parameters.hasDropShadows ?? true
        this.hasLightBounce = parameters.hasLightBounce ?? true
        this.hasFog = parameters.hasFog ?? true
        this.hasWater = parameters.hasWater ?? true
        this.hasReveal = parameters.hasReveal ?? true
        this.reorientDoubleSidedNormals =
            parameters.reorientDoubleSidedNormals ?? true

        // ConstNode 리터럴(color/float/vec3)을 uniform으로 승격하여
        // 서로 다른 색상/투명도 인스턴스가 동일한 WGSL 셰이더와 GPURenderPipeline을 공유하도록 함
        this._colorNode = parameters.colorNode
            ? promoteConstToUniform(
                  parameters.colorNode as MeshDefaultNodeInput,
              )
            : (uniform(
                  new Color(0xffffff),
              ) as unknown as ShaderNodeObject<Node>)
        this._normalNode = parameters.normalNode ?? normalWorld
        this._alphaNode = parameters.alphaNode
            ? promoteConstToUniform(parameters.alphaNode)
            : float(1)
        this._shadowNode = parameters.shadowNode ?? float(0)
        this._emissionNode = parameters.emissionNode
            ? promoteConstToUniform(parameters.emissionNode)
            : vec3(0)

        const hasCustomAlpha = parameters.alphaNode !== undefined
        // 불투명 머티리얼(alphaNode 미지정)은 alphaTest를 0으로 유지하여
        // ShadowMaterial의 불필요한 alpha-test 파이프라인 분화 및 dead discard를 방지
        this.alphaTest = parameters.alphaTest ?? (hasCustomAlpha ? 0.1 : 0)

        this.normalNode = this._normalNode

        /**
         * Shadow catcher
         * Catch shadow as a float and remove it from initial pipeline
         */
        const catchedShadow = float(1).toVar()

        if (this.hasDropShadows) {
            // [Fix] 타입 정의 상 receivedShadowNode가 인자를 받지 않는 것으로 되어 있으나,
            // 실제 TSL 런타임에서는 shadow 인자를 전달받으므로 any로 캐스팅하여 에러 우회
            this.receivedShadowNode = Fn(
                ([shadow]: [ShaderNodeObject<Node>]) => {
                    catchedShadow.mulAssign(shadow.r)
                    return float(1)
                },
            ) as any
        }

        /**
         * Output node
         */
        this.outputNode = Fn(() => {
            const baseColor = this._colorNode.toVar()
            const outputColor = this._colorNode.toVar()

            // Normal orientation
            const reorientedNormal = this._normalNode.toVar()
            if (
                this.reorientDoubleSidedNormals &&
                (this.side === DoubleSide || this.side === BackSide)
            ) {
                If(frontFacing.not(), () => {
                    reorientedNormal.mulAssign(-1)
                })
            }

            if (this.hasLightBounce && context.terrian) {
                const bounceOrientation = reorientedNormal
                    .dot(vec3(0, -1, 0))
                    .smoothstep(
                        context.lighting.lightBounceEdgeLow,
                        context.lighting.lightBounceEdgeHigh,
                    )
                const bounceDistance = context.lighting.lightBounceDistance
                    .sub(max(0, positionWorld.y))
                    .div(context.lighting.lightBounceDistance)
                    .max(0)
                    .pow(2)

                const bounceColor = context.lighting.bounceColor
                outputColor.assign(
                    mix(
                        outputColor,
                        bounceColor,
                        bounceOrientation
                            .mul(bounceDistance)
                            .mul(context.lighting.lightBounceMultiplier),
                    ),
                )
            }

            // Light
            if (context.lighting) {
                outputColor.mulAssign(
                    context.lighting.colorUniform.mul(
                        context.lighting.intensityUniform,
                    ),
                )
            }

            // Core shadow
            let coreShadowMix: ShaderNodeObject<Node> = float(0)
            if (this.hasCoreShadows && context.lighting)
                coreShadowMix = reorientedNormal
                    .dot(context.lighting.directionUniform)
                    .smoothstep(
                        context.lighting.coreShadowEdgeHigh,
                        context.lighting.coreShadowEdgeLow,
                    )

            // Cast shadow
            let dropShadowMix: ShaderNodeObject<Node> = float(0)
            if (this.hasDropShadows) dropShadowMix = catchedShadow.oneMinus()

            // Combined shadows
            if (
                (this.hasCoreShadows || this.hasDropShadows) &&
                context.lighting
            ) {
                const combinedShadowMix = max(
                    coreShadowMix,
                    dropShadowMix,
                    this._shadowNode,
                ).clamp(0, 1)

                const shadowColor = baseColor.rgb.mul(
                    context.lighting.shadowColor,
                ).rgb
                outputColor.assign(
                    mix(outputColor, shadowColor, combinedShadowMix),
                )
            }

            // Emission
            outputColor.addAssign(this._emissionNode)

            // Alpha test discard (materialAlphaTest uniform으로 리터럴 분화 방지)
            if (hasCustomAlpha || this.alphaTest > 0) {
                this._alphaNode.lessThan(materialAlphaTest).discard()
            }
            // Fog
            if (this.hasFog && context.fog) {
                outputColor.assign(
                    context.fog.strength.mix(outputColor, context.fog.color),
                )
            }

            // Output
            return vec4(outputColor.rgb, this._alphaNode)
        })()
    }
}
