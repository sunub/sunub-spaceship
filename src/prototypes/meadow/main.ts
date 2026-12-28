import "reflect-metadata"
import { MeadowStage } from "./MeadowStage"
import { renderMeasurements } from "./measurements"

type Chapter = "surface" | "culling"

const TITLES: Record<Chapter, string> = {
    surface: "풀이 심기는 땅",
    culling: "보이지 않는 풀",
}

const LEADS = {
    surface: {
        opening:
            "풀잎이 심긴 땅은 화면에 한 번도 나오지 않습니다. 들어 올려서 직접 확인해 보세요.",
        open: "처음 만든 땅은 삼각형이 촘촘해서 면처럼 보입니다. 가운데 선을 끌어 비교해 보세요.",
    },
    opening:
        "우주선을 따라다니는 카메라로 본 풀밭입니다. 화면 밖의 풀은 지금 어떻게 되어 있을까요?",
    above: {
        visible:
            "풀은 카메라가 보는 곳에만 서 있었습니다. 시야를 끌어 옮기면 그 자리의 풀만 일어섭니다.",
        all: "화면 밖의 풀까지 모두 세웠습니다. 카메라로 돌아가면 화면이 달라질까요?",
    },
    site: {
        visible:
            "화면에 들어온 풀만 서 있는 상태입니다. ‘전부’로 바꿔도 화면은 거의 그대로입니다.",
        all: "화면 밖의 풀까지 모두 서 있는 상태입니다. 그래도 화면은 거의 그대로입니다.",
    },
}

const SPLIT_STEP = 0.05
const SPLIT_KEYS: Record<string, number> = {
    ArrowLeft: -SPLIT_STEP,
    ArrowDown: -SPLIT_STEP,
    ArrowRight: SPLIT_STEP,
    ArrowUp: SPLIT_STEP,
    Home: -1,
    End: 1,
}

const NUDGE = 5
const NUDGE_KEYS: Record<string, [number, number]> = {
    ArrowUp: [0, -NUDGE],
    ArrowDown: [0, NUDGE],
    ArrowLeft: [-NUDGE, 0],
    ArrowRight: [NUDGE, 0],
    KeyW: [0, -NUDGE],
    KeyS: [0, NUDGE],
    KeyA: [-NUDGE, 0],
    KeyD: [NUDGE, 0],
}

function find<T extends HTMLElement>(id: string): T {
    const node = document.getElementById(id)
    if (!node) throw new Error(`meadow: #${id} is missing`)
    return node as T
}

const section = document.querySelector<HTMLElement>(".scene") as HTMLElement
const host = find("stage")
const canvas = find<HTMLCanvasElement>("stage-canvas")
const aim = find<HTMLButtonElement>("aim")
const splitter = find("splitter")
const lift = find<HTMLButtonElement>("lift")
const next = find<HTMLButtonElement>("next")
const title = find("scene-title")
const lead = find("scene-lead")
const status = find("stage-status")
const alive = find("alive")
const meter = find("meter")
const modes = document.querySelectorAll<HTMLInputElement>("input[name=mode]")
const chapterLinks =
    document.querySelectorAll<HTMLButtonElement>("[data-go-chapter]")

let chapter: Chapter = "surface"
let lifted = false
let revealed = false
let mode: "visible" | "all" = "visible"

function describe(): string {
    if (chapter === "surface") {
        return lifted ? LEADS.surface.open : LEADS.surface.opening
    }
    return revealed ? LEADS[lifted ? "above" : "site"][mode] : LEADS.opening
}

function render(): void {
    section.dataset.chapter = chapter
    section.dataset.view = lifted ? "lifted" : "site"
    section.toggleAttribute("data-revealed", revealed)
    title.textContent = TITLES[chapter]
    lead.textContent = describe()
    lift.textContent =
        chapter === "surface"
            ? lifted
                ? "땅 내려놓기"
                : "땅 들어 올리기"
            : lifted
              ? "카메라로 돌아가기"
              : "위에서 보기"
    next.hidden = !(chapter === "surface" && lifted)
    for (const link of chapterLinks) {
        const current = link.dataset.goChapter === chapter
        if (current) link.setAttribute("aria-current", "true")
        else link.removeAttribute("aria-current")
    }
}

function connect(stage: MeadowStage): void {
    const format = new Intl.NumberFormat("ko-KR")
    let lastAlive = -1

    let lastPercent = -1

    stage.onFrame = (frame) => {
        aim.style.transform = `translate(${frame.handleX}px, ${frame.handleY}px) translate(-50%, -50%)`
        splitter.style.transform = `translate(${frame.splitX}px, ${frame.splitY}px) translate(-50%, -50%)`
        const percent = Math.round(frame.split * 100)
        if (percent !== lastPercent) {
            lastPercent = percent
            splitter.setAttribute("aria-valuenow", String(percent))
        }
        if (frame.alive === lastAlive) return
        lastAlive = frame.alive
        alive.textContent = format.format(frame.alive)
        find("total").textContent = format.format(frame.total)
        meter.style.setProperty("--share", String(frame.alive / frame.total))
    }

    const apply = () => {
        stage.setView(
            lifted ? (chapter === "surface" ? "surface" : "above") : "site",
        )
        stage.setShowAll(chapter === "culling" && mode === "all")
        render()
    }

    lift.addEventListener("click", () => {
        lifted = !lifted
        if (chapter === "culling") revealed = true
        apply()
    })

    const goTo = (target: Chapter) => {
        if (target === chapter) return
        chapter = target
        lifted = false
        apply()
    }
    for (const link of chapterLinks) {
        link.addEventListener("click", () => {
            goTo(link.dataset.goChapter === "culling" ? "culling" : "surface")
        })
    }
    next.addEventListener("click", () => {
        goTo("culling")
        // 누른 버튼이 사라지므로 이 장면의 첫 버튼으로 초점을 옮긴다.
        lift.focus({ preventScroll: true })
    })

    for (const input of modes) {
        input.addEventListener("change", () => {
            mode = input.value === "all" ? "all" : "visible"
            apply()
        })
    }

    const point = (x: number, y: number) => {
        if (chapter === "surface") {
            splitter.classList.add("is-used")
            stage.splitAt(x, y)
        } else {
            aim.classList.add("is-used")
            stage.aimAt(x, y)
        }
    }

    const followPointer = (
        target: HTMLElement,
        start: PointerEvent,
        offsetX: number,
        offsetY: number,
    ) => {
        const box = host.getBoundingClientRect()
        const move = (event: PointerEvent) => {
            point(
                event.clientX - box.left - offsetX,
                event.clientY - box.top - offsetY,
            )
        }
        const end = () => {
            target.removeEventListener("pointermove", move)
            target.removeEventListener("pointerup", end)
            target.removeEventListener("pointercancel", end)
        }
        target.setPointerCapture(start.pointerId)
        target.addEventListener("pointermove", move)
        target.addEventListener("pointerup", end)
        target.addEventListener("pointercancel", end)
    }

    for (const handle of [aim, splitter]) {
        handle.addEventListener("pointerdown", (event) => {
            const box = handle.getBoundingClientRect()
            followPointer(
                handle,
                event,
                event.clientX - (box.left + box.width / 2),
                event.clientY - (box.top + box.height / 2),
            )
        })
    }
    splitter.addEventListener("keydown", (event) => {
        const step = SPLIT_KEYS[event.code]
        if (!step || event.metaKey || event.ctrlKey || event.altKey) return
        event.preventDefault()
        splitter.classList.add("is-used")
        stage.nudgeSplit(step)
    })
    aim.addEventListener("keydown", (event) => {
        const step = NUDGE_KEYS[event.code]
        if (!step || event.metaKey || event.ctrlKey || event.altKey) return
        event.preventDefault()
        aim.classList.add("is-used")
        stage.nudge(...step)
    })

    // 손가락으로 풀밭을 쓸면 페이지가 스크롤되어야 하므로 터치는 탭만 받는다.
    canvas.addEventListener("pointerdown", (event) => {
        if (!lifted || event.pointerType === "touch" || event.button !== 0) {
            return
        }
        followPointer(canvas, event, 0, 0)
    })
    canvas.addEventListener("click", (event) => {
        if (!lifted) return
        const box = host.getBoundingClientRect()
        point(event.clientX - box.left, event.clientY - box.top)
    })
}

async function open(): Promise<void> {
    renderMeasurements(find("chart"), find("chart-table"))
    render()

    const stage = new MeadowStage(host)
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    stage.reducedMotion = motion.matches
    motion.addEventListener("change", () => {
        stage.reducedMotion = motion.matches
    })
    connect(stage)

    try {
        await stage.load(canvas)
    } catch (error) {
        console.error("meadow: failed to open the scene", error)
        status.textContent =
            "이 브라우저에서 3D 장면을 열지 못했습니다. 아래 설명은 그대로 읽을 수 있습니다."
        return
    }

    status.hidden = true
    lift.disabled = false
    for (const link of chapterLinks) link.disabled = false
    new ResizeObserver(() => stage.resize()).observe(host)
    new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting) stage.start()
        else stage.stop()
    }).observe(host)
}

void open()
