import "reflect-metadata"
import { GAME_CONTEXT } from "./core/DI/DITypes"
import { DIContainer } from "./core/DI/inversify.config"
import { showFailure } from "./core/Entry/failure"
import type { GameBootstrapper } from "./core/GameBootstrapper"
import { addVoyage } from "./prototypes/arena/main"
import { PerformanceTracker } from "./utils/PerformanceTracker"

const isTruthy = (value: string | null | undefined): boolean | null => {
    if (value === null) return null
    if (value === undefined) return null
    const normalized = value.trim().toLowerCase()
    if (
        normalized === "1" ||
        normalized === "true" ||
        normalized === "on" ||
        normalized === "yes"
    )
        return true
    if (
        normalized === "0" ||
        normalized === "false" ||
        normalized === "off" ||
        normalized === "no"
    )
        return false
    return null
}

const isPerfTrackingFromEnv = (): boolean => {
    const raw = import.meta?.env?.VITE_PERF_TRACKING
    return isTruthy(raw) ?? false
}

const isPerfTrackingEnabled = (): boolean => {
    if (typeof window === "undefined") return isPerfTrackingFromEnv()

    const params = new URLSearchParams(window.location.search)
    const urlValue = isTruthy(params.get("perf"))
    if (urlValue !== null) return urlValue

    return isPerfTrackingFromEnv()
}

const enableOrDisablePerformanceTracker = () => {
    if (typeof window !== "undefined") {
        ;(window as any).PerformanceTracker = PerformanceTracker
    }
    return isPerfTrackingEnabled()
        ? PerformanceTracker.enable()
        : PerformanceTracker.disable()
}

const main = async () => {
    enableOrDisablePerformanceTracker()
    addVoyage()
    const gameBootstrapper = DIContainer.get<GameBootstrapper>(
        GAME_CONTEXT.CORE.GameBootstrapper,
    )
    await gameBootstrapper.run()
}

main().catch((error) => {
    console.error(error)
    return showFailure()
})
