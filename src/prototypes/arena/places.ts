import { CatmullRomCurve3, Vector3 } from "three/webgpu"
import { around, far, type Ground, type Point, type Way } from "./around"
import { CROSSING, coast, offshore, SHORE } from "./land"

// 필드에서 찾아갈 수 있는 곳과, 그 사이를 잇는 길.
// 길은 손으로 놓았다. 자동으로 찾은 길은 우주선이 움직일 때마다 떨린다.

export type PlaceId = "arena" | "site" | "blog" | "github" | "about"

export interface Place {
    id: PlaceId
    name: string
    line: string
    /** 이 안에 들어오면 도착이다. */
    center: readonly [number, number]
    reach: number
    /** 길이 끝나는 자리. 바로 가기를 누르면 여기에 내린다. */
    door: readonly [number, number]
}

/** 경기장의 가운데와, 앞쪽(+Z)이 카메라를 향하도록 돌린 각도 */
export const ARENA = { x: -2, z: -4, turn: Math.atan2(8, 10) } as const

/**
 * 가장 먼저 가는 경기장을 가운데 두고, 나머지를 네 방향으로 떼어 놓는다.
 * 가장 가까운 두 곳이 48칸이라, 다음 곳까지 4초 넘게 날아간다.
 */
export const PLACES: readonly Place[] = [
    {
        id: "arena",
        name: "Betting duck",
        line: "승부를 예측해 코인을 거는 경기장",
        center: [ARENA.x, ARENA.z],
        reach: 7.4,
        door: [0, -1.5],
    },
    {
        id: "site",
        name: "이 사이트 제작기",
        line: "이 공간을 어떻게 만들었는지",
        center: [-34, -43],
        reach: 4.5,
        door: [-32.8, -41.7],
    },
    {
        id: "blog",
        name: "Sunub Blog",
        line: "직접 디자인하고 개발한 블로그",
        center: [43, 14],
        reach: 4.5,
        door: [44.2, 15.3],
    },
    {
        id: "github",
        name: "GitHub",
        line: "3D 설계 파일 변환 도구와 개인 프로젝트",
        center: [32, -45],
        reach: 4.5,
        door: [31.4, -43],
    },
    {
        id: "about",
        name: "소개",
        line: "작업물 한눈에 보기",
        center: [-38, 30],
        reach: 4.5,
        door: [-34.4, 30.6],
    },
]

/** 기존 구역의 이름 */
const OUTPOSTS: Record<string, PlaceId> = {
    about: "about",
    "sunub-blog": "blog",
    "making-of": "site",
    github: "github",
}

export const placeOfOutpost = (id: string): PlaceId | undefined => OUTPOSTS[id]

export const placeOf = (id: PlaceId): Place =>
    PLACES.find((place) => place.id === id) ?? PLACES[0]

/** 땅 위에 있는 길의 갈림목 */
const TURNS: Record<string, Point> = {
    shore: SHORE,
    pass: [27, 66],
    vale: [14, 48],
    bend: [10, 28],
    // 경기장을 도는 길
    front: [5, 11],
    right: [11, 1],
    behind: [9, -16],
    back: [-8, -20],
    left: [-16, -8],
    corner: [-12, 9],
    // 블로그 쪽
    ford: [35, 48],
    lea: [41, 30],
    heath: [27, 12],
    porch: [37, 19],
    eave: [50, 11],
    ridge: [46, -6],
    // GitHub 쪽
    cleft: [39, -25],
    notch: [27, -20],
    moor: [16, -45],
    // 제작기 쪽
    fell: [-9, -45],
    dell: [-10, -33],
    west: [-33, -17],
    // 소개 쪽
    glen: [-35, 7],
    grove: [-13, 26],
    beach: [-13, 43],
    arena: placeOf("arena").door,
    site: placeOf("site").door,
    blog: placeOf("blog").door,
    github: placeOf("github").door,
    about: placeOf("about").door,
}

/** 목적지의 원 안으로 이만큼 들어간 자리까지 비어 있어야 한다. */
const INSIDE = 1
/** 나갈 길이 없는 좁은 틈에서만 쓰는, 양옆에 비워 둘 너비 */
const SLIM = 0.3

const ROADS: readonly (readonly [string, string])[] = [
    ["shore", "pass"],
    ["pass", "vale"],
    ["vale", "bend"],
    ["bend", "front"],
    ["front", "arena"],
    ["right", "arena"],
    ["corner", "arena"],
    ["front", "right"],
    ["right", "behind"],
    ["behind", "back"],
    ["back", "left"],
    ["left", "corner"],
    ["corner", "front"],
    ["pass", "ford"],
    ["vale", "ford"],
    ["ford", "lea"],
    ["lea", "blog"],
    ["right", "heath"],
    ["bend", "heath"],
    ["heath", "porch"],
    ["lea", "porch"],
    ["porch", "blog"],
    ["blog", "eave"],
    ["eave", "ridge"],
    ["heath", "ridge"],
    ["ridge", "cleft"],
    ["cleft", "github"],
    ["behind", "notch"],
    ["right", "notch"],
    ["notch", "ridge"],
    ["notch", "github"],
    ["github", "moor"],
    ["moor", "fell"],
    ["fell", "site"],
    ["back", "dell"],
    ["dell", "fell"],
    ["dell", "site"],
    ["left", "west"],
    ["west", "site"],
    ["west", "glen"],
    ["left", "glen"],
    ["glen", "about"],
    ["corner", "grove"],
    ["bend", "grove"],
    ["grove", "about"],
    ["grove", "beach"],
    ["vale", "beach"],
    ["beach", "about"],
]

/** 길마다의 두 끝. 이 둘레에는 나무와 수정을 놓지 않는다. */
export const WAYS = ROADS.map(([a, b]) => [TURNS[a], TURNS[b]] as const)

/** 바다 위에서 상륙 지점까지. 땅을 가로지르지 않는다. */
function toShore(from: Point): Point[] {
    const here = Math.atan2(from[1], from[0])
    const there = Math.atan2(SHORE[1], SHORE[0])
    const turn = Math.atan2(Math.sin(there - here), Math.cos(there - here))
    if (Math.abs(turn) < 0.6) {
        // 지금보다 땅에 가까운 첫 점부터 이어 간다. 되돌아가는 길이 나오지 않는다.
        const left = offshore(...from) - 8
        const next = CROSSING.findIndex((point) => offshore(...point) < left)
        return next < 0 ? [SHORE] : CROSSING.slice(next)
    }
    const steps = Math.ceil(Math.abs(turn) / 0.35)
    return Array.from({ length: steps }, (_, i): Point => {
        if (i === steps - 1) return SHORE
        const angle = here + (turn * (i + 1)) / steps
        const reach = coast(angle) + 14
        return [Math.cos(angle) * reach, Math.sin(angle) * reach]
    })
}

/** 곧장 다가갈 때 목적지의 원에 들어서는 자리 */
function edgeOf(name: string, from: Point): Point {
    const place = PLACES.find(({ id }) => id === name)
    if (!place) return TURNS[name]
    const { center, reach } = place
    const t = Math.max(1 - (reach - INSIDE) / far(from, center), 0)
    return [
        from[0] + (center[0] - from[0]) * t,
        from[1] + (center[1] - from[1]) * t,
    ]
}

/** 거쳐 갈 수 있는 갈림목. 다른 장소의 원 안에 있는 것은 쓰지 않는다. */
const turnsTo = (to: string) =>
    Object.keys(TURNS).filter((name) =>
        PLACES.every(
            ({ id, center, reach }) =>
                id === to || far(TURNS[name], center) > reach,
        ),
    )

/** a에서 b로 곧장 갈 때 가운데와 가장 가까워지는 거리 */
function gapTo(center: Point, a: Point, b: Point): number {
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const along = (center[0] - a[0]) * dx + (center[1] - a[1]) * dz
    const t = Math.min(Math.max(along / (dx * dx + dz * dz || 1), 0), 1)
    return far(center, [a[0] + dx * t, a[1] + dz * t])
}

/** 목적지에서 거꾸로 잰, 갈림목마다의 남은 거리와 다음 갈림목 */
function measure(to: string) {
    const left = new Set(turnsTo(to))
    const cost: Record<string, number> = { [to]: 0 }
    const next: Record<string, string> = {}
    while (left.size) {
        const here = [...left].reduce((a, b) =>
            (cost[a] ?? Number.POSITIVE_INFINITY) <=
            (cost[b] ?? Number.POSITIVE_INFINITY)
                ? a
                : b,
        )
        left.delete(here)
        for (const road of ROADS) {
            if (!road.includes(here)) continue
            const other = road[0] === here ? road[1] : road[0]
            if (!left.has(other)) continue
            const total = cost[here] + far(TURNS[here], TURNS[other])
            if (total < (cost[other] ?? Number.POSITIVE_INFINITY)) {
                cost[other] = total
                next[other] = here
            }
        }
    }
    return { cost, next }
}

/**
 * 지나가다 엉뚱한 곳의 안내가 뜨지 않게, 장소의 원도 막힌 것으로 친다.
 * 들어가서 끝나는 것은 되고 가로지르는 것은 안 된다. 이미 들어와 있는 원은 나갈 수 있다.
 */
function calm(start: Point, ground: Ground): Ground {
    const rings = PLACES.filter(
        ({ center, reach }) => far(start, center) > reach,
    )
    return {
        free: (at) => ground.free(at),
        open: (a, b) =>
            rings.every(
                ({ center, reach }) =>
                    far(b, center) < reach || gapTo(center, a, b) > reach,
            ) && ground.open(a, b),
    }
}

/** 곧장 가는 것보다 이만큼 넘게 멀면, 눈앞의 것을 돌아가는 길도 찾아 견준다. */
const DETOUR = 1.5
const DETOUR_MORE = 8

/** 곧장 갈 수 있는 갈림목이 없거나 멀리 돌게 되면, 막힌 것을 돌아 나간다. */
function leadTo(
    start: Point,
    to: string,
    names: readonly string[],
    cost: Record<string, number>,
    ground: Ground,
): Way | null {
    const seen = names.find((name) => ground.open(start, TURNS[name]))
    // 뒤에서 다가가면 문이 건물에 가린다. 그때는 원에 닿는 자리에서 길을 끝낸다.
    const edge = edgeOf(to, start)
    const left = seen
        ? far(start, TURNS[seen]) + cost[seen]
        : Number.POSITIVE_INFINITY
    if (seen !== to && far(start, edge) < left && ground.open(start, edge)) {
        return { name: to, points: [edge] }
    }
    const plain = seen ? { name: seen, points: [TURNS[seen]] } : null
    if (left < far(start, edge) * DETOUR + DETOUR_MORE) return plain
    const goals = names.map((name) => ({
        name,
        at: TURNS[name],
        left: cost[name],
    }))
    const way = around(start, goals, ground)
    if (!way || !plain) return way ?? plain
    let total = cost[way.name]
    for (const [i, point] of way.points.entries()) {
        total += far(way.points[i - 1] ?? start, point)
    }
    return total < left ? way : plain
}

/** 땅 위의 한 점에서 목적지까지 거쳐 갈 점 */
function onRoads(start: Point, to: PlaceId | "shore", ground: Ground): Point[] {
    const { cost, next } = measure(to)
    const names = turnsTo(to).sort(
        (a, b) =>
            far(start, TURNS[a]) + cost[a] - far(start, TURNS[b]) - cost[b],
    )
    const slim: Ground = {
        free: (at) => ground.free(at),
        open: (a, b) => ground.open(a, b, SLIM),
    }
    const find = (ground: Ground) => leadTo(start, to, names, cost, ground)
    const lead = find(calm(start, ground)) ??
        find(ground) ??
        find(slim) ?? { name: names[0], points: [TURNS[names[0]]] }
    const points = [...lead.points]
    for (let turn = lead.name; turn !== to; ) {
        turn = next[turn]
        points.push(TURNS[turn])
    }
    // 바로 앞의 갈림목은 되도록 건너뛰어, 길의 처음이 꺾이지 않게 한다.
    if (
        points.length > 1 &&
        far(start, points[0]) <= 1.2 &&
        ground.open(start, points[1])
    ) {
        points.shift()
    }
    return points
}

/** 모서리를 둥글리다 장애물에 닿으면, 이만큼 앞뒤에 점을 더해 길에 바짝 붙인다. */
const HUG = 1.6

/** 굽은 길로 이었을 때 산이나 나무에 닿지 않게 한다. */
function hug(
    points: Vector3[],
    to: PlaceId | "shore",
    ground: Ground,
): Vector3[] {
    if (points.length < 3) return points
    const place = PLACES.find(({ id }) => id === to)
    const spots = new CatmullRomCurve3(points, false, "centripetal").getPoints(
        points.length * 10,
    )
    const closed = spots.some((spot, i) => {
        const at: Point = [spot.x, spot.z]
        if (i === 0 || (place && far(at, place.center) < place.reach)) {
            return false
        }
        return !ground.open([spots[i - 1].x, spots[i - 1].z], at)
    })
    if (!closed) return points
    const toward = (a: Vector3, b: Vector3) =>
        a.clone().lerp(b, Math.min(HUG / Math.max(a.distanceTo(b), 0.01), 0.4))
    return points.flatMap((point, i) => {
        const back = points[i - 1]
        const next = points[i + 1]
        if (!back || !next) return [point]
        return [toward(point, back), point, toward(point, next)]
    })
}

/** 지금 자리에서 목적지까지 거쳐 갈 점 */
export function route(
    from: Vector3,
    to: PlaceId | "shore",
    ground: Ground,
): Vector3[] {
    const start: Point = [from.x, from.z]
    const sea = offshore(...start) > 0 ? toShore(start) : []
    const land =
        sea.length && to === "shore"
            ? []
            : onRoads(sea.at(-1) ?? start, to, ground)
    const points = [start, ...sea, ...land]
    return hug(
        points.map(([x, z]) => new Vector3(x, 0, z)),
        to,
        calm(start, ground),
    )
}
