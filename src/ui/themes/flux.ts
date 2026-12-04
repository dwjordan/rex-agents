import { COLORS, isWaiting, isWorking, Kit, SANS, TileData } from "./kit";
import { Theme } from "./theme";

/** The film's warm white-yellow light, with a cool fringe. */
const FLUX_LIGHT = "#FFF3C4";
const FLUX_FRINGE = "#9FD8FF";

/** Arm directions: upper-left, upper-right, straight down — the Y. */
const ARMS = [(-150 * Math.PI) / 180, (-30 * Math.PI) / 180, Math.PI / 2];

interface FluxStyle {
    light: string;
    fringe: string;
    /** Pulse trips per second, outer end → junction. */
    speed: number;
    /** 0 = dark tubes, 1 = blazing. */
    power: number;
    /** Pulses in flight per tube. */
    pulses: number;
}

/**
 * A flux capacitor: three glass tubes in a Y behind a framed window, with light
 * pulses chasing down each tube into the junction. More working agents fluxes
 * faster. Waiting turns the light red or blue and blazes on the flash beat.
 */
export class FluxTheme implements Theme {
    private readonly k = new Kit();

    frameEvery(data: TileData): number | null {
        if (data.level === "offline") return null;
        return data.level === "quiet" && data.working === 0 ? 3 : 1;
    }

    render(data: TileData, size: number): string {
        const k = this.k;
        if (data.level === "offline") return k.offline(data, size);
        const t = data.time ?? 0;
        let body = this.panel(size);

        if (isWorking(data)) {
            const n = Math.min(data.working, 6);
            body += this.capacitor(72, 70, 1, t, {
                light: FLUX_LIGHT,
                fringe: FLUX_FRINGE,
                speed: 0.45 + 0.22 * n,
                power: 0.7 + 0.05 * n,
                pulses: 3,
            });
            return body + this.junctionNumber(String(data.working), 72, 70, 1, FLUX_FRINGE, 1);
        }

        if (isWaiting(data)) {
            const { accent } = k.accentFor(data);
            body += this.capacitor(72, 64, 0.62, t, {
                light: k.mix(accent, "#FFFFFF", 0.55),
                fringe: accent,
                speed: 1.2,
                power: data.flashOn ? 1 : 0.4,
                pulses: 3,
            });
            body += this.junctionNumber(String(data.waiting), 72, 64, 0.62, accent, data.flashOn ? 1 : 0.5);
            return body + k.waitingText(data, accent, data.flashOn);
        }

        body += this.capacitor(72, 64, 0.62, t, { light: FLUX_LIGHT, fringe: FLUX_FRINGE, speed: 0.18, power: 0.18, pulses: 1 });
        return body + this.junctionNumber("0", 72, 64, 0.62, COLORS.dim, 0) + k.quietText(data);
    }

    /** Dark brushed-steel panel behind everything. */
    private panel(size: number): string {
        return `<defs><linearGradient id="panel" x1="0" y1="0" x2="0" y2="1">`
            + `<stop offset="0" stop-color="#1D2126" /><stop offset="1" stop-color="#0E1013" />`
            + `</linearGradient></defs>`
            + `<rect width="${size}" height="${size}" fill="url(#panel)" />`;
    }

    private capacitor(cx: number, cy: number, scale: number, t: number, st: FluxStyle): string {
        const k = this.k;
        const s = t / 1000;
        const S = (n: number) => k.r(n * scale);
        const reach = 50;
        const P = st.power;

        let out = `<defs>`
            + k.radialGradient("flux-glow", [[0, st.light, 0.5 * P], [0.4, st.fringe, 0.18 * P], [1, st.fringe, 0]])
            + k.radialGradient("flux-core", [[0, "#FFFFFF", 0.95 * P], [0.4, st.light, 0.7 * P], [1, st.fringe, 0]])
            + `<linearGradient id="bezel" x1="0" y1="0" x2="0" y2="1">`
            + `<stop offset="0" stop-color="#5A6270" /><stop offset="1" stop-color="#22262D" />`
            + `</linearGradient>`
            + `</defs>`;

        // Window: a framed pane of dark glass the Y sits behind.
        const w = S(118);
        out += `<rect x="${k.r(cx - w / 2)}" y="${k.r(cy - w / 2)}" width="${w}" height="${w}" rx="${S(10)}" fill="#07090C" stroke="url(#bezel)" stroke-width="${S(4)}" />`;
        out += `<circle cx="${cx}" cy="${cy}" r="${S(62)}" fill="url(#flux-glow)" />`;

        const ends = ARMS.map((a) => [cx + Math.cos(a) * reach * scale, cy + Math.sin(a) * reach * scale] as [number, number]);
        const inner = ARMS.map((a) => [cx + Math.cos(a) * 9 * scale, cy + Math.sin(a) * 9 * scale] as [number, number]);

        // Tubes: metal sleeve, then glass, then a faint standing glow.
        for (let i = 0; i < 3; i++) {
            const [x1, y1] = ends[i];
            const [x0, y0] = inner[i];
            const seg = `x1="${k.r(x0)}" y1="${k.r(y0)}" x2="${k.r(x1)}" y2="${k.r(y1)}"`;
            out += `<line ${seg} stroke="#2C3139" stroke-width="${S(15)}" stroke-linecap="round" />`;
            out += `<line ${seg} stroke="#0A0D11" stroke-width="${S(9)}" stroke-linecap="round" />`;
            out += `<line ${seg} stroke="${st.fringe}" stroke-opacity="${k.r(0.08 + 0.2 * P)}" stroke-width="${S(9)}" stroke-linecap="round" />`;
            out += `<line ${seg} stroke="${st.light}" stroke-opacity="${k.r(0.05 + 0.25 * P)}" stroke-width="${S(2)}" stroke-linecap="round" />`;
        }

        // Pulses chasing inward, each a short bright streak with a soft halo.
        let arrival = 0;
        for (let i = 0; i < 3; i++) {
            const [ox, oy] = ends[i];
            const [ix, iy] = inner[i];
            for (let p = 0; p < st.pulses; p++) {
                const u = (s * st.speed + p / st.pulses) % 1;
                // Ease in so pulses accelerate toward the junction.
                const e = u * u;
                const fade = Math.sin(Math.PI * Math.min(1, u * 1.15));
                const len = 0.12;
                const a = Math.max(0, e - len);
                const pt = (f: number): [number, number] => [ox + (ix - ox) * f, oy + (iy - oy) * f];
                const [hx, hy] = pt(e);
                const [tx, ty] = pt(a);
                const seg = `x1="${k.r(tx)}" y1="${k.r(ty)}" x2="${k.r(hx)}" y2="${k.r(hy)}"`;
                out += `<line ${seg} stroke="${st.fringe}" stroke-opacity="${k.r(0.25 * fade * P)}" stroke-width="${S(9)}" stroke-linecap="round" />`;
                out += `<line ${seg} stroke="${st.light}" stroke-opacity="${k.r(0.9 * fade * P)}" stroke-width="${S(4)}" stroke-linecap="round" />`;
                out += `<line ${seg} stroke="#FFFFFF" stroke-opacity="${k.r(fade * P)}" stroke-width="${S(1.6)}" stroke-linecap="round" />`;
                arrival = Math.max(arrival, Math.pow(u, 6));
            }
        }

        // Electrode caps at each tube's outer end: the spark-plug look.
        for (let i = 0; i < 3; i++) {
            const [x, y] = ends[i];
            const a = (ARMS[i] * 180) / Math.PI;
            out += `<g transform="translate(${k.r(x)} ${k.r(y)}) rotate(${k.r(a)})">`
                + `<rect x="${S(-3)}" y="${S(-9)}" width="${S(12)}" height="${S(18)}" rx="${S(2)}" fill="url(#bezel)" />`
                + `<rect x="${S(9)}" y="${S(-4)}" width="${S(6)}" height="${S(8)}" rx="${S(1)}" fill="#3A404A" />`
                + `<rect x="${S(-3)}" y="${S(-9)}" width="${S(2)}" height="${S(18)}" fill="${st.light}" opacity="${k.r(0.15 + 0.4 * P)}" />`
                + `</g>`;
        }

        // Junction flares as pulses arrive.
        const flare = 0.55 + 0.45 * arrival;
        out += `<circle cx="${cx}" cy="${cy}" r="${S(16 + 6 * arrival)}" fill="url(#flux-core)" opacity="${k.r(flare)}" />`;
        out += `<circle cx="${cx}" cy="${cy}" r="${S(11)}" fill="#0A0D11" opacity="0.7" />`;
        return out;
    }

    /** Count in the junction: white with a coloured halo, like the rest of the light. */
    private junctionNumber(value: string, cx: number, cy: number, scale: number, color: string, power: number): string {
        const k = this.k;
        const size = k.r(18 * scale + 4);
        const attrs = `x="${cx}" y="${k.r(cy + size * 0.36)}" text-anchor="middle" font-family="${SANS}" font-size="${size}" font-weight="800"`;
        return `<text ${attrs} fill="none" stroke="${color}" stroke-width="4" stroke-linejoin="round" opacity="${k.r(0.25 * (0.3 + power))}">${k.escape(value)}</text>`
            + `<text ${attrs} fill="#FFFFFF" opacity="${k.r(0.5 + 0.5 * power)}">${k.escape(value)}</text>`;
    }
}
