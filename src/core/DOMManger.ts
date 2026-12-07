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
            this.canvasElement.tabIndex = 0
            this.canvasElement.style.outline = "none"
            this.canvasElement.focus()
        }
    }

    get canvas() {
        return this.canvasElement
    }
}
