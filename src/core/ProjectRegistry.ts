import type { Vector3 } from "three/webgpu"

export interface ProjectData {
    id: string
    title: string
    description: string
    /** 외부 링크가 없는 구역은 비워 둔다. */
    url?: string
    tags: string[]
    position: Vector3
    image?: string
}
