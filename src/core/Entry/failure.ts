const find = (id: string) => document.getElementById(id)

let failed = false

/** 3D를 그릴 수 있는 브라우저인지. WebGL2가 없어도 WebGPU로 그릴 수 있다. */
const canDraw = async (): Promise<boolean> => {
    if (document.createElement("canvas").getContext("webgl2")) return true
    const { gpu } = navigator as {
        gpu?: { requestAdapter(): Promise<unknown> }
    }
    return Boolean(await gpu?.requestAdapter())
}

/**
 * 시작한 뒤에 멈췄으면 열린 창을 닫고, 뒤에 남은 단추에 초점이 가지 않게 한다.
 * 시작하기 전에 열린 창은 주소로 바로 들어와 읽는 글이므로 그대로 둔다.
 */
const clearStage = (): void => {
    if (document.body.dataset.stage) {
        for (const dialog of document.querySelectorAll("dialog")) dialog.close()
    }
    for (const rest of document.querySelectorAll<HTMLElement>(
        ".root, .tools, .line, .audio-panel",
    )) {
        rest.inert = true
        rest.style.display = "none"
    }
}

/**
 * 시작하지 못했거나 도중에 멈췄을 때 까닭을 알리고, 작업물을 글로 볼 수 있게 한다.
 * 3D가 멈춘 뒤에 뜨므로 글은 모두 index.html에 두고, 다른 코드에 기대지 않는다.
 * 이 화면의 단추와, 이 코드조차 받지 못했을 때는 index.html의 짧은 코드가 맡는다.
 */
export async function showFailure(stopped = false): Promise<void> {
    const screen = find("failed")
    const reason = find("failed-reason")
    const advice = find("failed-advice")
    const retry = find("failed-retry")
    const close = find("record-close")
    if (!screen || !reason || !advice || !retry || !close || failed) return
    failed = true

    const drawable = stopped || (await canDraw().catch(() => false))
    document.querySelector(".entry-screen")?.remove()
    // index.html의 코드가 먼저 열었다면 읽던 창은 그대로 둔다.
    if (screen.hidden) clearStage()
    screen.hidden = false
    // 읽던 글을 닫아도 이제 3D가 없다.
    close.textContent = "돌아가기"
    // 화면 낭독기는 이미 보이는 자리의 글이 바뀔 때 알린다.
    const [what, how] = stopped
        ? ["3D 화면이 멈췄습니다", "다시 시도하면 처음부터 다시 엽니다."]
        : drawable
          ? ["화면을 다 불러오지 못했습니다", "잠시 뒤에 다시 시도해 주세요."]
          : [
                "이 브라우저에서는 3D 화면을 열 수 없습니다",
                "다른 브라우저에서 열어 보세요.",
            ]
    reason.textContent = what
    advice.textContent = `${how} 작업물은 아래에서 바로 볼 수 있습니다.`
    // 그릴 수 없는 브라우저에서는 다시 열어도 같으므로 단추를 두지 않는다.
    retry.hidden = !drawable
    screen.focus()
}
