import { isWaiting, isWorking, Kit, TileData } from "./kit";
import { Theme } from "./theme";

const COLUMNS = 9;
const LED_RED = "#FF4A3A";
/** Lit segments per digit: a top, b top-right, c bottom-right, d bottom, e bottom-left, f top-left, g middle. */
const SEGMENTS: Record<string, string> = {
    "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc",
    "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg",
};

interface Bank {
    x: number;
    y: number;
    w: number;
    h: number;
    segments: number;
}

interface Drive {
    /** Average bar height, 0–1. */
    base: number;
    /** How far bars bounce around the base. */
    amp: number;
    /** Bounce rate multiplier. */
    tempo: number;
    /** Overall brightness, 0–1. */
    power: number;
    /** Single-colour override (waiting); null = green → yellow → red. */
    tint: string | null;
}

/**
 * The DeLorean's SID: banks of LED bar graphs bouncing like a spectrum analyser.
 * More working agents drive the bars higher — five or more pins them near the top,
 * the 88 mph moment. The count reads out above in red time-circuit digits.
 */
export class SidTheme implements Theme {
    private readonly k = new Kit();

    frameEvery(data: TileData): number | null {
        if (data.level === "offline") return null;
        return data.level === "quiet" && data.working === 0 ? 3 : 1;
    }

    render(data: TileData, size: number): string {
        const k = this.k;
        if (data.level === "offline") return k.offline(data, size);
        const t = data.time ?? 0;
        let body = k.background(size, "#0B0C0E");

        if (isWorking(data)) {
            const n = Math.min(data.working, 5);
            body += this.readout(String(Math.min(data.working, 99)).padStart(2, "0"), 72, 6, LED_RED, 1);
            body += this.bars({ x: 10, y: 40, w: 124, h: 96, segments: 14 }, t, {
                base: 0.22 + 0.14 * n,
                amp: 0.2,
                tempo: 0.8 + 0.12 * n,
                power: 1,
                tint: null,
            });
            return body;
        }

        if (isWaiting(data)) {
            const { accent } = k.accentFor(data);
            body += this.bars({ x: 14, y: 34, w: 116, h: 64, segments: 10 }, t, {
                base: data.flashOn ? 0.92 : 0.25,
                amp: data.flashOn ? 0.06 : 0.12,
                tempo: 1.4,
                power: data.flashOn ? 1 : 0.6,
                tint: accent,
            });
            body += this.readout(String(Math.min(data.waiting, 99)).padStart(2, "0"), 72, 51, accent, data.flashOn ? 1 : 0.6);
            return body + k.waitingText(data, accent, data.flashOn);
        }

        body += this.bars({ x: 14, y: 38, w: 116, h: 64, segments: 10 }, t, { base: 0.06, amp: 0.06, tempo: 0.4, power: 0.45, tint: null });
        return body + k.quietText(data);
    }

    /** Time-circuit readout: seven-segment digits over faint "8" ghosts in a dark bezel. */
    private readout(value: string, cx: number, top: number, color: string, power: number): string {
        const k = this.k;
        const W = 15;
        const H = 24;
        const gap = 5;
        const width = value.length * W + (value.length - 1) * gap;
        const boxW = width + 22;
        let out = `<rect x="${k.r(cx - boxW / 2)}" y="${top}" width="${k.r(boxW)}" height="30" rx="3" fill="#120706" stroke="#2A2D33" stroke-width="1.5" />`;
        const lit = k.mix(color, "#FFFFFF", 0.25);
        out += `<defs>${k.radialGradient(`ro-glow-${top}`, [[0, color, 0.5], [0.6, color, 0.15], [1, color, 0]])}</defs>`;
        out += `<ellipse cx="${cx}" cy="${top + 15}" rx="${k.r(width * 0.75)}" ry="14" fill="url(#ro-glow-${top})" opacity="${k.r(0.8 * power)}" />`;
        [...value].forEach((ch, i) => {
            const x = cx - width / 2 + i * (W + gap);
            out += this.digit(x, top + 3, W, H, ch, lit, color, power);
        });
        return out;
    }

    /** One seven-segment digit; a slight forward slant like real LED displays. */
    private digit(x: number, y: number, W: number, H: number, ch: string, lit: string, glow: string, power: number): string {
        const k = this.k;
        const T = 3.8;
        const g = 0.7;
        const h = H / 2;
        const on = new Set(SEGMENTS[ch] ?? "");
        // Hexagonal segments with pointed tips, separated by a hairline gap `g`.
        const horiz = (y: number) => {
            const [x0, x1] = [T / 2 + g, W - T / 2 - g];
            return `M${x0} ${y}L${x0 + T / 2} ${y - T / 2}L${x1 - T / 2} ${y - T / 2}L${x1} ${y}L${x1 - T / 2} ${y + T / 2}L${x0 + T / 2} ${y + T / 2}Z`;
        };
        const vert = (x: number, y0: number, y1: number) =>
            `M${x} ${y0}L${x + T / 2} ${y0 + T / 2}L${x + T / 2} ${y1 - T / 2}L${x} ${y1}L${x - T / 2} ${y1 - T / 2}L${x - T / 2} ${y0 + T / 2}Z`;
        const paths: Record<string, string> = {
            a: horiz(T / 2),
            g: horiz(h),
            d: horiz(H - T / 2),
            f: vert(T / 2, T / 2 + g, h - g),
            b: vert(W - T / 2, T / 2 + g, h - g),
            e: vert(T / 2, h + g, H - T / 2 - g),
            c: vert(W - T / 2, h + g, H - T / 2 - g),
        };
        let ghost = "";
        let litD = "";
        for (const [seg, d] of Object.entries(paths)) {
            if (on.has(seg)) litD += d;
            else ghost += d;
        }
        return `<g transform="translate(${k.r(x)} ${k.r(y)}) skewX(-6)">`
            + `<path d="${ghost}" fill="${glow}" opacity="0.1" />`
            + (litD
                // Halo in the bright colour (a dim one reads as a dark outline).
                ? `<path d="${litD}" fill="none" stroke="${lit}" stroke-width="3.5" stroke-linejoin="round" opacity="${k.r(0.12 * power)}" />`
                    + `<path d="${litD}" fill="none" stroke="${lit}" stroke-width="1.6" stroke-linejoin="round" opacity="${k.r(0.22 * power)}" />`
                    + `<path d="${litD}" fill="${lit}" opacity="${k.r(0.6 + 0.4 * power)}" />`
                : "")
            + `</g>`;
    }

    private bars(bank: Bank, t: number, d: Drive): string {
        const k = this.k;
        const s = t / 1000;
        const colW = bank.w / COLUMNS;
        const segH = bank.h / bank.segments;
        const gapX = colW * 0.22;
        const gapY = segH * 0.24;

        let unlit = "";
        let bloom = "";
        let defs = "";
        let out = "";
        let total = 0;
        for (let c = 0; c < COLUMNS; c++) {
            const level = this.level(c, s, d);
            total += level;
            // Peak hold: the highest the bar reached over the last half second, sagging slowly.
            let peak = level;
            for (let lag = 1; lag <= 5; lag++) peak = Math.max(peak, this.level(c, s - lag * 0.1, d) - lag * 0.02);
            const litCount = Math.round(level * bank.segments);
            const peakSeg = Math.min(bank.segments - 1, Math.round(peak * bank.segments) - 1);

            // Column bloom: a soft ellipse behind the lit run, in its top segment's colour.
            if (litCount > 0) {
                const top = d.tint ?? this.segmentColor((litCount - 1) / (bank.segments - 1));
                const litH = litCount * segH;
                defs += k.radialGradient(`col${c}`, [[0, top, 0.55], [0.6, top, 0.18], [1, top, 0]]);
                bloom += `<ellipse cx="${k.r(bank.x + (c + 0.5) * colW)}" cy="${k.r(bank.y + bank.h - litH / 2)}" rx="${k.r(colW * 1.15)}" ry="${k.r(litH / 2 + segH * 2)}" fill="url(#col${c})" opacity="${k.r(0.7 * d.power)}" />`;
            }

            for (let r = 0; r < bank.segments; r++) {
                const x = k.r(bank.x + c * colW + gapX / 2);
                const y = k.r(bank.y + bank.h - (r + 1) * segH + gapY / 2);
                const w = k.r(colW - gapX);
                const h = k.r(segH - gapY);
                const color = d.tint ?? this.segmentColor(r / (bank.segments - 1));
                const rect = `x="${x}" y="${y}" width="${w}" height="${h}" rx="1"`;
                if (r < litCount || r === peakSeg) {
                    const o = (r === peakSeg && r >= litCount ? 0.8 : 1) * d.power;
                    // Two-step halo so the light falls off instead of ending in a ring.
                    for (const [grow, op] of [[4, 0.08], [2, 0.16]] as const) {
                        out += `<rect x="${k.r(x - grow)}" y="${k.r(y - grow)}" width="${k.r(w + grow * 2)}" height="${k.r(h + grow * 2)}" rx="${grow + 1}" fill="${color}" opacity="${k.r(op * o)}" />`;
                    }
                    out += `<rect ${rect} fill="${color}" opacity="${k.r(o)}" />`;
                    // Hot centre line, like an LED's die showing through the lens.
                    out += `<rect x="${k.r(x + w * 0.15)}" y="${k.r(y + h * 0.3)}" width="${k.r(w * 0.7)}" height="${k.r(h * 0.4)}" rx="0.5" fill="#FFFFFF" opacity="${k.r(0.25 * o)}" />`;
                } else {
                    unlit += `<rect ${rect} fill="${color}" opacity="0.09" />`;
                }
            }
        }
        // Ambient wash rising from the bank, stronger the higher the bars run.
        const avg = total / COLUMNS;
        const wash = d.tint ?? this.segmentColor(Math.min(1, avg * 0.9));
        // Full-tile rect with the gradient reaching zero well inside it, so there's no edge.
        defs += k.radialGradient("sid-wash", [[0, wash, 0.5], [0.5, wash, 0.15], [1, wash, 0]], 0.5, 1, 0.75);
        const ambient = `<rect width="144" height="144" fill="url(#sid-wash)" opacity="${k.r(0.35 * avg * d.power)}" />`;
        return `<defs>${defs}</defs>` + ambient + unlit + bloom + out;
    }

    /** Smooth, never-repeating bounce per column from a few incommensurate sines. */
    private level(c: number, s: number, d: Drive): number {
        const k = this.k;
        const p = k.rand(c, 1) * 10;
        const f = d.tempo * (1.3 + k.rand(c, 2));
        const wobble = 0.55 * Math.sin(s * f * 2.1 + p) + 0.3 * Math.sin(s * f * 3.7 + p * 1.7) + 0.15 * Math.sin(s * f * 7.9 + p * 2.3);
        return Math.max(0.04, Math.min(1, d.base + d.amp * wobble));
    }

    /** Green at the bottom, yellow in the middle, red at the top. */
    private segmentColor(f: number): string {
        if (f < 0.55) return this.k.mix("#4CFF6A", "#C8FF3C", f / 0.55);
        if (f < 0.8) return this.k.mix("#FFE03C", "#FFB02E", (f - 0.55) / 0.25);
        return this.k.mix("#FF7A2E", LED_RED, (f - 0.8) / 0.2);
    }
}
