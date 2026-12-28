import type { FlightController } from "@/Controllers/FlightController"
import { SpaceShip } from "@/Models/SpaceShip"
import type { IWorldManager } from "@/Services/IWorldManager"

/** 좌우로 움직이는 정도 */
export interface Turning {
    /** 도는 세기(도/초). 꺾이는 폭과 손을 뗀 뒤 더 도는 정도가 함께 바뀐다. */
    speed: number
    /** 키를 따라가는 정도(0~1). 크면 바로 돌고 바로 멈춘다. 앞뒤로 갈 때도 쓰인다. */
    response: number
    /** 돌 때 기우는 각도(도) */
    lean: number
    /** 기우는 빠르기(1/초) */
    leanPace: number
}

/** 원래 사이트의 값 */
export const ORIGINAL_TURNING: Turning = {
    speed: 160,
    response: 0.1,
    lean: 40,
    leanPace: 6,
}
/** 이 화면에서 쓰는 값. 2026-12-28에 직접 날아 보며 맞췄다. */
export const TURNING: Turning = {
    speed: 70,
    response: 0.17,
    lean: 11,
    leanPace: 11.5,
}

/** 원래 조종은 그대로 쓰고, 좌우로 움직이는 정도만 바꾼다. */
export function setTurning(world: IWorldManager, turning: Turning): void {
    const ship = world.gameObjects.find((item) => item instanceof SpaceShip)
    if (!ship) {
        console.warn("우주선을 찾지 못해 좌우 움직임을 바꾸지 않습니다.")
        return
    }
    // 원래 사이트도 쓰는 코드라 그 파일은 고치지 않고, 만들어진 우주선의 값만 바꾼다.
    const { flightController } = ship as unknown as {
        flightController: FlightController
    }
    flightController.setTurnSpeed(turning.speed)
    flightController.setInputSmoothness(turning.response)
    ship.setMaxBankingAngle(turning.lean)
    ship.setBankingSpeed(turning.leanPace)
}
