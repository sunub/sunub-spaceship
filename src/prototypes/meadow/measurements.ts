/** docs/evidence/culling-bench.json의 experimentB.rows에서 옮긴 값(ms) */
const FRAME_TIMES = [
    { blades: 45000, visibleOnly: 8.34, all: 8.34 },
    { blades: 90000, visibleOnly: 8.33, all: 8.34 },
    { blades: 180000, visibleOnly: 8.33, all: 8.34 },
    { blades: 360000, visibleOnly: 8.34, all: 11.01 },
    { blades: 720000, visibleOnly: 11.79, all: 19.24 },
]

const LONGEST = Math.max(...FRAME_TIMES.map((row) => row.all))

export function renderMeasurements(
    chart: HTMLElement,
    table: HTMLElement,
): void {
    for (const row of FRAME_TIMES) {
        const label = row.blades.toLocaleString("ko-KR")

        const group = element("div", "chart-row")
        const bars = element("div", "chart-bars")
        bars.append(bar("on", row.visibleOnly), bar("off", row.all))
        group.append(element("span", "chart-label", label), bars)
        chart.append(group)

        const line = document.createElement("tr")
        const head = document.createElement("th")
        head.scope = "row"
        head.textContent = label
        line.append(
            head,
            element("td", "", row.visibleOnly.toFixed(1)),
            element("td", "", row.all.toFixed(1)),
        )
        table.append(line)
    }
}

function bar(series: "on" | "off", value: number): HTMLElement {
    const wrap = element("div", "chart-bar")
    const fill = element("span", "chart-fill")
    fill.dataset.series = series
    fill.style.setProperty("--share", String(value / LONGEST))
    wrap.append(fill, element("span", "chart-value", value.toFixed(1)))
    return wrap
}

function element(tag: string, className: string, text = ""): HTMLElement {
    const node = document.createElement(tag)
    if (className) node.className = className
    node.textContent = text
    return node
}
