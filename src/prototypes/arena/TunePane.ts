import type { BindingParams, FolderApi } from "tweakpane"
import { TweakPane } from "@/Debug/TweakPane"
import type { BoundsView } from "./BoundsView"
import { type Bounds, ORIGINAL_RANGE, RANGE, type Range } from "./bounds"
import { type PathLight, STREAM, type Stream } from "./PathLight"
import { ORIGINAL_TURNING, TURNING, type Turning } from "./turning"

const STREAM_ROWS = {
    amount: { label: "입자 수 (1칸에)", min: 1, max: 40, step: 1 },
    waves: { label: "빛의 빈도 (번/초)", min: 0, max: 2, step: 0.05 },
    gather: { label: "모이는 정도 (%)", min: 0, max: 100, step: 5 },
}
const TURNING_ROWS = {
    speed: { label: "도는 세기 (도/초)", min: 30, max: 220, step: 5 },
    response: { label: "키 반응", min: 0.03, max: 0.4, step: 0.01 },
    lean: { label: "기울기 (도)", min: 0, max: 45, step: 1 },
    leanPace: { label: "기우는 빠르기", min: 1, max: 15, step: 0.5 },
}
const RANGE_ROWS = {
    front: { label: "앞 살피는 거리", min: 0, max: 2, step: 0.01 },
    side: { label: "살피는 폭 (절반)", min: 0.1, max: 1.2, step: 0.05 },
    body: { label: "몸통 크기 (%)", min: 40, max: 100, step: 5 },
    around: { label: "건축물 여유", min: -0.5, max: 1, step: 0.05 },
    exact: { label: "산 모양대로" },
}

interface Part<T extends object> {
    title: string
    /** 맞추던 값을 새로 고쳐도 남기는 이름 */
    kept: string
    rows: Record<keyof T & string, BindingParams>
    chosen: T
    /** 원래 사이트의 값. 원래 없던 것이면 비운다. */
    original?: T
    apply: (values: T) => void
}

/**
 * 길과 조종, 충돌 범위를 직접 맞춰 보는 창. 개발 서버에서만 열린다.
 * @param turn 맞춘 조종 값을 우주선에 바로 넣는다.
 */
export function openTunePane(
    path: PathLight,
    turn: (turning: Turning) => void,
    bounds: Bounds,
    view: BoundsView,
): void {
    const pane = TweakPane.getInstance({ title: "조절" })
    const box = pane.element.parentElement
    // 소리 단추를 가리지 않게 그 아래에 둔다.
    const spot = { top: "88px", width: "320px", zIndex: "45" }
    if (box) Object.assign(box.style, spot)

    addPart<Stream>(pane, {
        title: "안내하는 길",
        kept: "arena-stream",
        rows: STREAM_ROWS,
        chosen: STREAM,
        apply: (values) => path.tune(values),
    })
    addPart(pane, {
        title: "좌우 움직임",
        kept: "arena-turning",
        rows: TURNING_ROWS,
        chosen: TURNING,
        original: ORIGINAL_TURNING,
        apply: turn,
    })
    const range = addPart<Range>(pane, {
        title: "부딪히는 범위",
        kept: "arena-range",
        rows: RANGE_ROWS,
        chosen: RANGE,
        original: ORIGINAL_RANGE,
        apply: (values) => {
            bounds.fit(values)
            view.rebuild()
        },
    })
    range.addBinding(view.group, "visible", { label: "범위 보기" })
    range.addBinding(view, "ahead", {
        label: "앞 물체까지",
        readonly: true,
        format: (away: number) => (away < 10 ? away.toFixed(2) : "10 넘음"),
    })
    range.addBinding(view, "stopped", { label: "멈춤", readonly: true })
}

function addPart<T extends object>(pane: TweakPane, part: Part<T>): FolderApi {
    const values: T = { ...part.chosen, ...recall<T>(part.kept) }
    const folder = pane.addFolder({ title: part.title })
    for (const name of Object.keys(part.rows) as (keyof T & string)[]) {
        folder
            .addBinding(values, name, part.rows[name])
            .on("change", ({ last }) => {
                part.apply(values)
                localStorage.setItem(part.kept, JSON.stringify(values))
                // 막대에 초점이 남으면 방향키가 우주선과 막대를 함께 움직인다.
                const { activeElement } = document
                if (last && activeElement instanceof HTMLElement) {
                    activeElement.blur()
                }
            })
    }
    const use = (chosen: T) => () => {
        Object.assign(values, chosen)
        folder.refresh()
    }
    folder.addButton({ title: "정한 값으로" }).on("click", use(part.chosen))
    if (part.original) {
        const original = use(part.original)
        folder.addButton({ title: "원래 값으로" }).on("click", original)
    }
    part.apply(values)
    return folder
}

function recall<T>(kept: string): Partial<T> {
    try {
        return JSON.parse(localStorage.getItem(kept) ?? "{}")
    } catch {
        return {}
    }
}
