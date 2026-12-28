import { Howl, Howler } from "howler"
import { inject, injectable } from "inversify"
import { GAME_CONTEXT } from "@/core/DI/DITypes"
import type { EventBus } from "@/core/EventBus/EventBus"
import { GameEvents } from "@/core/EventBus/EventBusType"

const PLAYLIST_CONFIG = [
    {
        path: "sounds/background_nebula-the-grey-room.ogg",
        name: "background",
        volume: 0.15,
        loop: true,
        html5: true,
        critical: false,
        preload: false,
    },
    {
        path: "sounds/button-sound_glass.ogg",
        name: "button",
        volume: 0.3,
        loop: false,
        html5: false,
        critical: true,
        preload: true,
    },
    {
        path: "sounds/engine_thrusterFire.aac",
        name: "engine",
        volume: 0.1,
        loop: true,
        html5: false,
        critical: false,
        preload: false,
    },
    {
        path: "sounds/portal-sound_forceField.aac",
        name: "portal",
        volume: 0.15,
        loop: false,
        html5: false,
        critical: false,
        preload: false,
    },
] as const

/** 저장을 막아 둔 브라우저에서는 저장소를 만지기만 해도 오류가 난다. */
const kept = {
    get(key: string): string | null {
        try {
            return localStorage.getItem(key)
        } catch {
            return null
        }
    },
    set(key: string, value: string): void {
        try {
            localStorage.setItem(key, value)
        } catch {
            // 저장하지 못해도 이번에 듣는 데에는 문제가 없다.
        }
    },
}

export type SoundName = (typeof PLAYLIST_CONFIG)[number]["name"]

export interface SoundItem {
    config: (typeof PLAYLIST_CONFIG)[number]
    sound: Howl
}

export type Songs = Record<SoundName, SoundItem>

@injectable()
export class Audio {
    public songs: Partial<Songs> = {}
    public mute: { active: boolean } = { active: false }
    public volume: number = 0.5

    public initialized: boolean = false
    private criticalInitialized = false
    private nonCriticalInitialized = false
    private disposables: Array<() => void> = []

    constructor(
        @inject(GAME_CONTEXT.CORE.EventBus) private eventBus: EventBus,
    ) {
        this.loadSettings()
        this.setupVisibilityEvents()
    }

    private setupVisibilityEvents() {
        const unscribeHidden = this.eventBus.on(
            GameEvents.GAME_VISIBILITY_HIDDEN,
            () => {
                this.systemMute(true)
            },
        )
        const unscribeVisible = this.eventBus.on(
            GameEvents.GAME_VISIBILITY_VISIBLE,
            () => {
                this.systemMute(false)
            },
        )

        this.disposables.push(unscribeHidden, unscribeVisible)
    }

    loadSettings() {
        const volume = Number.parseFloat(kept.get("volumeLevel") ?? "")
        this.volume = volume >= 0 && volume <= 1 ? volume : 0.5
        this.mute.active = kept.get("soundToggle") === "1"
    }

    public initCriticalAudio() {
        if (this.criticalInitialized) return
        this.configureHowler()
        this.setPlaylist(PLAYLIST_CONFIG.filter((config) => config.critical))
        this.criticalInitialized = true
        this.initialized =
            this.criticalInitialized && this.nonCriticalInitialized
    }

    public initNonCriticalAudio() {
        if (this.nonCriticalInitialized) return
        this.configureHowler()
        this.setPlaylist(PLAYLIST_CONFIG.filter((config) => !config.critical))
        this.nonCriticalInitialized = true
        this.initialized =
            this.criticalInitialized && this.nonCriticalInitialized
    }

    public initAudio() {
        if (this.initialized) return
        this.initCriticalAudio()
        this.initNonCriticalAudio()
        this.initialized = true
    }

    private configureHowler() {
        Howler.volume(this.volume)
        Howler.mute(this.mute.active)
    }

    private setPlaylist(
        configs: ReadonlyArray<(typeof PLAYLIST_CONFIG)[number]>,
    ) {
        for (const config of configs) {
            if (this.songs[config.name]) continue
            this.songs[config.name] = {
                config,
                sound: new Howl({
                    src: [config.path],
                    volume: config.volume,
                    loop: config.loop,
                    html5: config.html5,
                    preload: config.preload ?? true,
                }),
            }
        }
    }

    public play(name: SoundName) {
        this.ensureSound(name)
        this.songs[name]?.sound.play()
    }

    private ensureSound(name: SoundName) {
        if (this.songs[name]) return

        const config = PLAYLIST_CONFIG.find((item) => item.name === name)
        if (!config) return

        this.configureHowler()
        this.setPlaylist([config])

        if (config.critical) {
            this.criticalInitialized = true
        } else {
            this.nonCriticalInitialized = true
        }

        this.initialized =
            this.criticalInitialized && this.nonCriticalInitialized
    }

    public isPlaying(name: SoundName) {
        return this.songs[name]?.sound.playing() ?? false
    }

    public stop(name: SoundName) {
        this.songs[name]?.sound.stop()
    }

    public showDisplay() {
        const audioStatusDisplay = document.querySelector(
            ".audio-status-display",
        )
        audioStatusDisplay?.classList.add("visible")
    }

    public showPanel() {
        const audioPanel = document.querySelector(".audio-panel")
        audioPanel?.classList.add("visible")
    }

    public handleSoundControl() {
        const panel = document.querySelector<HTMLElement>(".audio-panel")
        const toggle =
            document.querySelector<HTMLButtonElement>(".panel-toggle-btn")
        const mute = document.querySelector<HTMLButtonElement>(".mute-btn")
        const input = document.querySelector<HTMLInputElement>(".volume-input")
        if (!panel || !toggle || !mute || !input) return

        const show = () => {
            const percent = Math.round(this.volume * 100)
            const silent = this.mute.active || percent === 0
            input.value = String(percent)
            input.style.setProperty("--fill", `${percent}%`)
            mute.setAttribute("aria-pressed", String(silent))
            panel.classList.toggle("silent", silent)
            this.updateDisplay()
        }
        const setVolume = (volume: number) => {
            this.volume = volume
            Howler.volume(volume)
            kept.set("volumeLevel", String(volume))
            if (volume > 0) this.muteDeactivate()
            show()
        }
        const expand = (on: boolean) => {
            panel.classList.toggle("expanded", on)
            toggle.setAttribute("aria-expanded", String(on))
        }
        show()

        toggle.addEventListener("click", (event) => {
            // 마우스로 누른 뒤 초점이 남으면, 다음에 누른 Enter가 이 단추를 다시 누른다.
            if (event.detail) toggle.blur()
            expand(!panel.classList.contains("expanded"))
        })
        mute.addEventListener("click", (event) => {
            if (event.detail) mute.blur()
            // 막대를 끝까지 내려 끈 소리도 이 단추로 다시 켤 수 있어야 한다.
            if (this.volume === 0) return setVolume(0.5)
            if (this.mute.active) this.muteDeactivate()
            else this.muteActivate()
            show()
        })
        input.addEventListener("input", () => {
            this.initCriticalAudio()
            setVolume(Number(input.value) / 100)
        })
        panel.addEventListener("keydown", (event) => {
            // 막대를 움직이는 화살표가 우주선까지 움직이지 않게 한다.
            if (event.target === input && event.code.startsWith("Arrow")) {
                event.stopPropagation()
            }
            if (event.code !== "Escape") return
            expand(false)
            toggle.focus()
        })
        document.addEventListener("click", (event) => {
            if (!panel.contains(event.target as Node)) expand(false)
        })
    }

    private updateDisplay() {
        const volText = document.querySelector(
            ".audio-status-display .status-vol-text",
        ) as HTMLElement
        const volBarFill = document.querySelector(
            ".audio-status-display .status-bar-fill",
        ) as HTMLElement

        const volPercent = Math.round(this.volume * 100)

        if (volText) {
            if (this.mute.active) {
                volText.innerText = "MUTE"
            } else {
                volText.innerText = `${volPercent}%`
            }
        }

        if (volBarFill) {
            if (this.mute.active) {
                volBarFill.style.width = "0%"
                volBarFill.style.opacity = "0.5"
            } else {
                volBarFill.style.width = `${volPercent}%`
                volBarFill.style.opacity = "1"
            }
        }
    }

    /** 이번에만 소리 없이 시작한다. 다음에 올 때까지 저장하지는 않는다. */
    public startSilent() {
        Howler.mute(true)
        this.mute.active = true
    }

    public muteActivate() {
        if (this.mute.active) return

        Howler.mute(true)
        this.mute.active = true
        kept.set("soundToggle", "1")
    }

    public muteDeactivate() {
        if (!this.mute.active) return

        Howler.mute(false)
        this.mute.active = false
        kept.set("soundToggle", "0")
    }

    public systemMute(mute: boolean) {
        if (mute) {
            Howler.mute(true)
        } else {
            if (!this.mute.active) {
                Howler.mute(false)
            }
        }
    }

    public dispose() {
        this.disposables.forEach((dispose) => {
            dispose()
        })
        this.disposables = []
    }

    public update(_: number) {}
}
