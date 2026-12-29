// 경기장의 규칙. 화면이나 3D를 모르는 순수한 상태다.

export type Side = "a" | "b"

/** 이만큼 연결이 쌓이면 서버가 멈춘다. 체험을 위한 숫자이고, 실제로 잰 값이 아니다. */
export const LIMIT = 5

export interface Link {
    id: number
    /** 우주선이 지금 쓰는 연결인지. 아니면 떠난 자리에 남은 연결이다. */
    live: boolean
}

export class Match {
    readonly coins: Record<Side, number> = { a: 5, b: 4 }
    links: Link[] = []
    /** 서버가 멈췄는지 */
    down = false
    /** 떠날 때 연결을 끊는지. 이 프로젝트에서 고친 부분이다. */
    tidy = false
    /** 고치기 전과 뒤에 문을 지난 횟수 */
    before = 0
    after = 0
    private made = 0

    get stale(): number {
        return this.links.filter((link) => !link.live).length
    }

    /** 0(한가함) ~ 1(멈춤) */
    get load(): number {
        return this.down
            ? 1
            : Math.min(Math.max(this.links.length - 1, 0) / (LIMIT - 1), 1)
    }

    share(side: Side): number {
        return this.coins[side] / (this.coins.a + this.coins.b)
    }

    /** 이겼을 때 받는 배수. 실제 화면의 숫자와 같은 식이다: 전체 / 그쪽에 걸린 코인 */
    odds(side: Side): number {
        return 1 / this.share(side)
    }

    /**
     * 쓰던 연결을 놓는다. 고치기 전에는 끊기지 않고 그 자리에 남는다.
     * 문을 지나기 전에 드나든 것은 남기지 않는다. 쌓이는 까닭을 보기도 전에 서버가 멈춘다.
     */
    leave(): void {
        if (this.tidy || !this.before) {
            this.links = this.links.filter((link) => !link.live)
        }
        for (const link of this.links) link.live = false
    }

    /** 새 화면으로 옮겨 가며 새 연결을 만든다. */
    enter(): void {
        if (this.down) return
        this.leave()
        this.links = [...this.links, { id: this.made++, live: true }]
        if (this.links.length >= LIMIT) this.down = true
    }

    /** 문을 지나 코인을 건다. 서버가 멈춘 동안에는 아무 일도 없다. */
    bet(side: Side): boolean {
        if (this.down) return false
        this.coins[side]++
        if (this.tidy) this.after++
        else this.before++
        this.enter()
        return true
    }

    /** 쓰지 않는 연결을 끊고, 앞으로도 떠날 때 끊는다. */
    fix(): void {
        this.tidy = true
        this.down = false
        const last = this.links[this.links.length - 1]
        this.links = last ? [{ ...last, live: true }] : []
    }
}
