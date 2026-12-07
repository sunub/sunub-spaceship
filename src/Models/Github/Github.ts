import { inject } from "inversify"
import { texture, uniform } from "three/tsl"
import type { Mesh, MeshStandardMaterial } from "three/webgpu"
import { Object3D, Vector3 } from "three/webgpu"
import { GAME_CONTEXT } from "@/core/DI/DITypes"
import type { IResourceService } from "@/Services/IResouceService"
import type { ISceneManager } from "@/Services/ISceneManager"
import { MeshDefaultMaterial } from "../../Materials/MeshDefaultMaterial"
import { ResourceModel } from "../ResourceModel"

export class Github extends ResourceModel {
    constructor(
        @inject(GAME_CONTEXT.SERVICE.ResourceService)
        resoucesManager: IResourceService,
        @inject(GAME_CONTEXT.MANAGER.SceneManager) sceneManager: ISceneManager,
        position: Vector3 = new Vector3(19, 0, -47),
        scale: Vector3 = new Vector3(1, 1, 1),
    ) {
        super(resoucesManager, sceneManager, "githubModel", "", position, scale)
    }

    protected setupModelStructure(clonedModel: Object3D): void {
        this.modelGroup = new Object3D()
        this.modelGroup.name = "GithubGroup"

        clonedModel.updateMatrixWorld(true)

        this.mesh = clonedModel
        const materialCache = new Map<string, MeshDefaultMaterial>()

        clonedModel.traverse((child) => {
            if ((child as Mesh).isMesh) {
                const mesh = child as Mesh
                const material = mesh.material as MeshStandardMaterial

                let defaultMaterial = materialCache.get(material.uuid)
                if (!defaultMaterial) {
                    const materialParams: any = {}
                    if (material.map) {
                        const texNode = texture(material.map)
                        if (material.color) {
                            materialParams.colorNode = texNode.mul(
                                uniform(material.color.clone()),
                            )
                        } else {
                            materialParams.colorNode = texNode
                        }
                    } else if (material.color) {
                        materialParams.colorNode = uniform(
                            material.color.clone(),
                        )
                    }

                    if (material.transparent) {
                        materialParams.transparent = true
                        materialParams.alphaNode = uniform(material.opacity)
                    }

                    if (material.alphaTest > 0) {
                        materialParams.alphaTest = material.alphaTest
                    }

                    if (material.side !== undefined) {
                        materialParams.side = material.side
                    }

                    defaultMaterial = new MeshDefaultMaterial(materialParams)
                    materialCache.set(material.uuid, defaultMaterial)
                }

                mesh.material = defaultMaterial
                if (this.modelGroup) {
                    this.modelGroup.add(mesh)
                }
            }
        })
        this.modelGroup.add(this.mesh)
    }

    public update(_deltaTime: number): void {
        // Static or simple animation
    }
}
