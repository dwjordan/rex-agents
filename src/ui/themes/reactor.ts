import { isWaiting, isWorking, Kit, SANS, TAU, TileData } from "./kit";
import { Theme } from "./theme";

const ARC_BLUE = "#6FE3FF";
const COILS = 10;
/** Flicker re-rolls on this beat; short enough to read as a shimmer. */
const FLICKER_MS = 90;
/** Heartbeat period: a slow swell, not a strobe. */
const PULSE_S = 2.8;
/** Seconds for the shimmer to travel once round the lit coils. */
const SHIMMER_S = 3.5;

interface ReactorStyle {
    color: string;
    /** 0 = barely glowing, 1 = full output. */
    power: number;
    /** Coils lit, 0–COILS; the rest sit dark. */
    lit: number;
    /** How much the glow stutters frame to frame (0 = steady). */
    flicker: number;
    /** Depth of the slow heartbeat swell (0 = none). */
    pulse: number;
}

/**
 * An arc reactor, as in the films: steady light, no sparks. The coil ring is a
 * power gauge — each working agent lights two more coils — and output brightens
 * with them. Quiet, it idles dim; waiting, it turns red or blue and stutters.
 */
export class ReactorTheme implements Theme {
    private readonly k = new Kit();

    frameEvery(data: TileData): number | null {
        if (data.level === "offline") return null;
        return data.level === "quiet" && data.working === 0 ? 3 : 1;
    }

    render(data: TileData, size: number): string {
        const k = this.k;
        if (data.level === "offline") return k.offline(data, size);
        const t = data.time ?? 0;
        let body = k.background(size, "#0C0F13");

        if (isWorking(data)) {
            const n = Math.min(data.working, 5);
            body += this.reactor(72, 72, 1, t, {
                color: ARC_BLUE,
                power: 0.5 + 0.5 * (n / 5),
                lit: n * 2,
                flicker: 0.05,
                pulse: 0.15,
            });
            return body + this.glowNumber(String(data.working), 72, 83, 30, ARC_BLUE, 1);
        }

        if (isWaiting(data)) {
            const { accent } = k.accentFor(data);
            body += this.reactor(72, 66, 0.68, t, {
                color: accent,
                power: data.flashOn ? 1 : 0.5,
                lit: COILS,
                flicker: data.level === "blocked" ? 0.3 : 0.1,
                pulse: 0.1,
            });
            body += this.glowNumber(String(data.waiting), 72, 74, 20, accent, data.flashOn ? 1 : 0.5);
            return body + k.waitingText(data, accent, data.flashOn);
        }

        // Idle: every coil faintly warm, breathing slowly.
        body += this.reactor(72, 66, 0.68, t, { color: ARC_BLUE, power: 0.14, lit: COILS, flicker: 0, pulse: 0.35 });
        body += this.glowNumber("0", 72, 74, 20, ARC_BLUE, 0);
        return body + k.quietText(data);
    }

    private reactor(cx: number, cy: number, scale: number, t: number, st: ReactorStyle): string {
        const k = this.k;
        const s = t / 1000;
        const R = (n: number) => k.r(n * scale);
        const hot = k.mix(st.color, "#FFFFFF", 0.65);

        // Heartbeat: a quick rise and a slow fall, rather than a plain sine.
        const phase = (s % PULSE_S) / PULSE_S;
        const beatShape = Math.pow(Math.sin(Math.PI * Math.min(1, phase * 1.6)), 2);
        const swell = 1 + st.pulse * (beatShape - 0.5) * 2;
        const stutter = 1 - st.flicker * k.rand(Math.floor(t / FLICKER_MS), 1);
        const P = Math.max(0, Math.min(1, st.power * stutter * swell));

        let out = `<defs>`
            // userSpaceOnUse so every coil shares one gradient: white-hot inside, colour outside.
            + `<radialGradient id="coil" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${R(37)}">`
            + `<stop offset="0.62" stop-color="${hot}" stop-opacity="${k.r(0.3 + 0.7 * P)}" />`
            + `<stop offset="0.8" stop-color="${st.color}" stop-opacity="${k.r(0.2 + 0.65 * P)}" />`
            + `<stop offset="1" stop-color="${st.color}" stop-opacity="${k.r(0.08 + 0.3 * P)}" />`
            + `</radialGradient>`
            + `<linearGradient id="metal" x1="0" y1="0" x2="0" y2="1">`
            + `<stop offset="0" stop-color="#4C5566" /><stop offset="0.5" stop-color="#262B34" /><stop offset="1" stop-color="#14171C" />`
            + `</linearGradient>`
            + k.radialGradient("ambient", [[0, st.color, 0.2 * P], [0.5, st.color, 0.07 * P], [1, st.color, 0]])
            + k.radialGradient("bloom", [[0, "#FFFFFF", 0.85 * P], [0.25, hot, 0.6 * P], [0.6, st.color, 0.22 * P], [1, st.color, 0]])
            + k.radialGradient("lens", [[0, st.color, 0.15 + 0.35 * P], [0.7, "#0B1016", 0.6], [1, "#0B1016", 0.2]])
            + `</defs>`;

        // Light spilling over the key, swelling with the heartbeat.
        out += `<rect width="144" height="144" fill="url(#ambient)" />`;
        out += `<circle cx="${cx}" cy="${cy}" r="${R(62 + 10 * beatShape * Math.min(1, st.pulse * 4))}" fill="url(#bloom)" opacity="0.7" />`;

        // Housing: brushed-metal ring with a faint rim of light.
        out += `<circle cx="${cx}" cy="${cy}" r="${R(42)}" fill="none" stroke="url(#metal)" stroke-width="${R(7)}" />`;
        out += k.ring(cx, cy, R(45.5), hot, 0.08 + 0.22 * P, 0.6);
        out += `<circle cx="${cx}" cy="${cy}" r="${R(38)}" fill="#0B0E13" opacity="0.85" />`;

        // Coils, clockwise from the top. Lit ones glow and carry a travelling
        // shimmer; dark ones are unpowered glass.
        let dark = "";
        let lit = "";
        const shimmers: string[] = [];
        const head = ((s / SHIMMER_S) % 1) * Math.max(st.lit, 1);
        for (let i = 0; i < COILS; i++) {
            const a = (i / COILS) * TAU - Math.PI / 2;
            const half = (TAU / COILS) * 0.36;
            const [ax, ay] = k.polar(cx, cy, R(24), a - half * 0.7);
            const [bx, by] = k.polar(cx, cy, R(36), a - half);
            const [dx, dy] = k.polar(cx, cy, R(36), a + half);
            const [ex, ey] = k.polar(cx, cy, R(24), a + half * 0.7);
            const wedge = `M${ax} ${ay}L${bx} ${by}A${R(36)} ${R(36)} 0 0 1 ${dx} ${dy}L${ex} ${ey}Z`;
            if (i < st.lit) {
                lit += wedge;
                // Distance (in coils) behind the shimmer's head, wrapping round the lit run.
                const behind = (((head - i) % st.lit) + st.lit) % st.lit;
                const glint = Math.max(0, 1 - behind / 2.5);
                if (glint > 0.05) shimmers.push(`<path d="${wedge}" fill="#FFFFFF" opacity="${k.r(0.28 * glint * P)}" />`);
            } else {
                dark += wedge;
            }
        }
        if (dark) {
            out += `<path d="${dark}" fill="${st.color}" fill-opacity="0.06" stroke="${st.color}" stroke-opacity="0.12" stroke-width="0.6" />`;
        }
        if (lit) {
            // Bloom first (wide soft copies), then the crisp wedges.
            for (const [w, o] of [[7, 0.06], [3.5, 0.14]] as const) {
                out += `<path d="${lit}" fill="none" stroke="${st.color}" stroke-opacity="${k.r(o * (0.3 + P))}" stroke-width="${R(w)}" stroke-linejoin="round" />`;
            }
            out += `<path d="${lit}" fill="url(#coil)" />` + shimmers.join("");
        }

        // Inner ring with its own bloom.
        for (const [w, o] of [[10, 0.08], [5, 0.18], [1.6, 0.9]] as const) {
            out += k.ring(cx, cy, R(21), w < 2 ? hot : st.color, o * (0.2 + 0.8 * P), R(w));
        }

        // Lens: a glassy centre glowing from behind, with a faint living shimmer.
        const glow = 1 + 0.06 * Math.sin(s * 7.3) * Math.sin(s * 3.1);
        out += `<circle cx="${cx}" cy="${cy}" r="${R(18.5 * glow)}" fill="url(#lens)" />`;
        return out;
    }

    /** White number with a coloured halo, so it reads as light rather than ink. */
    private glowNumber(value: string, cx: number, y: number, size: number, color: string, power: number): string {
        const k = this.k;
        const attrs = `x="${cx}" y="${y}" text-anchor="middle" font-family="${SANS}" font-size="${size}" font-weight="800"`;
        let out = "";
        for (const [w, o] of [[7, 0.12], [3.5, 0.3]] as const) {
            out += `<text ${attrs} fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" opacity="${k.r(o * (0.3 + power))}">${k.escape(value)}</text>`;
        }
        return out + `<text ${attrs} fill="#FFFFFF" opacity="${k.r(0.55 + 0.45 * power)}">${k.escape(value)}</text>`;
    }
}
