import {
    atan,
    color,
    cos,
    cross,
    float,
    fract,
    max,
    mix,
    mod,
    normalize,
    positionLocal,
    type ShaderNodeObject,
    sin,
    smoothstep,
    step,
    uniform,
    uv,
    vec3,
    vertexColor,
} from "three/tsl"
import {
    AdditiveBlending,
    MeshBasicNodeMaterial,
    type Node,
    type UniformNode,
    Vector3,
} from "three/webgpu"
import { MeshDefaultMaterial } from "@/Materials/MeshDefaultMaterial"

type Value = ShaderNodeObject<Node>

/**
 * 길을 이루는 입자의 색: 심, 둘레, 흩날리는 먼지. 둘레와 먼지는 기존 사이트의 보라와
 * 남색 그대로다. 화면 보정이 밝은색을 누렇게 띄우므로 심은 흰색보다 푸르게 둔다.
 */
export const PATH = {
    core: "#c4b5fd",
    edge: "#a855f7",
    rim: "#6366f1",
} as const

/** 장소를 알리는 원과 서버의 빛. 흐르지 않아서 길의 입자와 헷갈리지 않는다. */
export const PALE = "#cfcbff"
/** 실제 서비스 화면에서 두 선택지를 나타내는 파랑과 분홍 */
export const BLUE = "#2f58ff"
export const PINK = "#ff3a9c"
const STALE = "#ff3d8b"

/** 초록이 붉은빛에서 푸른빛 쪽으로 이만큼까지만 오르게 한다. */
export const COOL = 0.25

/** 청록을 파랑으로 누른다. 흰빛과 보라는 그대로다. */
export const cooled = (tone: Value): Value =>
    vec3(tone.r, tone.g.min(mix(tone.r, tone.b, COOL)), tone.b)

/** 경기장 전체가 함께 쓰는 값 */
export const arena = {
    time: uniform(0),
    /** 전기가 들어온 정도. 서버가 멈추면 0이 된다. */
    power: uniform(1),
    /** 서버가 바쁜 정도 (0~1) */
    load: uniform(0),
    /** 왼쪽(파랑)에 걸린 비율 */
    share: uniform(0.5),
    /** 코인이 걸릴 때 번쩍이는 정도 */
    flash: uniform(0),
    /** 도착해서 밝아진 정도 */
    awake: uniform(0),
}

// 필드의 빛은 세기가 3.8이라, Blender에서 칠한 색을 그만큼 눌러야 같은 색이 나온다.
const painted = (): Value => vertexColor().rgb

/**
 * 돌. 필드의 다른 물건과 같은 빛과 그림자를 받는다.
 * 안개는 받지 않는다. 멀리서도 이 건물이 가장 또렷해야 목적지로 보인다.
 */
export function stoneLook(): MeshDefaultMaterial {
    const material = new MeshDefaultMaterial({
        colorNode: painted().mul(0.3),
        emissionNode: painted().mul(
            mix(float(0.04), float(0.3), arena.power).mul(
                mix(float(0.7), float(1), arena.awake),
            ),
        ),
        hasLightBounce: false,
        hasFog: false,
    })
    return material
}

/** 오리와 코인. 어두운 필드에서도 노란색으로 보이게 스스로 조금 빛난다. */
export function toyLook(): MeshDefaultMaterial {
    return new MeshDefaultMaterial({
        colorNode: painted().mul(0.3),
        emissionNode: painted().mul(mix(float(0.14), float(0.6), arena.power)),
        hasLightBounce: false,
        hasFog: false,
    })
}

function glowing(emission: Value): MeshDefaultMaterial {
    return new MeshDefaultMaterial({
        colorNode: vec3(0),
        emissionNode: emission,
        hasCoreShadows: false,
        hasDropShadows: false,
        hasLightBounce: false,
        hasFog: false,
    })
}

/** 관중석과 기둥을 두른 빛줄 */
export const stripLook = () =>
    glowing(
        color("#b9b2ff")
            .mul(arena.power.mul(1.1).add(0.05))
            .mul(arena.flash.mul(1.4).add(1)),
    )

export const crystalLook = () =>
    glowing(cooled(painted()).mul(arena.power.mul(1).add(0.25)))

export function gateLook(code: string) {
    const flash = uniform(0)
    const material = glowing(
        color(code)
            .mul(arena.power.mul(2.2).add(0.08))
            .mul(flash.mul(2.5).add(1)),
    )
    return { material, flash }
}

/** 서버의 불빛. 바쁠수록 흰빛에서 붉은색으로 바뀌고 떨린다. */
const strained = (): Value =>
    mix(color("#dcd8ff"), color("#ff2f6d"), smoothstep(0.35, 1, arena.load))

export const slitLook = () => {
    const shake = sin(arena.time.mul(37))
        .mul(sin(arena.time.mul(23)))
        .mul(0.5)
        .mul(smoothstep(0.55, 1, arena.load))
        .add(1)
    return glowing(strained().mul(arena.power.mul(2.4).add(0.04)).mul(shake))
}

export const coreLook = () =>
    glowing(
        cooled(painted())
            .mul(0.5)
            .add(strained().mul(0.55))
            .mul(arena.power.mul(1.5).add(0.12)),
    )

/** 바닥에 박힌 고리. 두 선택지에 걸린 비율만큼 파랑과 분홍으로 나뉜다. */
export function shareLook(): MeshDefaultMaterial {
    const turn = Math.PI * 2
    // 뒤쪽(서버)에서 0, 왼쪽을 지나 앞쪽에서 절반이 된다.
    const at = mod(
        atan(positionLocal.x.negate(), positionLocal.z.negate()).add(turn),
        turn,
    ).div(turn)
    const cells = 96
    const cell = fract(at.mul(cells))
    const lamp = smoothstep(0.06, 0.16, cell).mul(smoothstep(0.94, 0.84, cell))
    const blue = step(at, arena.share)
    const near = smoothstep(0.03, 0, at.sub(arena.share).abs())
    const wave = sin(at.mul(turn * 4).sub(arena.time.mul(1.6)))
        .mul(0.5)
        .add(0.5)
    return glowing(
        mix(color(PINK), color(BLUE), blue)
            .mul(wave.mul(0.35).add(0.75))
            .add(vec3(0.9).mul(near).mul(arena.flash.add(0.35)))
            .mul(lamp)
            .mul(arena.power.mul(1.35).add(0.04))
            .mul(arena.awake.mul(0.6).add(0.4)),
    )
}

/** 도착할 곳을 알리는 바닥의 원. 필드의 다른 원과 같은 색이다. */
export function ringLook() {
    const strength = uniform(2)
    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.colorNode = color(PALE).mul(strength)
    return { material, strength }
}

/** 서버가 멈췄을 때 가운데에서 켜지는 원 */
export function padLook() {
    const strength = uniform(0)
    const from = uv().sub(0.5).length().mul(2)
    const wave = fract(from.sub(arena.time.mul(0.7)))
    const rim = smoothstep(0.86, 0.92, from).mul(smoothstep(1, 0.96, from))
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
    })
    material.colorNode = color(PALE)
        .mul(rim.mul(3).add(wave.pow(4).mul(1.1)).add(0.14).mul(step(from, 1)))
        .mul(strength)
    return { material, strength }
}

export interface LinkLook {
    material: MeshBasicNodeMaterial
    from: UniformNode<Vector3>
    to: UniformNode<Vector3>
    /** 서버에서 뻗어 나온 정도 (0~1) */
    grown: UniformNode<number>
    /** 떠난 자리에 남은 연결이면 1 */
    stale: UniformNode<number>
}

/** 서버와 우주선을 잇는 빛줄. 떠난 자리에 남으면 붉어진다. */
export function linkLook(): LinkLook {
    const from = uniform(new Vector3())
    const to = uniform(new Vector3())
    const grown = uniform(0)
    const stale = uniform(0)

    // 원통의 높이(0~1)를 곡선 위의 자리로 바꾼다.
    const t = positionLocal.y.mul(grown)
    const reach = to.sub(from).length()
    const middle = mix(from, to, 0.45).add(vec3(0, reach.mul(0.32).add(0.5), 0))
    const spot = mix(mix(from, middle, t), mix(middle, to, t), t)
    const ahead = normalize(
        mix(middle.sub(from), to.sub(middle), t).add(vec3(0.001, 0, 0.002)),
    )
    const right = normalize(cross(ahead, vec3(0.02, 1, 0.01)))
    const up = cross(right, ahead)
    const angle = uv().x.mul(Math.PI * 2)
    const thick = mix(float(0.05), float(0.038), stale)

    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
    })
    material.positionNode = spot
        .add(right.mul(cos(angle)).mul(thick))
        .add(up.mul(sin(angle)).mul(thick))
    const run = fract(uv().y.mul(3).sub(arena.time.mul(1.5)))
    const pulse = smoothstep(0.7, 1, run)
    material.colorNode = mix(color("#e9e6ff"), color(STALE), stale)
        .mul(pulse.mul(2.4).add(1.5))
        .mul(max(arena.power, 0.22))
        .mul(step(0.004, grown))
    return { material, from, to, grown, stale }
}
