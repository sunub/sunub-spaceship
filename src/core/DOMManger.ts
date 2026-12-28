import { injectable } from "inversify"

export interface IDOMService {
    get canvas(): HTMLCanvasElement
}

@injectable()
export class DOMManager implements IDOMService {
    public domElement!: HTMLDivElement
    public canvasElement!: HTMLCanvasElement

    constructor() {
        this.domElement = document.querySelector(".root") as HTMLDivElement
        this.canvasElement = this.domElement.querySelector(
            ".canvas",
        ) as HTMLCanvasElement

        if (!this.canvasElement) {
            console.error("Canvas element not found!")
        } else {
            // 조종은 창 전체에서 받는다. Tab으로 멈출 자리는 아니다.
            this.canvasElement.tabIndex = -1
            this.canvasElement.style.outline = "none"
            this.canvasElement.focus()
        }
    }

    get canvas() {
        return this.canvasElement
    }
}
