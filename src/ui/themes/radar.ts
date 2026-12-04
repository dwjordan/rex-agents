import { Blip, COLORS, isWaiting, isWorking, Kit, TAU, TileData } from "./kit";
import { Theme } from "./theme";

const PHOSPHOR = "#5BFF9A";
const SCOPE_BG = "#07110B";

interface ScopeStyle {
    /** Seconds per sweep revolution. */
    period: number;
    /** Overall opacity multiplier for the scope furniture. */
    intensity: number;
    /** Rim colour; waiting tiles light it with their accent on the flash beat. */
    rim: string;
}

/**
 * A phosphor radar scope. Each agent is a blip at a stable bearing (from its pane
 * id) and range (from its workspace, so one workspace's agents share a ring). Blips
 * flare as the sweep passes and fade behind it; waiting agents ping in red or blue.
 */
export class RadarTheme implements Theme {
    private readonly k = new Kit();

    frameEvery(data: TileData): number | null {
        if (data.level === "offline") return null;
        // The idle sweep is slow enough for ~6 fps.
        return data.level === "quiet" && data.working === 0 ? 2 : 1;
    }

    render(data: TileData, size: number): string {
        const k = this.k;
        if (data.level === "offline") return k.offline(data, size);
        const t = data.time ?? 0;
        const blips = data.blips ?? this.placeholderBlips(data);
        let body = k.background(size, SCOPE_BG);

        if (isWorking(data)) {
            body += this.scope(72, 72, 62, t, blips, data.flashOn, { period: 3, intensity: 1, rim: PHOSPHOR });
            return body + k.shadowed(String(data.working), 72, 87, 44, COLORS.text);
        }

        if (isWaiting(data)) {
            const { accent } = k.accentFor(data);
            body += this.scope(72, 65, 36, t, blips, data.flashOn, {
                period: 2.5,
                intensity: 0.9,
                rim: data.flashOn ? accent : PHOSPHOR,
            });
            body += k.shadowed(String(data.waiting), 72, 75, 28, COLORS.text);
            return body + k.waitingText(data, accent, data.flashOn);
        }

        body += this.scope(72, 64, 38, t, [], false, { period: 8, intensity: 0.45, rim: PHOSPHOR });
        return body + k.quietText(data);
    }

    private scope(cx: number, cy: number, R: number, t: number, blips: Blip[], flashOn: boolean, st: ScopeStyle): string {
        const k = this.k;
        const s = t / 1000;
        const I = st.intensity;
        const sweep = ((s / st.period) % 1) * TAU;

        let out = `<defs>${k.radialGradient("scope", [[0, "#103A22", 0.9 * I], [0.7, "#0A2215", 0.8 * I], [1, SCOPE_BG, 0]])}</defs>`;
        out += `<circle cx="${cx}" cy="${cy}" r="${R + 4}" fill="url(#scope)" />`;

        // Range rings, crosshairs and a ticked rim.
        for (const f of [1 / 3, 2 / 3]) out += k.ring(cx, cy, R * f, PHOSPHOR, 0.18 * I, 0.7);
        out += k.ring(cx, cy, R, st.rim, 0.55 * I, 1.2);
        out += `<path d="M${cx - R} ${cy}H${cx + R}M${cx} ${cy - R}V${cy + R}" stroke="${PHOSPHOR}" stroke-opacity="${k.r(0.15 * I)}" stroke-width="0.7" />`;
        out += `<path d="${k.ticks(cx, cy, R, 72, 0, 2, 4, 6)}" stroke="${PHOSPHOR}" stroke-opacity="${k.r(0.35 * I)}" stroke-width="0.7" />`;

        // Sweep: a fan of thin wedges fading behind the leading edge.
        const steps = 16;
        const step = 0.07;
        for (let j = steps - 1; j >= 0; j--) {
            const a1 = sweep - j * step;
            const [x0, y0] = k.polar(cx, cy, R, a1 - step);
            const [x1, y1] = k.polar(cx, cy, R, a1);
            const o = Math.pow(1 - j / steps, 2) * 0.32 * I;
            out += `<path d="M${cx} ${cy}L${x0} ${y0}A${R} ${R} 0 0 1 ${x1} ${y1}Z" fill="${PHOSPHOR}" fill-opacity="${k.r(o)}" />`;
        }
        const [lx, ly] = k.polar(cx, cy, R, sweep);
        out += `<line x1="${cx}" y1="${cy}" x2="${lx}" y2="${ly}" stroke="${PHOSPHOR}" stroke-opacity="${k.r(0.9 * I)}" stroke-width="1.4" />`;

        for (const b of blips) out += this.blip(cx, cy, R, s, sweep, b, flashOn);
        return out;
    }

    private blip(cx: number, cy: number, R: number, s: number, sweep: number, b: Blip, flashOn: boolean): string {
        const k = this.k;
        const bearing = k.hash(b.id) * TAU;
        const range = R * (0.3 + 0.55 * k.hash(b.workspace)) + (k.hash(`${b.id}:r`) - 0.5) * R * 0.12;
        const [x, y] = k.polar(cx, cy, range, bearing);
        // How long since the sweep passed this bearing, as a fraction of a turn.
        const since = (((sweep - bearing) % TAU) + TAU) % TAU;
        const lit = Math.max(0.35, Math.exp(-since / 1.4));

        if (b.status === "working") {
            return `<circle cx="${x}" cy="${y}" r="${k.r(4 * lit + 2)}" fill="${PHOSPHOR}" opacity="${k.r(0.3 * lit)}" />`
                + `<circle cx="${x}" cy="${y}" r="${k.r(1.8 + 1.4 * lit)}" fill="#D8FFE6" opacity="${k.r(lit)}" />`;
        }

        // Waiting agents stay lit and ping outward.
        const color = b.status === "blocked" ? COLORS.blocked : COLORS.done;
        const ping = (s * 0.9 + k.hash(b.id)) % 1;
        return `<circle cx="${x}" cy="${y}" r="${k.r(3 + 11 * ping)}" fill="none" stroke="${color}" stroke-opacity="${k.r(0.8 * (1 - ping))}" stroke-width="1.2" />`
            + `<circle cx="${x}" cy="${y}" r="${flashOn ? 4 : 3}" fill="${color}" />`;
    }

    /** Fallback when the action didn't pass agents (e.g. previews): one blip per count. */
    private placeholderBlips(data: TileData): Blip[] {
        const status = data.level === "blocked" ? "blocked" : data.level === "done" ? "done" : "working";
        const n = status === "working" ? data.working : data.waiting;
        return Array.from({ length: n }, (_, i) => ({ id: `p${i}`, status, workspace: `w${i % 2}` }));
    }
}
