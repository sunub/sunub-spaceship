import type { ProjectData } from "@/core/ProjectRegistry"
import { PLACES, type PlaceId, placeOf } from "./places"

const need = <T extends HTMLElement>(id: string): T => {
    const element = document.getElementById(id)
    if (!element) throw new Error(`#${id}가 없습니다.`)
    return element as T
}

export interface HudEvents {
    /** 빛나는 길을 켜거나 끈다. */
    onPath(): void
    /** 목적지까지 길을 켠다. */
    onLead(id: PlaceId): void
    /** 목적지로 바로 간다. */
    onJump(id: PlaceId): void
    /** 바다를 건너는 차례를 넘긴다. */
    onSkip(): void
    /** 안내 문구 아래의 단추 */
    onAct(): void
    /** Betting duck의 기록을 연다. */
    onRecord(): void
    /** 이미 다녀온 곳인지 */
    seen(id: PlaceId): boolean
}

export interface Line {
    text: string
    /** 작은 글씨로 덧붙이는 말 */
    note?: string
    /** 할 수 있는 일이 있을 때만 보이는 단추 */
    action?: string
    /** 땅이 나타날 때처럼 제목으로 크게 보인다. */
    title?: boolean
    /** 장소의 이름일 때. 시작 화면의 로고처럼 이름, 짧은 선, 소개의 순서로 보인다. */
    name?: boolean
}

export interface Link {
    text: string
    url: string
}

/** 이름을 적는다. 로마자 이름은 시작 화면의 로고와 같은 글꼴로 보이게 언어를 함께 적는다. */
const write = (element: HTMLElement, name: string): void => {
    element.textContent = name
    element.lang = /[가-힣]/.test(name) ? "ko" : "en"
}

/** 3D 위에 뜨는 글자와 단추 */
export class Hud {
    private readonly line = need("line")
    private readonly text = need("line-text")
    private readonly note = need("line-note")
    private readonly act = need<HTMLButtonElement>("line-act")
    private readonly actText = need("line-act-text")
    private readonly path = need<HTMLButtonElement>("path")
    private readonly goalLine = need("goal")
    private readonly goalName = need("goal-name")
    private readonly open = need<HTMLButtonElement>("open-places")
    private readonly skip = need<HTMLButtonElement>("skip")
    private readonly early = need<HTMLButtonElement>("open-record")
    private readonly places = need<HTMLDialogElement>("places")
    private readonly record = need<HTMLDialogElement>("record")
    private readonly recordClose = need("record-close")
    private readonly visit = need<HTMLDialogElement>("visit")
    private readonly veil = need("veil")
    private readonly lines = new Map<PlaceId, HTMLElement>()
    private current = ""
    private spoken = ""
    private timer = 0

    constructor(private readonly events: HudEvents) {
        for (const [button, run] of [
            [this.act, () => events.onAct()],
            [this.path, () => events.onPath()],
            [this.skip, () => events.onSkip()],
            [this.early, () => events.onRecord()],
        ] as const) {
            button.addEventListener("click", (event) => {
                // 마우스로 누른 뒤 초점이 남으면, 다음에 누른 Enter가 이 단추를 다시 누른다.
                // 키보드로 누른 때에는 창을 닫고 돌아올 자리이므로 남긴다.
                if (event.detail) button.blur()
                run()
            })
        }
        this.open.addEventListener("click", () => {
            for (const [id, line] of this.lines) {
                const { line: about } = placeOf(id)
                line.textContent = events.seen(id) ? `${about} (다녀옴)` : about
            }
            this.places.showModal()
        })
        for (const dialog of [this.places, this.record, this.visit]) {
            // 창을 읽는 동안 누른 키가 우주선을 움직이지 않게 한다.
            dialog.addEventListener("keydown", (event) =>
                event.stopPropagation(),
            )
            dialog.addEventListener("click", (event) => {
                const pressed = event.target as HTMLElement
                if (pressed === dialog || pressed.closest("[data-close]")) {
                    dialog.close()
                }
            })
        }
        this.listPlaces()
    }

    get busy(): boolean {
        return this.places.open || this.record.open || this.visit.open
    }

    /** 오른쪽에서 창이 열려 있는지 */
    get reading(): boolean {
        return this.record.open || this.visit.open
    }

    start(): void {
        document.body.dataset.stage = "ready"
    }

    /** 바다를 건너는 동안에는 장소 대신 건너뛰는 단추를 둔다. */
    set crossing(on: boolean) {
        this.skip.hidden = !on
        this.open.hidden = on
    }

    /** 경기장을 다 마치기 전에도 기록을 열 수 있게 한다. 마친 뒤에는 가운데 단추가 연다. */
    set recordable(on: boolean) {
        this.early.hidden = !on
    }

    /** 땅을 멀리서 내다보는 동안에는 장소의 이름표를 감춘다. */
    set distant(on: boolean) {
        document.body.classList.toggle("distant", on)
    }

    /** 안내 문구를 바꾼다. 같은 말이면 그대로 둔다. */
    say(line: Line | null): void {
        const key = line ? `${line.text}|${line.note}|${line.action}` : ""
        if (key === this.current) return
        this.current = key
        this.spoken = line?.text ?? ""
        window.clearTimeout(this.timer)
        this.line.dataset.shown = "false"
        if (!line) return
        this.timer = window.setTimeout(() => {
            if (line.name) write(this.text, line.text)
            else {
                this.text.textContent = line.text
                this.text.removeAttribute("lang")
            }
            this.note.textContent = line.note ?? ""
            this.note.hidden = !line.note
            this.actText.textContent = line.action ?? ""
            this.act.hidden = !line.action
            this.line.classList.toggle("title", line.title ?? false)
            this.line.classList.toggle("name", line.name ?? false)
            this.line.dataset.shown = "true"
        }, 180)
    }

    showPath(on: boolean): void {
        const label = this.path.querySelector("span")
        if (label) label.textContent = on ? "길 끄기" : "길 보기"
        this.path.classList.toggle("lit", on)
    }

    /**
     * 길이 이어진 곳. 길이 켜져 있는 동안 늘 보인다.
     * 안내 문구가 같은 이름을 말하는 동안에는 되풀이하지 않고, 끝나면 이어받는다.
     */
    set goal(name: string | null) {
        this.goalLine.hidden = !name || name === this.spoken
        if (name) write(this.goalName, name)
    }

    /** 경기장 밖에서도 열 수 있으므로, 닫으면 어디로 돌아가는지 맞춰 적는다. */
    openRecord(inArena: boolean): void {
        this.recordClose.textContent = inArena
            ? "경기장으로 돌아가기"
            : "돌아가기"
        if (!this.record.open) this.record.showModal()
    }

    /** 기존 구역의 설명을 기록과 같은 모양으로 보여 준다. */
    openVisit({ title, description, tags }: ProjectData, links: Link[]): void {
        if (this.busy) return
        write(need("visit-title"), title)
        need("visit-about").textContent = description
        need("visit-tools").replaceChildren(
            ...tags.map((tag) => {
                const item = document.createElement("li")
                item.textContent = tag
                return item
            }),
        )
        need("visit-made").hidden = tags.length === 0
        const doors = links.map(({ text, url }, i) => {
            const door = document.createElement("a")
            // 한 화면에 채운 단추는 하나만 둔다.
            door.className = i === 0 ? "button" : "quiet"
            door.href = url
            door.target = "_blank"
            door.rel = "noopener"
            door.textContent = text
            return door
        })
        need("visit-links").replaceChildren(...doors)
        this.visit.showModal()
    }

    /** 화면을 어둡게 덮고, 그동안 할 일을 한 뒤 다시 연다. */
    async cover(work: () => void): Promise<void> {
        const wait = (time: number) =>
            new Promise((resolve) => window.setTimeout(resolve, time))
        this.veil.dataset.shown = "true"
        await wait(320)
        work()
        await wait(620)
        this.veil.dataset.shown = "false"
    }

    private listPlaces(): void {
        const list = need("place-list")
        for (const place of PLACES) {
            const row = document.createElement("li")
            const name = document.createElement("h3")
            write(name, place.name)
            const line = document.createElement("p")
            this.lines.set(place.id, line)
            const doors = document.createElement("div")
            const ways: [string, () => void][] = [
                ["길 보기", () => this.events.onLead(place.id)],
                ["바로 가기", () => this.events.onJump(place.id)],
            ]
            // 가지 않고도 작업물과 맡은 일을 바로 읽을 수 있게 한다.
            if (place.id === "arena") {
                ways.unshift(["기록 보기", () => this.events.onRecord()])
            }
            for (const [label, run] of ways) {
                const button = document.createElement("button")
                button.type = "button"
                button.className = "quiet"
                button.textContent = label
                button.setAttribute("aria-label", `${place.name} ${label}`)
                button.addEventListener("click", () => {
                    this.places.close()
                    run()
                })
                doors.append(button)
            }
            row.append(name, line, doors)
            list.append(row)
        }
    }
}
