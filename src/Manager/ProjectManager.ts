import type { RigidBody } from "@dimforge/rapier3d-compat"
import { inject, injectable } from "inversify"
import { Vector3 } from "three/webgpu"
import { GAME_CONTEXT } from "@/core/DI/DITypes"
import type { EventBus } from "@/core/EventBus/EventBus"
import { GameEvents } from "@/core/EventBus/EventBusType"
import type { ProjectData } from "@/core/ProjectRegistry"
import type { IProjectManager } from "@/Services/IProjectManager"
import type { ProjectOutpost } from "../Models/ProjectOutpost"

@injectable()
export class ProjectManager implements IProjectManager {
    public outposts: ProjectOutpost[] = []
    private lastInteractionTime: number = 0
    private readonly INTERACTION_COOLDOWN: number = 500
    // 시작점(0, 0) 둘레의 작은 허브. 16:9 첫 화면에 네 구역이 모두 들어오는 좌표다.
    private projects: ProjectData[] = [
        {
            id: "about",
            title: "소개",
            description:
                "우주선을 조종하며 작업물을 둘러보는 sunub의 포트폴리오입니다.",
            tags: [],
            position: new Vector3(-4, 0, 0),
        },
        {
            id: "sunub-blog",
            title: "Sunub Blog",
            description:
                "AWS 인프라 기반의 CI/CD 파이프라인과 성능 최적화를 적용하여 직접 배포·운영 중인 풀스택 블로그 프로젝트",
            url: "https://sunub.vercel.app/",
            tags: [
                "React",
                "TypeScript",
                "Next.js",
                "NestJS",
                "MDX",
                "Vitest",
                "Framer-motion",
                "Styled-Components",
                "Playwright",
            ],
            position: new Vector3(8, 0, 0),
        },
        {
            id: "making-of",
            title: "이 사이트 제작기",
            description:
                "WebGPU로 그린 3D 공간을 웹에서 가볍게 보여 주기 위해 모델과 텍스처를 압축하고, 카메라에 보이는 풀만 계산하도록 만든 과정입니다.",
            url: "https://github.com/sunub/sunub-spaceship",
            tags: ["TypeScript", "Three.js", "WebGPU", "Rapier3D", "KTX2"],
            position: new Vector3(-11, 0, 8),
        },
        {
            id: "github",
            title: "GitHub",
            description: "sunub가 작업 중인 프로젝트들을 확인 할 수 있습니다.",
            url: "https://github.com/sunub",
            tags: [],
            position: new Vector3(6, 0, -18),
        },
    ]

    constructor(
        @inject(GAME_CONTEXT.FACTORY.ProjectOutpostFactory)
        private projectOutpostFactory: (
            projectData: ProjectData,
        ) => ProjectOutpost,
        @inject(GAME_CONTEXT.CORE.EventBus) private eventBus: EventBus,
    ) {
        this.eventBus.on(GameEvents.PLAYER_READY, (payload) => {
            this.setTrackingTargets(payload.spaceshipRigidBody)
        })
    }

    public async initialize() {
        const projectObjectPromise = this.projects.map(async (data) => {
            const outpost = this.projectOutpostFactory(data)
            await outpost.initialize(false)
            return outpost
        })

        this.outposts = await Promise.all(projectObjectPromise)
    }

    public attachPreparedOutposts(): void {
        this.outposts.forEach((outpost) => {
            outpost.attachToScene?.()
        })
    }

    public setOutpostsVisible(visible: boolean): void {
        this.outposts.forEach((outpost) => {
            outpost.setVisible?.(visible)
        })
    }

    private setTrackingTargets(shipBody: RigidBody) {
        this.outposts.forEach((outpost) => {
            outpost.setTrackingTarget(shipBody)
        })
    }

    public getProjects(): ProjectData[] {
        return this.projects
    }

    public handleInteraction() {
        const now = Date.now()
        if (now - this.lastInteractionTime < this.INTERACTION_COOLDOWN) {
            return
        }
        this.lastInteractionTime = now
        const activeOutpost = this.outposts.find((outpost) => outpost.isInside)
        if (activeOutpost) {
            this.eventBus.emit(GameEvents.PROJECT_INTERACTION_REQUESTED, {
                project: activeOutpost.data,
            })
        }
    }

    public update(deltaTime: number): void {
        for (const outpost of this.outposts) {
            outpost.update(deltaTime)
        }
    }

    public getProjectById(id: string): ProjectData | undefined {
        return this.projects.find((p) => p.id === id)
    }
}
