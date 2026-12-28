/** 끊긴 연결은 대개 바로 돌아온다. 실패로 알리기 전에 한 번 더 받아 본다. */
export const twice = async <T>(load: () => Promise<T>): Promise<T> => {
    try {
        return await load()
    } catch {
        await new Promise((resolve) => setTimeout(resolve, 800))
        return load()
    }
}
