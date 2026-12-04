import { COLORS, isWaiting, isWorking, Kit, TAU, TileData } from "./kit";
import { Theme } from "./theme";

interface GalaxyStyle {
    core: string;
    rim: string;
    accent: string;
    /** Radians per second; more agents spin it faster. */
    spinRate: number;
    /** Overall opacity multiplier: dim when quiet, full when busy. */
    intensity: number;
    /** Extra bulge brightness, for the flash beat. */
    flare: number;
}

/** A spiral galaxy: dusty arms of streaming stars round a bright core. */
export class GalaxyTheme implements Theme {
    private readonly k = new Kit();

    frameEvery(data: TileData): number | null {
        if (data.level === "offline") return null;
        return data.level === "quiet" && data.working === 0 ? 3 : 1;
    }

    render(data: TileData, size: number): string {
        const k = this.k;
        if (data.level === "offline") return k.offline(data, size);
        const t = data.time ?? 0;
        let body = k.background(size);

        if (isWorking(data)) {
            const [core, rim] = k.cycleColors(t);
            body += this.galaxy(72, 72, 1, t, {
                core, rim, accent: k.cycleAccent(t),
                spinRate: 0.12 + 0.06 * Math.min(data.working, 6),
                intensity: 1,
                flare: 0,
            });
            return body + k.shadowed(String(data.working), 72, 88, 48, COLORS.text);
        }

        if (isWaiting(data)) {
            const { accent, tint } = k.accentFor(data);
            body += this.galaxy(72, 62, 0.72, t, {
                core: accent, rim: tint, accent: k.mix(accent, "#FFFFFF", 0.3),
                spinRate: 0.35,
                intensity: data.flashOn ? 1 : 0.6,
                flare: data.flashOn ? 1 : 0,
            });
            body += k.shadowed(String(data.waiting), 72, 73, 32, COLORS.text);
            return body + k.waitingText(data, accent, data.flashOn);
        }

        // All quiet: a faint nebula barely turning.
        body += this.galaxy(72, 64, 0.7, t, {
            core: COLORS.idle, rim: "#2A3344", accent: "#8FA3C4",
            spinRate: 0.04,
            intensity: 0.4,
            flare: 0,
        });
        return body + k.quietText(data);
    }

    private galaxy(cx: number, cy: number, scale: number, t: number, st: GalaxyStyle): string {
        const k = this.k;
        const s = t / 1000;
        const bright = k.mix(st.core, "#FFFFFF", 0.55);
        const spin = s * st.spinRate;
        const wind = 2.6 + 0.5 * Math.sin(s * 0.23);
        const squash = 0.62 + 0.14 * Math.sin(s * 0.17);
        const tilt = -0.45 + 0.3 * Math.sin(s * 0.11);
        const [ct, sn] = [Math.cos(tilt), Math.sin(tilt)];
        const project = (r: number, a: number): [number, number] => {
            const x = Math.cos(a) * r * scale;
            const y = Math.sin(a) * r * squash * scale;
            return [cx + x * ct - y * sn, cy + x * sn + y * ct];
        };
        const I = st.intensity;

        let defs = k.radialGradient("halo", [[0, st.core, 0.4 * I], [0.5, st.rim, 0.18 * I], [1, st.rim, 0]])
            // Squared so a dim galaxy's core fades out rather than sitting there as a grey disc.
            + k.radialGradient("bulge", [
                [0, "#FFFFFF", Math.min(1, 0.9 * I * I + 0.2 * st.flare)],
                [0.35, bright, 0.6 * I * I + 0.3 * st.flare],
                [1, st.core, 0],
            ]);
        const dustSteps = 16;
        for (let j = 1; j <= dustSteps; j++) {
            const fill = k.mix(st.core, st.accent, j / dustSteps);
            defs += k.radialGradient(`dust${j}`, [[0, fill, 1], [1, fill, 0]]);
        }

        let out = `<defs>${defs}</defs>`;
        out += `<circle cx="${cx}" cy="${cy}" r="${k.r(70 * scale)}" fill="url(#halo)" />`;

        // Faint field stars, fixed in place, twinkling.
        for (let i = 0; i < 18; i++) {
            const tw = 0.5 + 0.5 * Math.sin(s * (0.8 + k.rand(i, 3)) + i);
            out += `<circle cx="${k.r(k.rand(i, 1) * 144)}" cy="${k.r(k.rand(i, 2) * 144)}" r="0.6" fill="#FFFFFF" opacity="${k.r((0.08 + 0.25 * tw) * I)}" />`;
        }

        const arms = 3;
        // Dust: soft-edged glows tracing each arm, widening outward.
        for (let arm = 0; arm < arms; arm++) {
            const base = (arm / arms) * TAU + spin;
            for (let j = 1; j <= dustSteps; j++) {
                const u = j / dustSteps;
                const [x, y] = project(6 + 60 * u, base + wind * u);
                out += `<circle cx="${k.r(x)}" cy="${k.r(y)}" r="${k.r((7 + 15 * u) * scale)}" fill="url(#dust${j})" opacity="${k.r(0.32 * (1 - u * 0.55) * I)}" />`;
            }
        }

        // Stars streaming outward along the arms, scattered across their width.
        for (let arm = 0; arm < arms; arm++) {
            const base = (arm / arms) * TAU + spin;
            for (let i = 0; i < 50; i++) {
                const seed = arm * 100 + i;
                const u = (k.rand(seed, 4) + s * 0.025) % 1;
                const spread = (k.rand(seed, 5) - 0.5) * (0.5 + 0.7 * u);
                const r = 5 + 62 * u + (k.rand(seed, 6) - 0.5) * 10;
                const [x, y] = project(r, base + wind * u + spread);
                const fade = Math.pow(Math.sin(Math.PI * u), 0.7);
                const tw = 0.6 + 0.4 * Math.sin(s * (1.5 + k.rand(seed, 7) * 2) + seed);
                const size = (0.5 + k.rand(seed, 8) * 1.1) * Math.max(scale, 0.8);
                const fill = k.rand(seed, 9) > 0.8 ? "#FFFFFF" : k.mix(bright, st.accent, u * 0.7);
                out += `<circle cx="${k.r(x)}" cy="${k.r(y)}" r="${k.r(size)}" fill="${fill}" opacity="${k.r(fade * tw * 0.9 * I)}" />`;
            }
        }

        // Bright bulge last, so it glows over the inner arms.
        const bulge = 22 * scale * (1 + 0.35 * st.flare);
        out += `<ellipse cx="${cx}" cy="${cy}" rx="${k.r(bulge)}" ry="${k.r(bulge * (0.75 + squash * 0.4))}" transform="rotate(${k.r((tilt * 180) / Math.PI)} ${cx} ${cy})" fill="url(#bulge)" />`;
        return out;
    }
}
