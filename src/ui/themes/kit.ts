export const COLORS = {
    background: "#1A1C20",
    text: "#F2F4F7",
    label: "#8D94A0",
    dim: "#4A505A",
    blocked: "#F2564F",
    blockedBg: "#3A1A1A",
    done: "#4F9DF7",
    doneBg: "#0F2238",
    working: "#4FC1B0",
    idle: "#6F86A8",
};

export const SANS = "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif";
export const TAU = Math.PI * 2;

export type TileLevel = "blocked" | "done" | "quiet" | "offline";

/** One agent as a theme may want to plot it (the radar draws one blip each). */
export interface Blip {
    id: string;
    status: "working" | "blocked" | "done";
    workspace: string;
}

export interface TileData {
    level: TileLevel;
    /** Header, e.g. "AGENTS" or "CODEX". */
    label: string;
    /** Agents needing attention (blocked + done). */
    waiting: number;
    working: number;
    /** Workspace of the agent a press will jump to. */
    workspace?: string;
    /** Further waiting workspaces beyond the one shown. */
    moreWorkspaces?: number;
    /** Alternate frame for flashing a waiting tile. */
    flashOn: boolean;
    /** Animation clock (ms); frames are pushed by the action. */
    time?: number;
    /** Every working or waiting agent on this tile. */
    blips?: Blip[];
}

export function isWaiting(data: TileData): boolean {
    return data.level === "blocked" || data.level === "done";
}

export function isWorking(data: TileData): boolean {
    return data.level === "quiet" && data.working > 0;
}

/** Rotation about the X, Y and Z axes, in radians. */
export type Rot = [number, number, number];

/** Hues the animated themes drift through; each stop holds a core and rim colour. */
const CYCLE_PALETTE: Array<[string, string]> = [
    ["#4F7BFF", "#1B2A8F"], // blue
    ["#3FD6C6", "#0E6B73"], // teal
    ["#A06BFF", "#4A1F9E"], // purple
    ["#FF8A4C", "#9E3B12"], // orange
    ["#FF5FA8", "#8E1F5C"], // pink
];
/** One full trip around the palette. */
export const CYCLE_MS = 16_000;

/** SVG drawing helpers shared by every theme. */
export class Kit {
    /** Camera distance for 3D rings; smaller = more dramatic perspective. */
    perspective = 260;

    svg(size: number, body: string): string {
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`;
    }

    /** Full-bleed and square: the key hardware rounds the corners itself. */
    background(size: number, fill = COLORS.background): string {
        return `<rect width="${size}" height="${size}" fill="${fill}" />`;
    }

    text(value: string, x: number, y: number, size: number, color: string, weight: number, spacing = 0, opacity = 1): string {
        return `<text x="${x}" y="${y}" text-anchor="middle" font-family="${SANS}" font-size="${size}" font-weight="${weight}" letter-spacing="${spacing}" fill="${color}" opacity="${opacity}">${this.escape(value)}</text>`;
    }

    /** Text with a soft drop shadow, for numbers sitting on busy animation. */
    shadowed(value: string, x: number, y: number, size: number, color: string, weight = 800): string {
        return this.text(value, x + 1, y + 2, size, "#000000", weight, 0, 0.45) + this.text(value, x, y, size, color, weight);
    }

    /** The HUD-style header / workspace / status block used by waiting tiles. */
    waitingText(data: TileData, accent: string, headerLit: boolean): string {
        const cx = 72;
        let out = this.text(data.label.toUpperCase(), cx, 24, 11, headerLit ? accent : COLORS.label, 700, 2.5);
        out += this.text(this.truncate(data.workspace ?? data.level, 12), cx, 116, 19, COLORS.text, 700);
        const status = data.moreWorkspaces ? `${data.level} · +${data.moreWorkspaces}` : data.level;
        out += this.text(status.toUpperCase(), cx, 134, 11, accent, 700, 2);
        return out;
    }

    /** Header + caption frame used by quiet tiles. */
    quietText(data: TileData): string {
        return this.text(data.label.toUpperCase(), 72, 24, 11, COLORS.label, 700, 2.5)
            + this.text("ALL QUIET", 72, 128, 11, COLORS.label, 700, 2.5);
    }

    offline(data: TileData, size: number): string {
        return this.background(size)
            + this.text(data.label.toUpperCase(), 72, 28, 14, COLORS.label, 600, 1.5)
            + this.text("rex", 72, 78, 26, COLORS.dim, 700)
            + this.text("offline", 72, 112, 18, COLORS.label, 500);
    }

    accentFor(data: TileData): { accent: string; tint: string } {
        return data.level === "blocked"
            ? { accent: COLORS.blocked, tint: COLORS.blockedBg }
            : { accent: COLORS.done, tint: COLORS.doneBg };
    }

    polar(cx: number, cy: number, r: number, a: number): [number, number] {
        return [this.r(cx + Math.cos(a) * r), this.r(cy + Math.sin(a) * r)];
    }

    ring(cx: number, cy: number, r: number, color: string, opacity: number, width: number): string {
        return `<circle cx="${cx}" cy="${cy}" r="${this.r(r)}" fill="none" stroke="${color}" stroke-opacity="${this.r(opacity)}" stroke-width="${width}" />`;
    }

    arc(cx: number, cy: number, r: number, a0: number, a1: number, color: string, opacity: number, width: number): string {
        const [x0, y0] = this.polar(cx, cy, r, a0);
        const [x1, y1] = this.polar(cx, cy, r, a1);
        const large = a1 - a0 > Math.PI ? 1 : 0;
        return `<path d="M${x0} ${y0}A${r} ${r} 0 ${large} 1 ${x1} ${y1}" fill="none" stroke="${color}" stroke-opacity="${this.r(opacity)}" stroke-width="${width}" stroke-linecap="round" />`;
    }

    /** Tick marks around a circle; every `major`th one is longer. */
    ticks(cx: number, cy: number, r: number, count: number, turn: number, short: number, long: number, major: number): string {
        let d = "";
        for (let i = 0; i < count; i++) {
            const a = (i / count) * TAU + turn;
            const [x1, y1] = this.polar(cx, cy, r - (i % major === 0 ? long : short), a);
            const [x2, y2] = this.polar(cx, cy, r, a);
            d += `M${x1} ${y1}L${x2} ${y2}`;
        }
        return d;
    }

    radialGradient(id: string, stops: Array<[number, string, number]>, cx = 0.5, cy = 0.5, r = 0.5): string {
        return `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">`
            + stops.map(([o, c, op]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}" />`).join("")
            + `</radialGradient>`;
    }

    /**
     * Point on a circle of radius `r` lying in the XY plane, rotated about X, Y,
     * then Z and projected with mild perspective. `depth` is 0 at the far side,
     * 1 nearest the viewer — used for opacity and size cues.
     */
    point3d(cx: number, cy: number, r: number, a: number, [rx, ry, rz]: Rot): { x: number; y: number; depth: number } {
        let x = Math.cos(a) * r;
        let y = Math.sin(a) * r;
        let z = 0;
        [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
        [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
        [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
        const scale = this.perspective / (this.perspective - z);
        return { x: this.r(cx + x * scale), y: this.r(cy + y * scale), depth: this.r((z / r + 1) / 2) };
    }

    /** Arc of a 3D ring, split into short pieces so each can be shaded by depth. */
    arc3d(cx: number, cy: number, r: number, a0: number, a1: number, rot: Rot, color: string, opacity: number, width: number): string {
        const pieces = Math.max(2, Math.ceil(((a1 - a0) / TAU) * 36));
        let out = "";
        let prev = this.point3d(cx, cy, r, a0, rot);
        for (let k = 1; k <= pieces; k++) {
            const p = this.point3d(cx, cy, r, a0 + ((a1 - a0) * k) / pieces, rot);
            const d = (prev.depth + p.depth) / 2;
            out += `<line x1="${prev.x}" y1="${prev.y}" x2="${p.x}" y2="${p.y}" stroke="${color}" stroke-opacity="${this.r(opacity * (0.3 + 0.7 * d))}" stroke-width="${this.r(width * (0.6 + 0.6 * d))}" stroke-linecap="round" />`;
            prev = p;
        }
        return out;
    }

    /** Smoothly interpolated [core, rim] colours from the cycling palette at time `t`. */
    cycleColors(t: number): [string, string] {
        const pos = ((((t % CYCLE_MS) + CYCLE_MS) % CYCLE_MS) / CYCLE_MS) * CYCLE_PALETTE.length;
        const i = Math.floor(pos);
        const f = pos - i;
        const ease = f * f * (3 - 2 * f);
        const [a, b] = [CYCLE_PALETTE[i], CYCLE_PALETTE[(i + 1) % CYCLE_PALETTE.length]];
        return [this.mix(a[0], b[0], ease), this.mix(a[1], b[1], ease)];
    }

    /** Second colour half a palette step ahead, for contrast against `cycleColors`. */
    cycleAccent(t: number): string {
        return this.cycleColors(t + CYCLE_MS / CYCLE_PALETTE.length / 2)[0];
    }

    mix(a: string, b: string, f: number): string {
        const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
        const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
        return `#${pa.map((v, i) => Math.round(v + (pb[i] - v) * f).toString(16).padStart(2, "0")).join("")}`;
    }

    /** Stable pseudo-random in [0, 1): the same inputs always give the same value. */
    rand(seed: number, salt = 0): number {
        const x = Math.sin(seed * 127.1 + salt * 311.7) * 43758.5453;
        return x - Math.floor(x);
    }

    /** Stable hash of a string to [0, 1), for placing things by id. */
    hash(value: string): number {
        let h = 2166136261;
        for (let i = 0; i < value.length; i++) {
            h ^= value.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0) / 4294967296;
    }

    r(n: number): number {
        return Math.round(n * 10) / 10;
    }

    truncate(value: string, max: number): string {
        return value.length > max ? `${value.slice(0, max - 1)}…` : value;
    }

    escape(value: string): string {
        return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
}
