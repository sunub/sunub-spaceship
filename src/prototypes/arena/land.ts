// 대륙의 모양과 높이. 바닥, 절벽, 길, 우주선이 모두 이 파일의 값을 쓴다.
// 원래 바닥(100×100)은 그대로 두고, 그 둘레를 해안까지 넓혀 무한한 바닥 위에 올린다.

/** 무한한 바닥의 높이. 대륙의 윗면은 0이다. */
export const SEA = -6

/** 해안에서 이만큼 떨어진 곳부터 우주선과 길이 떠오르기 시작한다. */
const CLIMB = 12

/** 원점에서 본 방향(라디안, x축에서 z축 쪽으로)마다 해안까지의 거리 */
export function coast(angle: number): number {
    const x = Math.abs(Math.cos(angle))
    const z = Math.abs(Math.sin(angle))
    // 모서리가 많이 둥근 네모. 원래 바닥의 네 귀퉁이까지 모두 들어온다.
    const base = 84 / (x ** 4 + z ** 4) ** (1 / 4)
    const wave = (times: number, shift: number) =>
        0.5 + 0.5 * Math.sin(angle * times + shift)
    return base + 7 * wave(3, 1) + 4 * wave(5, 2.1) + 1.6 * wave(13, 0.4)
}

/** 해안에서 떨어진 거리. 바다 쪽이면 0보다 크고, 대륙 위면 0보다 작다. */
export const offshore = (x: number, z: number): number =>
    Math.hypot(x, z) - coast(Math.atan2(z, x))

/** 그 자리의 바닥 높이. 우주선과 길이 절벽 앞에서 부드럽게 떠오른다. */
export function ground(x: number, z: number): number {
    const t = Math.min(Math.max(offshore(x, z) / CLIMB, 0), 1)
    return SEA * t * t * (3 - 2 * t)
}

type Point = readonly [number, number]

/** 산 사이의 골짜기로 이어지는 상륙 지점 */
export const SHORE: Point = [30, 82]

/** 처음 서는 자리와, 상륙 지점까지 길이 지나는 점 */
export const CROSSING: readonly Point[] = [
    [122, 199],
    [108, 177],
    [92, 161],
    [76, 139],
    [54, 123],
    [40, 103],
    SHORE,
]
