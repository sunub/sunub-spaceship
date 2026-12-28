import { offshore } from "./land"

// 갈림목이 하나도 보이지 않는 자리에서, 장애물을 돌아 갈림목까지 가는 길을 찾는다.
// 손으로 놓은 길에 닿을 때까지만 쓰므로, 자주 다니는 길의 모양은 바뀌지 않는다.

export type Point = readonly [number, number]

/** 땅 위에서 무엇이 막고 있는지 */
export interface Ground {
    /** 우주선이 서 있을 만큼 비어 있는지 */
    free(at: Point): boolean
    /** 두 점 사이를 우주선이 곧장 지날 수 있는지. wide는 양옆에 비워 둘 너비다. */
    open(a: Point, b: Point, wide?: number): boolean
}

/** 땅을 나눈 칸의 크기. 큰 칸으로 빠져나가지 못하는 좁은 틈에서만 작은 칸을 쓴다. */
const CELLS = [3, 1.5] as const
/** 해안에서 이만큼 안쪽까지만 다닌다. */
const INLAND = -3
/** 갈림목이 이만큼 가까우면 곧장 갈 수 있는지 살핀다. */
const NEAR = 9

const SIDES = [-1, 0, 1].flatMap((x) =>
    [-1, 0, 1].filter((z) => x || z).map((z) => [x, z] as const),
)

export const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

interface Goal {
    name: string
    at: Point
    /** 여기서 목적지까지 남은 거리 */
    left: number
}

/** 첫 갈림목과, 거기까지 거쳐 갈 점 */
export interface Way {
    name: string
    points: Point[]
}

interface Step {
    at: Point
    from: Step | null
    /** 여기까지 온 거리 */
    gone: number
    /** 막힌 것이 없다고 칠 때, 여기를 거쳐 목적지까지 가는 거리 */
    whole: number
}

/** 막힌 것이 없는 점만 남겨, 칸을 따라 꺾인 길을 곧게 편다. */
function straighten(points: Point[], ground: Ground): Point[] {
    const kept: Point[] = []
    let here = points[0]
    for (let i = 1; i < points.length; ) {
        let next = points.length - 1
        while (next > i && !ground.open(here, points[next])) next--
        here = points[next]
        kept.push(here)
        i = next + 1
    }
    return kept
}

/** 돌아서 닿을 수 있는 갈림목 가운데, 목적지까지 가장 가까운 것과 거기까지의 점 */
export function around(
    start: Point,
    goals: readonly Goal[],
    ground: Ground,
): Way | null {
    for (const cell of CELLS) {
        const way = search(start, goals, ground, cell)
        if (way) return way
    }
    return null
}

function search(
    start: Point,
    goals: readonly Goal[],
    ground: Ground,
    cell: number,
): Way | null {
    // 목적지에 가까워지는 쪽부터 살핀다. 고르게 넓혀 가면 산 뒤에서 몇 배를 더 살핀다.
    const left = (at: Point) =>
        goals.reduce(
            (least, goal) => Math.min(least, far(at, goal.at) + goal.left),
            Number.POSITIVE_INFINITY,
        )
    const seen = new Map<string, number>()
    const edge: Step[] = [
        { at: start, from: null, gone: 0, whole: left(start) },
    ]
    let best: { goal: Goal; step: Step; total: number } | null = null
    while (edge.length) {
        let i = 0
        for (let j = 1; j < edge.length; j++) {
            if (edge[j].whole < edge[i].whole) i = j
        }
        const [step] = edge.splice(i, 1)
        if (best && step.whole >= best.total) break
        for (const goal of goals) {
            const reach = far(step.at, goal.at)
            const total = step.gone + reach + goal.left
            if (reach > NEAR || (best && total >= best.total)) continue
            if (ground.open(step.at, goal.at)) best = { goal, step, total }
        }
        const x = Math.round(step.at[0] / cell)
        const z = Math.round(step.at[1] / cell)
        for (const [dx, dz] of SIDES) {
            const at: Point = [(x + dx) * cell, (z + dz) * cell]
            const key = at.join()
            const gone = step.gone + far(step.at, at)
            if (gone >= (seen.get(key) ?? Number.POSITIVE_INFINITY)) continue
            if (offshore(...at) > INLAND || !ground.open(step.at, at)) continue
            seen.set(key, gone)
            edge.push({ at, from: step, gone, whole: gone + left(at) })
        }
    }
    if (!best) return null
    const points = [best.goal.at]
    for (let step: Step | null = best.step; step; step = step.from) {
        points.unshift(step.at)
    }
    return { name: best.goal.name, points: straighten(points, ground) }
}
