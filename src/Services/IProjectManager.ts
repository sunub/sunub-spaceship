import type { ProjectData } from "@/Manager/ProjectManager"
import type { ProjectOutpost } from "@/Models/ProjectOutpost"

export interface IProjectManager {
    outposts: ProjectOutpost[]
    initialize(): Promise<void>
    attachPreparedOutposts(): void
    setOutpostsVisible(visible: boolean): void
    getProjects(): ProjectData[]
    handleInteraction(): void
    update(deltaTime: number): void
    getProjectById(id: string): ProjectData | undefined
}
