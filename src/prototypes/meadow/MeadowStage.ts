import {
    attribute,
    color,
    dot,
    float,
    fwidth,
    mix,
    normalWorld,
    positionLocal,
    smoothstep,
    step,
    texture,
    uniform,
    vec3,
} from "three/tsl"
import {
    Box3,
    BoxGeometry,
    BufferAttribute,
    type Color,
    DynamicDrawUsage,
    Group,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    Mesh,
    MeshBasicNodeMaterial,
    type MeshStandardMaterial,
    Object3D,
    PerspectiveCamera,
    Plane,
    PlaneGeometry,
    Quaternion,
    Raycaster,
    Sphere,
    Vector2,
    Vector3,
} from "three/webgpu"
import type { ICameraService } from "@/Camera/instances/ICameraService"
import { EventBus } from "@/core/EventBus/EventBus"
import { Lighting } from "@/core/Lighting"
import { Rendering } from "@/core/Rendering"
import { Scene } from "@/core/Scene"
import { FixedNightFog } from "@/Environment/Fog"
import { MeshDefaultMaterial } from "@/Materials/MeshDefaultMaterial"
import { Floor } from "@/Models/Floor"
import { Grass } from "@/Models/Grass"
import { Mountain } from "@/Models/Mountain"
import { TreeLights } from "@/Models/TreeLights"
import type { IPhysicsService } from "@/Services/IPhysicsService"
import { TerrainVisibilityArea } from "@/Services/TerrainVisibilityArea"
import { modelSources, textureSources } from "@/sources"
import { Resources, type Source } from "@/utils/Resources"
import type { Size } from "@/utils/Size"

export const BLADE_COUNT = 45000

const SITE_CAMERA_OFFSET = new Vector3(8, 27.5, 10)
const SITE_CAMERA_FOV = 40
// 풀밭에는 공터가 많다. 화면 전체에 풀이 고르게 차는 자리에서 시작한다.
const START_FOCUS = new Vector3(-14, 0, -20)
const FIELD_LIMIT = 40

// 카메라 구도와 땅 조각은 spaceship_anatomy.blend에서 고친다.
const ANATOMY: Source = [
    "anatomyModel",
    "gltfModel",
    "/models/anatomy/meadow_anatomy-compressed.glb",
]
const SURFACE_ASPECT = 1.25
const OVERVIEW_ASPECT = 1.12
// 세로로 긴 화면에서 풀밭 전체를 담으려고 멀어지면 풀이 보이지 않는다.
const OVERVIEW_MAX_DISTANCE = 190

const LIFT_SECONDS = 1.6
const SPREAD_SECONDS = 1.2

const USED_ASSETS = new Set([
    "floorModel",
    "grassModel",
    "mountainModel",
    "treeLightsModel",
    "spaceshipModel",
    "mountainTexture",
    "treeLightsTexture",
])

// 이 화면에는 충돌이 없으므로 물리 엔진을 불러오지 않는다.
const NO_PHYSICS = null as unknown as IPhysicsService

class SceneryFloor extends Floor {
    protected override async setupPhysics(): Promise<void> {}
}

class SceneryTreeLights extends TreeLights {
    protected override async setupPhysics(): Promise<void> {}
}

export type MeadowView = "site" | "surface" | "above"

export interface MeadowFrame {
    alive: number
    total: number
    /** 시야 손잡이의 위치(무대 왼쪽 위 기준 CSS px) */
    handleX: number
    handleY: number
    /** 땅 조각을 나누는 선의 앞쪽 끝 */
    splitX: number
    splitY: number
    /** 처음 만든 땅이 보이는 비율(0~1) */
    split: number
}

/** Blender에서 잡은 카메라 구도 */
interface Shot {
    fov: number
    target: Vector3
    direction: Vector3
    distance: number
    position: Vector3
    quaternion: Quaternion
}

export class MeadowStage {
    public onFrame: (frame: MeadowFrame) => void = () => {}
    public reducedMotion = false

    private readonly scene = new Scene()
    private readonly eventBus = new EventBus()
    private readonly viewCamera = new PerspectiveCamera(
        SITE_CAMERA_FOV,
        1,
        1,
        2000,
    )
    /** 실제 사이트에서 우주선을 따라다니는 카메라. 풀은 이 카메라만 따른다. */
    private readonly siteCamera = new PerspectiveCamera(
        SITE_CAMERA_FOV,
        1,
        1,
        2000,
    )
    private readonly size = { width: 1, height: 1, pixelRatio: 1 }
    private readonly rendering: Rendering
    private readonly visibility: TerrainVisibilityArea
    private readonly lighting: Lighting
    private fog!: FixedNightFog
    private grass!: Grass
    private bladePositions = new Float32Array(0)
    /** 풀잎마다 서 있으면 1, 건너뛰면 0 */
    private bladeAlive = new InstancedBufferAttribute(new Float32Array(0), 1)

    private readonly shipPivot = new Object3D()
    private readonly rig = new Group()
    private readonly beams: Mesh[] = []
    private readonly cameraBody = new Group()
    private readonly markOpacity = uniform(0)

    private surfaceShot!: Shot
    private overviewShot!: Shot
    private readonly surface = new Group()
    private readonly surfaceFrame: Mesh[] = []
    private readonly surfaceHome = new Vector3()
    private readonly surfaceHalf = new Vector3()
    private readonly surfaceOpacity = uniform(0)
    private readonly split = uniform(0)
    private surfaceLift = 0

    private readonly focus = START_FOCUS.clone()
    private readonly focusTarget = START_FOCUS.clone()
    private view: MeadowView = "site"
    private surfaceTime = 0
    private liftTime = 0
    private spreadTarget = 0
    private spreadTime = 0
    private lastTime = 0
    private running = false
    private frameId = 0

    private readonly raycaster = new Raycaster()
    private readonly ndc = new Vector2()
    private readonly ground = new Plane(new Vector3(0, 1, 0), 0)
    private readonly pickPlane = new Plane(new Vector3(0, 1, 0), 0)
    private readonly corners = [
        new Vector3(),
        new Vector3(),
        new Vector3(),
        new Vector3(),
    ]
    private readonly projected = new Vector3()
    private readonly splitEnd = new Vector3()

    constructor(private readonly host: HTMLElement) {
        this.readSize()
        const cameraService = (camera: PerspectiveCamera) =>
            ({
                getInstance: () => camera,
                getFocusTarget: (out: Vector3) => out.copy(this.focus),
            }) as unknown as ICameraService

        this.rendering = new Rendering(
            this.size as unknown as Size,
            this.scene,
            this.eventBus,
        )
        this.rendering.setCamera(cameraService(this.viewCamera))
        this.visibility = new TerrainVisibilityArea(
            cameraService(this.siteCamera),
            this.scene,
        )
        this.lighting = new Lighting(this.scene, cameraService(this.siteCamera))
    }

    public async load(canvas: HTMLCanvasElement): Promise<void> {
        await this.rendering.setRenderer(canvas)
        this.lighting.initialize()
        this.fog = new FixedNightFog(this.scene)

        const resources = new Resources(this.rendering)
        const wanted: Source[] = [...modelSources, ...textureSources].filter(
            ([name]) => USED_ASSETS.has(name),
        )
        resources.items = await resources.load([...wanted, ANATOMY])
        const anatomy: Object3D = resources.getItem(ANATOMY[0]).scene
        this.surfaceShot = readShot(anatomy, "shot_02_surface")
        this.overviewShot = readShot(anatomy, "shot_03_overview")

        const floor = new SceneryFloor(resources, this.scene, NO_PHYSICS)
        await floor.initialize()
        MeshDefaultMaterial.setup({
            lighting: this.lighting,
            terrian: floor,
            fog: this.fog,
        })

        this.addShip(resources.getItem("spaceshipModel").scene)
        this.grass = new Grass(
            resources,
            this.scene,
            this.visibility,
            this.rendering,
            { count: BLADE_COUNT, width: 0.15, height: 1.0 },
        )
        await Promise.all([
            this.grass.initialize(),
            new Mountain(resources, this.scene).initialize(),
            new SceneryTreeLights(
                resources,
                this.scene,
                NO_PHYSICS,
            ).initialize(),
            this.visibility.initialize(),
        ])
        this.addBladeMarks()
        this.addCameraRig(findNode(anatomy, "view_camera"))
        this.addSurface(anatomy)

        this.resize()
        this.advance(0)
        this.rig.visible = true
        this.surface.visible = true
        await this.rendering.preparePresentation()
        this.advance(0)
    }

    public start(): void {
        if (this.running) return
        this.running = true
        this.lastTime = performance.now()
        this.frameId = requestAnimationFrame(this.tick)
    }

    public stop(): void {
        this.running = false
        cancelAnimationFrame(this.frameId)
    }

    public resize(): void {
        this.readSize()
        const { width, height } = this.size
        for (const camera of [this.viewCamera, this.siteCamera]) {
            camera.aspect = width / height
            camera.updateProjectionMatrix()
        }

        const { aspect } = this.viewCamera
        frameShot(this.surfaceShot, SURFACE_ASPECT / aspect)
        frameShot(
            this.overviewShot,
            OVERVIEW_ASPECT / aspect,
            OVERVIEW_MAX_DISTANCE,
        )

        this.rendering.resize(this.size)
    }

    public setView(view: MeadowView): void {
        this.view = view
        // 땅 조각은 처음 자리에서만 들어 올린다.
        if (view === "surface")
            this.setFocusTarget(START_FOCUS.x, START_FOCUS.z)
        if (this.reducedMotion) {
            this.surfaceTime = view === "surface" ? 1 : 0
            this.liftTime = view === "above" ? 1 : 0
        }
    }

    /** 0이면 지금 쓰는 땅만, 1이면 처음 만든 땅만 보인다. */
    public setSplit(share: number): void {
        const clamped = Math.min(Math.max(share, 0), 1)
        this.split.value = (clamped * 2 - 1) * this.surfaceHalf.x
    }

    public nudgeSplit(step: number): void {
        this.setSplit(this.splitShare + step)
    }

    private get splitShare(): number {
        return (this.split.value / this.surfaceHalf.x + 1) / 2
    }

    /** 무대 안의 화면 좌표가 가리키는 곳으로 땅을 나누는 선을 옮긴다. */
    public splitAt(x: number, y: number): void {
        const hit = this.pick(x, y, this.surface.position.y)
        if (!hit) return
        const local = hit.x - this.surfaceHome.x
        this.setSplit((local / this.surfaceHalf.x + 1) / 2)
    }

    public setShowAll(showAll: boolean): void {
        this.spreadTarget = showAll ? 1 : 0
        if (this.reducedMotion) this.spreadTime = this.spreadTarget
    }

    /** 무대 안의 화면 좌표가 가리키는 땅으로 시야를 옮긴다. */
    public aimAt(x: number, y: number): void {
        const hit = this.pick(x, y, 0)
        if (hit) this.setFocusTarget(hit.x, hit.z)
    }

    public nudge(dx: number, dz: number): void {
        this.setFocusTarget(this.focusTarget.x + dx, this.focusTarget.z + dz)
    }

    private pick(x: number, y: number, height: number): Vector3 | null {
        this.ndc.set(
            (x / this.size.width) * 2 - 1,
            1 - (y / this.size.height) * 2,
        )
        this.raycaster.setFromCamera(this.ndc, this.viewCamera)
        this.pickPlane.constant = -height
        return this.raycaster.ray.intersectPlane(this.pickPlane, this.projected)
    }

    private setFocusTarget(x: number, z: number): void {
        this.focusTarget.set(
            Math.min(Math.max(x, -FIELD_LIMIT), FIELD_LIMIT),
            0,
            Math.min(Math.max(z, -FIELD_LIMIT), FIELD_LIMIT),
        )
    }

    private readonly tick = (now: number): void => {
        if (!this.running) return
        const dt = Math.min((now - this.lastTime) / 1000, 0.1)
        this.lastTime = now
        this.advance(dt)
        this.rendering.update()
        this.frameId = requestAnimationFrame(this.tick)
    }

    private advance(dt: number): void {
        this.surfaceTime = approach(
            this.surfaceTime,
            this.view === "surface" ? 1 : 0,
            dt,
            LIFT_SECONDS,
        )
        this.liftTime = approach(
            this.liftTime,
            this.view === "above" ? 1 : 0,
            dt,
            LIFT_SECONDS,
        )
        this.spreadTime = approach(
            this.spreadTime,
            this.spreadTarget,
            dt,
            SPREAD_SECONDS,
        )
        const raise = smooth(this.surfaceTime)
        const lift = smooth(this.liftTime)

        this.moveShip(dt)
        this.placeSiteCamera()
        this.placeViewCamera(raise, lift)

        this.visibility.update(dt)
        // 땅을 들어 올리는 장면은 사이트 카메라보다 넓게 보므로 풀을 먼저 채운다.
        this.widenVisibility(
            Math.max(smooth(this.spreadTime), Math.min(raise * 4, 1)),
        )
        this.grass.update(this.reducedMotion ? 0 : dt)
        this.lighting.update()

        this.updateRig(lift)
        this.updateSurface(raise)
        this.markOpacity.value = lift
        // 나무의 빛 번짐이 풀밭을 덮지 않도록 위에서는 줄인다.
        this.rendering.bloomPass.strength.value = 0.34 - lift * 0.22
        // 위에서 볼 때는 사이트의 안개 거리로는 풀밭 전체가 가려진다.
        this.fog.near.value = -24 + lift * 64 + raise * 16
        this.fog.far.value = 50 + lift * 250 + raise * 40

        const [handleX, handleY] = this.toStage(this.focus)
        const [splitX, splitY] = this.toStage(
            this.splitEnd
                .copy(this.surface.position)
                .add({ x: this.split.value, y: 0, z: this.surfaceHalf.z }),
        )
        this.onFrame({
            alive: this.markAlive(),
            total: BLADE_COUNT,
            handleX,
            handleY,
            splitX,
            splitY,
            split: this.splitShare,
        })
    }

    private toStage(point: Vector3): [number, number] {
        this.projected.copy(point).project(this.viewCamera)
        return [
            (this.projected.x * 0.5 + 0.5) * this.size.width,
            (0.5 - this.projected.y * 0.5) * this.size.height,
        ]
    }

    private moveShip(dt: number): void {
        const dx = this.focusTarget.x - this.focus.x
        const dz = this.focusTarget.z - this.focus.z
        const follow = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 9)
        this.focus.x += dx * follow
        this.focus.z += dz * follow
        this.shipPivot.position.set(this.focus.x, 1.15, this.focus.z)

        if (Math.hypot(dx, dz) > 0.4) {
            const heading = Math.atan2(dx, dz)
            const turn = Math.atan2(
                Math.sin(heading - this.shipPivot.rotation.y),
                Math.cos(heading - this.shipPivot.rotation.y),
            )
            this.shipPivot.rotation.y += turn * follow
        }
    }

    private placeSiteCamera(): void {
        this.siteCamera.position.copy(this.focus).add(SITE_CAMERA_OFFSET)
        this.siteCamera.lookAt(this.focus)
        this.siteCamera.updateMatrixWorld()
    }

    private placeViewCamera(raise: number, lift: number): void {
        const camera = this.viewCamera
        camera.position.copy(this.siteCamera.position)
        camera.quaternion.copy(this.siteCamera.quaternion)
        camera.fov = SITE_CAMERA_FOV
        for (const [shot, amount] of [
            [this.surfaceShot, raise],
            [this.overviewShot, lift],
        ] as const) {
            camera.position.lerp(shot.position, amount)
            camera.quaternion.slerp(shot.quaternion, amount)
            camera.fov += (shot.fov - camera.fov) * amount
        }
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld()
    }

    /** "전부" 상태에서는 사이트가 계산한 시야를 풀밭 전체를 덮을 만큼 넓힌다. */
    private widenVisibility(spread: number): void {
        if (spread === 0) return
        const reach = spread * 160
        const area = this.visibility
        area.frustumNearCenter.addScaledVector(area.frustumForward, -reach)
        area.frustumDepth += reach * 2
        area.frustumNearHalfWidth += reach
        area.frustumFarHalfWidth += reach
        area.radius += reach
    }

    /** grassVertex.ts가 풀을 건너뛰는 조건과 같은 식으로 서 있는 풀을 표시하고 센다. */
    private markAlive(): number {
        const area = this.visibility
        const near = area.frustumNearCenter
        const forward = area.frustumForward
        const right = area.frustumRight
        const depth = Math.max(area.frustumDepth, 0.001)
        const radiusSquared = area.radius * area.radius
        const positions = this.bladePositions
        const flags = this.bladeAlive.array
        flags.fill(0)
        this.bladeAlive.needsUpdate = true
        let alive = 0

        for (let i = 0; i < positions.length; i += 3) {
            const x = positions[i]
            const y = positions[i + 1]
            const z = positions[i + 2]
            const ox = x - near.x
            const oz = z - near.z
            const along = ox * forward.x + oz * forward.z
            if (along < 0 || along > depth) continue

            const halfWidth =
                area.frustumNearHalfWidth +
                (area.frustumFarHalfWidth - area.frustumNearHalfWidth) *
                    (along / depth)
            if (Math.abs(ox * right.x + oz * right.z) > halfWidth) continue

            const cx = x - area.center.x
            const cz = z - area.center.z
            if (cx * cx + y * y + cz * cz > radiusSquared) continue
            flags[i / 3] = 1
            alive++
        }
        return alive
    }

    private addShip(source: Object3D): void {
        const model = source.clone()
        const center = new Box3().setFromObject(model).getCenter(new Vector3())
        model.position.sub(center)
        model.scale.setScalar(0.85)
        model.traverse((child) => {
            if (!(child instanceof Mesh)) return
            const original = child.material as MeshStandardMaterial
            const tint = uniform(original.color.clone())
            child.material = new MeshDefaultMaterial({
                colorNode: original.map
                    ? texture(original.map).mul(tint)
                    : tint,
                side: original.side,
                hasDropShadows: false,
                hasLightBounce: false,
                reorientDoubleSidedNormals: false,
            })
            child.castShadow = true
        })
        // Grass는 이 이름의 물체 주변 풀을 눕힌다.
        this.shipPivot.name = "ShipPivot"
        this.shipPivot.add(model)
        this.scene.add(this.shipPivot)
    }

    /** 풀이 서 있지 않은 자리도 알아볼 수 있게 땅에 찍는 점 */
    private addBladeMarks(): void {
        const mesh = this.grass.modelGroup?.children[0] as Mesh
        const positions = mesh.geometry.getAttribute("aInstancePosition")
        this.bladePositions = positions.array as Float32Array

        const plane = new PlaneGeometry(0.18, 0.18).rotateX(-Math.PI / 2)
        const geometry = new InstancedBufferGeometry()
        geometry.setIndex(plane.getIndex())
        geometry.setAttribute("position", plane.getAttribute("position"))
        geometry.setAttribute("aInstancePosition", positions)
        geometry.instanceCount = BLADE_COUNT
        geometry.boundingSphere = new Sphere(new Vector3(), Infinity)

        this.bladeAlive = new InstancedBufferAttribute(
            new Float32Array(BLADE_COUNT),
            1,
        )
        this.bladeAlive.setUsage(DynamicDrawUsage)
        geometry.setAttribute("aAlive", this.bladeAlive)

        const material = new MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false,
        })
        material.fog = false
        const alive = attribute("aAlive", "float")
        material.positionNode = positionLocal
            .mul(mix(1, 2.2, alive))
            .add(attribute("aInstancePosition", "vec3"))
        material.colorNode = mix(color("#6f7db8"), color("#8fe08a"), alive)
        material.opacityNode = this.markOpacity.mul(mix(0.3, 0.85, alive))

        const marks = new Mesh(geometry, material)
        marks.frustumCulled = false
        marks.position.y = 0.04
        this.scene.add(marks)
    }

    private addCameraRig(model: Object3D): void {
        const material = new MeshBasicNodeMaterial({ color: "#ffd9a0" })
        material.fog = false
        const beamGeometry = new BoxGeometry(1, 1, 1)
        // 0~3: 카메라에서 땅의 네 모서리로, 4~7: 땅 위의 테두리
        for (let i = 0; i < 8; i++) {
            const beam = new Mesh(beamGeometry, material)
            beam.frustumCulled = false
            this.beams.push(beam)
            this.rig.add(beam)
        }

        for (const part of meshesOf(model)) {
            const paint = (part.material as MeshStandardMaterial).color
            const shaded = new MeshBasicNodeMaterial()
            shaded.fog = false
            shaded.colorNode = uniform(paint.clone()).mul(
                dot(normalWorld, vec3(0.35, 0.8, 0.48))
                    .mul(0.4)
                    .add(0.6),
            )
            this.cameraBody.add(new Mesh(part.geometry, shaded))
        }
        this.rig.add(this.cameraBody)
        this.scene.add(this.rig)
    }

    /** 풀잎 자리를 고르는 땅. 사이트에서는 그리지 않으므로 조각만 따로 보여 준다. */
    private addSurface(anatomy: Object3D): void {
        const original = findNode(anatomy, "surface_original")
        this.surfaceHome.copy(original.position)
        this.surfaceLift = findNode(anatomy, "surface_lift").position.y
        for (const [name, side, width] of [
            ["surface_original", -1, 0.9],
            ["surface_simplified", 1, 1.8],
        ] as const) {
            const [part] = meshesOf(findNode(anatomy, name))
            part.geometry.computeBoundingBox()
            const max = part.geometry.boundingBox?.max ?? new Vector3()
            this.surfaceHalf.max(max)
            const paint = (part.material as MeshStandardMaterial).color
            this.surface.add(this.createWire(part, paint, side, width))
        }

        const line = new MeshBasicNodeMaterial({
            color: "#ffd9a0",
            transparent: true,
        })
        line.fog = false
        line.opacityNode = this.surfaceOpacity
        const faint = line.clone()
        faint.opacityNode = this.surfaceOpacity.mul(0.4)
        const geometry = new BoxGeometry(1, 1, 1)
        // 0: 두 땅을 나누는 선, 1~4: 땅에 남은 자리, 5~8: 그 자리에서 올라온 모서리
        for (let i = 0; i < 9; i++) {
            const beam = new Mesh(geometry, i === 0 ? line : faint)
            beam.frustumCulled = false
            this.surfaceFrame.push(beam)
            this.scene.add(beam)
        }
        this.scene.add(this.surface)
    }

    /** 삼각형의 변만 진하게 그린다. side가 -1이면 나누는 선의 왼쪽, 1이면 오른쪽만 보인다. */
    private createWire(
        part: Mesh,
        paint: Color,
        side: -1 | 1,
        width: number,
    ): Mesh {
        const geometry = part.geometry.toNonIndexed()
        const count = geometry.getAttribute("position").count
        const corner = new Float32Array(count * 3)
        for (let i = 0; i < count; i++) corner[i * 3 + (i % 3)] = 1
        geometry.setAttribute("aCorner", new BufferAttribute(corner, 3))

        const material = new MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false,
        })
        material.fog = false
        const toEdge = attribute("aCorner", "vec3")
        const inside = smoothstep(
            fwidth(toEdge).mul(width - 0.8),
            fwidth(toEdge).mul(width + 0.4),
            toEdge,
        )
        const edge = float(1).sub(inside.x.min(inside.y).min(inside.z))
        const shown = step(0, positionLocal.x.sub(this.split).mul(side))
        material.colorNode = uniform(paint.clone())
        material.opacityNode = mix(0.16, 0.95, edge)
            .mul(shown)
            .mul(this.surfaceOpacity)

        const mesh = new Mesh(geometry, material)
        mesh.frustumCulled = false
        return mesh
    }

    private updateSurface(raise: number): void {
        const visible = raise > 0.001
        this.surface.visible = visible
        for (const beam of this.surfaceFrame) beam.visible = visible
        this.surface.position.copy(this.surfaceHome)
        this.surface.position.y += 0.1 + raise * this.surfaceLift
        this.surfaceOpacity.value = Math.min(raise * 3, 1)

        const { x, y, z } = this.surface.position
        const half = this.surfaceHalf
        const at = (dx: number, height: number, dz: number) =>
            new Vector3(x + dx, height, z + dz)
        stretch(
            this.surfaceFrame[0],
            at(this.split.value, y, -half.z),
            at(this.split.value, y, half.z),
            0.09,
        )
        const corners: [number, number][] = [
            [-half.x, -half.z],
            [half.x, -half.z],
            [half.x, half.z],
            [-half.x, half.z],
        ]
        corners.forEach(([dx, dz], i) => {
            const [nx, nz] = corners[(i + 1) % 4]
            const foot = at(dx, 0.15, dz)
            stretch(this.surfaceFrame[i + 1], foot, at(nx, 0.15, nz), 0.06)
            stretch(this.surfaceFrame[i + 5], foot, at(dx, y, dz), 0.06)
        })
    }

    private updateRig(lift: number): void {
        // 올라가기 시작할 때는 화면 카메라가 이 모형 안에 있다.
        this.rig.visible = lift > 0.12
        const eye = this.siteCamera.position
        this.cameraBody.position.copy(eye)
        this.cameraBody.quaternion.copy(this.siteCamera.quaternion)

        const ndcCorners = [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
        ]
        ndcCorners.forEach(([x, y], i) => {
            this.ndc.set(x, y)
            this.raycaster.setFromCamera(this.ndc, this.siteCamera)
            this.raycaster.ray.intersectPlane(this.ground, this.corners[i])
            this.corners[i].y = 0.3
        })
        this.corners.forEach((corner, i) => {
            stretch(this.beams[i], eye, corner, 0.16)
            stretch(this.beams[i + 4], corner, this.corners[(i + 1) % 4], 0.34)
        })
    }

    private readSize(): void {
        this.size.width = Math.max(1, this.host.clientWidth)
        this.size.height = Math.max(1, this.host.clientHeight)
        this.size.pixelRatio = Math.min(window.devicePixelRatio, 2)
    }
}

function approach(
    value: number,
    target: number,
    dt: number,
    seconds: number,
): number {
    const step = dt / seconds
    return value < target
        ? Math.min(value + step, target)
        : Math.max(value - step, target)
}

function smooth(t: number): number {
    return t * t * (3 - 2 * t)
}

function stretch(beam: Mesh, from: Vector3, to: Vector3, width: number): void {
    beam.position.lerpVectors(from, to, 0.5)
    beam.lookAt(to)
    beam.scale.set(width, width, from.distanceTo(to))
}

function findNode(root: Object3D, name: string): Object3D {
    const node = root.getObjectByName(name)
    if (!node) throw new Error(`meadow: "${name}" is missing in the model`)
    return node
}

function meshesOf(root: Object3D): Mesh[] {
    const meshes: Mesh[] = []
    root.traverse((child) => {
        if (child instanceof Mesh) meshes.push(child)
    })
    return meshes
}

function readShot(root: Object3D, name: string): Shot {
    const node = findNode(root, name)
    const camera = node.getObjectByProperty("isPerspectiveCamera", true)
    if (!(camera instanceof PerspectiveCamera)) {
        throw new Error(`meadow: "${name}" is not a camera`)
    }
    const target = findNode(root, `${name}_target`).position.clone()
    const direction = node.position.clone().sub(target)
    const distance = direction.length()
    return {
        fov: camera.fov,
        target,
        direction: direction.normalize(),
        distance,
        position: new Vector3(),
        quaternion: new Quaternion(),
    }
}

/** 화면이 구도보다 좁으면 그만큼 뒤로 물러난다. */
function frameShot(shot: Shot, widen: number, limit = Infinity): void {
    const distance = Math.min(shot.distance * Math.max(1, widen), limit)
    const probe = new PerspectiveCamera()
    probe.position.copy(shot.target).addScaledVector(shot.direction, distance)
    probe.lookAt(shot.target)
    shot.position.copy(probe.position)
    shot.quaternion.copy(probe.quaternion)
}
