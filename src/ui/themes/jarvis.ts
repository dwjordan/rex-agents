import { COLORS, isWaiting, isWorking, Kit, Rot, TAU, TileData } from "./kit";
import { Theme } from "./theme";

/** Holographic HUD: rings, ticks and a 3D gyroscope in cycling colours. */
export class JarvisTheme implements Theme {
    private readonly k = new Kit();

    frameEvery(data: TileData): number | null {
        if (data.level === "offline") return null;
        return data.level === "quiet" && data.working === 0 ? 3 : 1;
    }

    render(data: TileData, size: number): string {
        const k = this.k;
        if (data.level === "offline") return k.offline(data, size);
        let body = k.background(size);
        if (isWaiting(data)) {
            const { accent, tint } = k.accentFor(data);
            return body + this.alert(data, accent, tint, size);
        }
        if (isWorking(data)) {
            // The HUD and the count say it all, so no header or caption.
            return body + this.hud(size / 2, size / 2, data.time ?? 0)
                + k.shadowed(String(data.working), size / 2, size / 2 + 16, 48, COLORS.text);
        }
        return body + this.idle(data, size);
    }

    /**
     * All quiet: the HUD powered down to standby. A faint reticle drifts, an inner
     * ring breathes and a dim sweep passes every ~12s — alive, but nothing asking
     * for attention.
     */
    private idle(data: TileData, size: number): string {
        const s = (data.time ?? 0) / 1000;
        const cx = size / 2;
        const ry = 62;
                const steel = COLORS.idle;

        let out = this.k.text(data.label.toUpperCase(), cx, 24, 11, COLORS.label, 700, 2.5);

        let ticks = "";
        for (let i = 0; i < 48; i++) {
            const a = (i / 48) * TAU + s * 0.04;
            const [x1, y1] = this.k.polar(cx, ry, i % 4 === 0 ? 30 : 32.5, a);
            const [x2, y2] = this.k.polar(cx, ry, 34, a);
            ticks += `M${x1} ${y1}L${x2} ${y2}`;
        }
        out += `<path d="${ticks}" stroke="${steel}" stroke-opacity="0.35" stroke-width="0.8" />`;

        // Two long, slow arcs drifting the other way.
        for (let i = 0; i < 2; i++) {
            const start = -s * 0.08 + i * Math.PI;
            out += this.k.arc(cx, ry, 26, start, start + 2.2, steel, 0.3, 1.4);
        }

        // Dim sweep with a short tail.
        const sweep = (s / 12) * TAU;
        for (let k = 0; k < 4; k++) {
            const a1 = sweep - k * 0.1;
            out += this.k.arc(cx, ry, 34, a1 - 0.1, a1, steel, (1 - k / 4) * 0.45, 1.6);
        }

        const breathe = 0.5 + 0.5 * Math.sin(s * 0.8);
        out += this.k.ring(cx, ry, 20 + breathe, steel, 0.12 + 0.18 * breathe, 0.8);

        out += this.k.text("0", cx, ry + 11, 32, COLORS.dim, 800);
        out += this.k.text("ALL QUIET", cx, 128, 11, COLORS.label, 700, 2.5);
        return out;
    }

    /**
     * Blocked/done in the same HUD language as the working tile: corner brackets
     * that flare on the flash beat, a glow behind, and a small spinning reticle
     * round the count. The workspace stays the headline — it says where to go.
     */
    private alert(data: TileData, accent: string, tint: string, size: number): string {
        const s = (data.time ?? 0) / 1000;
        const on = data.flashOn;
        const cx = size / 2;
        const ry = 60;
        
        let out = `<defs><radialGradient id="alert-glow" cx="0.5" cy="0.42" r="0.6">`
            + `<stop offset="0" stop-color="${accent}" stop-opacity="${on ? 0.5 : 0.18}" />`
            + `<stop offset="0.6" stop-color="${tint}" stop-opacity="${on ? 0.6 : 0.25}" />`
            + `<stop offset="1" stop-color="${tint}" stop-opacity="0" />`
            + `</radialGradient></defs>`;
        out += `<rect width="${size}" height="${size}" fill="url(#alert-glow)" />`;

        // Corner brackets: the flashing frame.
        const inset = on ? 5 : 7;
        const arm = on ? 24 : 18;
        const sw = on ? 4 : 2;
        const far = size - inset;
        const corners = [
            `M${inset} ${inset + arm}V${inset}H${inset + arm}`,
            `M${far - arm} ${inset}H${far}V${inset + arm}`,
            `M${far} ${far - arm}V${far}H${far - arm}`,
            `M${inset + arm} ${far}H${inset}V${far - arm}`,
        ].join("");
        out += `<path d="${corners}" fill="none" stroke="${accent}" stroke-width="${sw}" stroke-opacity="${on ? 1 : 0.7}" stroke-linecap="square" />`;

        // Header, small and spaced like a HUD readout.
        out += this.k.text(data.label.toUpperCase(), cx, 24, 11, on ? accent : COLORS.label, 700, 2.5);

        // Reticle: tick ring, counter-spinning segments, and a pulsing inner ring.
        const bright = this.k.mix(accent, "#FFFFFF", 0.4);
        let ticks = "";
        for (let i = 0; i < 36; i++) {
            const a = (i / 36) * TAU + s * 0.2;
            const [x1, y1] = this.k.polar(cx, ry, i % 3 === 0 ? 30 : 32, a);
            const [x2, y2] = this.k.polar(cx, ry, 34, a);
            ticks += `M${x1} ${y1}L${x2} ${y2}`;
        }
        out += `<path d="${ticks}" stroke="${accent}" stroke-opacity="0.45" stroke-width="0.9" />`;
        for (let i = 0; i < 3; i++) {
            const start = -s * 0.9 + (i * TAU) / 3;
            out += this.k.arc(cx, ry, 27, start, start + 1.3, accent, on ? 1 : 0.75, 2.4);
        }
        const pulse = 0.5 + 0.5 * Math.sin(s * 3);
        out += this.k.ring(cx, ry, 22, bright, 0.2 + 0.3 * pulse, 0.8);

        out += this.k.text(String(data.waiting), cx + 1, ry + 12, 32, "#000000", 800, 0, 0.45);
        out += this.k.text(String(data.waiting), cx, ry + 11, 32, on ? COLORS.text : bright, 800);

        out += this.k.text(this.k.truncate(data.workspace ?? data.level, 12), cx, 116, 19, COLORS.text, 700);
        const status = data.moreWorkspaces ? `${data.level} · +${data.moreWorkspaces}` : data.level;
        out += this.k.text(status.toUpperCase(), cx, 134, 11, accent, 700, 2);
        return out;
    }

    /**
     * A JARVIS-style holographic HUD: concentric rings turning at different speeds
     * and directions, a tick-marked bezel, arc segments that stretch and shrink, and
     * a sweep racing round the rim. No filters, so it renders the same on the key as
     * in a browser.
     */
    private hud(cx: number, cy: number, t: number): string {
        const s = t / 1000;
        const [core, rim] = this.k.cycleColors(t);
        const accent = this.k.cycleAccent(t);
        const bright = this.k.mix(core, "#FFFFFF", 0.5);
        
        let out = `<defs><radialGradient id="hud-glow" cx="0.5" cy="0.5" r="0.5">`
            + `<stop offset="0" stop-color="${core}" stop-opacity="0.45" />`
            + `<stop offset="0.5" stop-color="${rim}" stop-opacity="0.15" />`
            + `<stop offset="1" stop-color="${rim}" stop-opacity="0" />`
            + `</radialGradient></defs>`;
        out += `<circle cx="${cx}" cy="${cy}" r="${this.k.r(44 + 4 * Math.sin(s * 1.4))}" fill="url(#hud-glow)" />`;

        // Bezel: faint ring with ticks, every fifth one longer, slowly turning.
        const bezel = 62;
        out += this.k.ring(cx, cy, bezel, core, 0.18, 0.8);
        const tickTurn = s * 0.15;
        let ticks = "";
        for (let i = 0; i < 60; i++) {
            const a = (i / 60) * TAU + tickTurn;
            const long = i % 5 === 0;
            const [x1, y1] = this.k.polar(cx, cy, bezel - (long ? 6 : 3), a);
            const [x2, y2] = this.k.polar(cx, cy, bezel, a);
            ticks += `M${x1} ${y1}L${x2} ${y2}`;
        }
        out += `<path d="${ticks}" stroke="${core}" stroke-opacity="0.45" stroke-width="${0.9}" />`;

        // Sweep: a bright arc racing round the bezel with a fading tail.
        const sweep = s * 1.6;
        for (let k = 0; k < 6; k++) {
            const a1 = sweep - k * 0.12;
            out += this.k.arc(cx, cy, bezel, a1 - 0.12, a1, bright, (1 - k / 6) * 0.9, 2);
        }

        // Inner bezel: four flat segments counter-rotating just inside the ticks.
        for (let i = 0; i < 4; i++) {
            const start = -s * 0.25 + (i * TAU) / 4;
            out += this.k.arc(cx, cy, 55, start + 0.12, start + TAU / 4 - 0.12, core, 0.35, 1.2);
            const [bx, by] = this.k.polar(cx, cy, 55, start + 0.12);
            out += `<circle cx="${bx}" cy="${by}" r="1.2" fill="${core}" opacity="0.6" />`;
        }

        // Outer orbit: a faint full 3D ring with two satellites riding it.
        const g4: Rot = [0.5 + s * 0.3, 1.3, -s * 0.15];
        out += this.k.arc3d(cx, cy, 50, 0, TAU, g4, accent, 0.35, 0.9);
        for (let i = 0; i < 2; i++) {
            const p = this.k.point3d(cx, cy, 50, s * 1.1 + i * Math.PI, g4);
            out += `<circle cx="${p.x}" cy="${p.y}" r="${this.k.r(1.3 + 1.7 * p.depth)}" fill="${bright}" opacity="${this.k.r(0.35 + 0.65 * p.depth)}" />`;
        }

        // Gyroscope: three rings, each tilting and spinning on its own axes in 3D.
        // Ring 1: three breathing segments, swinging round the vertical axis.
        const g1: Rot = [1.15 + 0.25 * Math.sin(s * 0.4), s * 0.7, 0];
        for (let i = 0; i < 3; i++) {
            const start = -s * 0.5 + (i * TAU) / 3;
            const len = 0.9 + 0.5 * Math.sin(s * 0.8 + i * 2.1);
            out += this.k.arc3d(cx, cy, 46, start, start + len, g1, core, 0.95, 2.8);
            const p = this.k.point3d(cx, cy, 46, start + len, g1);
            out += `<circle cx="${p.x}" cy="${p.y}" r="${this.k.r(1.4 + 1.4 * p.depth)}" fill="${bright}" opacity="${this.k.r(0.4 + 0.6 * p.depth)}" />`;
        }

        // Ring 2: a ring of beads tumbling on a different axis.
        const g2: Rot = [s * 0.55, 0.95, 0.4];
        for (let i = 0; i < 40; i++) {
            const p = this.k.point3d(cx, cy, 40, (i / 40) * TAU + s * 0.9, g2);
            out += `<circle cx="${p.x}" cy="${p.y}" r="${this.k.r(0.5 + 1.1 * p.depth)}" fill="${accent}" opacity="${this.k.r(0.2 + 0.7 * p.depth)}" />`;
        }

        // Ring 3: two heavy translucent arcs with bright cores, precessing.
        const g3: Rot = [0.75, -s * 0.8, s * 0.2];
        for (let i = 0; i < 2; i++) {
            const start = s * 0.35 + i * Math.PI;
            const len = 1.1 + 0.4 * Math.sin(s * 0.6 + i);
            out += this.k.arc3d(cx, cy, 33, start, start + len, g3, accent, 0.4, 6);
            out += this.k.arc3d(cx, cy, 33, start, start + len, g3, bright, 0.7, 1);
        }

        // Inner pulse ring.
        const pulse = 0.5 + 0.5 * Math.sin(s * 2.4);
        out += this.k.ring(cx, cy, 28 + pulse * 1.5, bright, 0.25 + 0.35 * pulse, 1);
        return out;
    }
}
