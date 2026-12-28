const find = (id: string) => document.getElementById(id)

/** 3D를 그릴 수 있는 브라우저인지. WebGL2가 없어도 WebGPU로 그릴 수 있다. */
const canDraw = async (): Promise<boolean> => {
    if (document.createElement("canvas").getContext("webgl2")) return true
    const { gpu } = navigator as {
        gpu?: { requestAdapter(): Promise<unknown> }
    }
    return Boolean(await gpu?.requestAdapter())
}

/** 기록 창은 경기장과 함께 쓴다. 경기장이 준비되지 못했어도 열고 닫을 수 있게 한다. */
const openRecord = (record: HTMLDialogElement): void => {
    const close = record.querySelector("[data-close]")
    if (close) close.textContent = "돌아가기"
    close?.addEventListener("click", () => record.close(), { once: true })
    record.showModal()
}

/**
 * 시작하지 못했을 때 까닭을 알리고, 작업물을 글로 볼 수 있게 한다.
 * 3D가 멈춘 뒤에 뜨므로 글은 모두 index.html에 두고, 다른 코드에 기대지 않는다.
 */
export async function showFailure(): Promise<void> {
    const screen = find("failed")
    const reason = find("failed-reason")
    const advice = find("failed-advice")
    const retry = find("failed-retry")
    if (!screen || !reason || !advice || !retry) return

    const drawable = await canDraw().catch(() => false)
    document.querySelector(".entry-screen")?.remove()
    screen.hidden = false
    // 화면 낭독기는 이미 보이는 자리의 글이 바뀔 때 알린다.
    reason.textContent = drawable
        ? "화면을 다 불러오지 못했습니다"
        : "이 브라우저에서는 3D 화면을 열 수 없습니다"
    advice.textContent = drawable
        ? "잠시 뒤에 다시 시도해 주세요. 작업물은 아래에서 바로 볼 수 있습니다."
        : "다른 브라우저에서 열어 보세요. 작업물은 아래에서 바로 볼 수 있습니다."
    // 그릴 수 없는 브라우저에서는 다시 열어도 같으므로 단추를 두지 않는다.
    retry.hidden = !drawable
    retry.addEventListener("click", () => window.location.reload())
    const record = find("record")
    if (record instanceof HTMLDialogElement) {
        find("failed-record")?.addEventListener("click", () =>
            openRecord(record),
        )
    }
    screen.focus()
}
