import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js"

/** 구역 위에 항상 떠 있는 이름표. 구역에 들어가면 여는 방법을 함께 보여 준다. */
export class ProjectHUD {
    public readonly container: CSS2DObject
    private readonly element: HTMLButtonElement

    constructor(title: string) {
        this.element = document.createElement("button")
        this.element.type = "button"
        this.element.className = "zone-label"
        // 화면 밖에 있을 때에도 초점을 받으므로 뺀다. 키보드로는 "장소"와 E 키로 연다.
        this.element.tabIndex = -1
        this.element.innerHTML = `
            <span class="zone-label__title"></span>
            <span class="zone-label__hint">
                <span class="zone-label__hint-key"><kbd>E</kbd> 키로 열기</span>
                <span class="zone-label__hint-touch">눌러서 열기</span>
            </span>
        `
        const titleElement = this.element.querySelector(".zone-label__title")
        if (titleElement) titleElement.textContent = title

        this.container = new CSS2DObject(this.element)
    }

    public setActive(active: boolean) {
        this.element.classList.toggle("is-active", active)
    }

    public onInteract(callback: () => void) {
        this.element.addEventListener("click", () => {
            // 포커스가 남으면 다른 구역에서 누른 Enter가 이 이름표를 다시 연다.
            this.element.blur()
            callback()
        })
    }
}
