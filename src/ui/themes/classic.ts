import { COLORS, isWaiting, Kit, TileData } from "./kit";
import { Theme } from "./theme";

/** The original flat tile: no animation, a solid border that flashes. */
export class ClassicTheme implements Theme {
    private readonly k = new Kit();

    frameEvery(): number | null {
        return null;
    }

    render(data: TileData, size: number): string {
        const k = this.k;
        const cx = size / 2;
        if (data.level === "offline") return k.offline(data, size);

        const waiting = isWaiting(data);
        const { accent, tint } = k.accentFor(data);
        let body = k.background(size, waiting && data.flashOn ? tint : COLORS.background);
        if (waiting) {
            const sw = data.flashOn ? 8 : 3;
            body += `<rect x="${sw / 2}" y="${sw / 2}" width="${size - sw}" height="${size - sw}" fill="none" stroke="${accent}" stroke-width="${sw}" />`;
        }

        body += k.text(data.label.toUpperCase(), cx, 28, 14, COLORS.label, 600, 1.5);

        if (waiting) {
            // The workspace is the headline: it says where to go, the count is secondary.
            body += k.text(String(data.waiting), cx, 76, 44, accent, 800);
            body += k.text(k.truncate(data.workspace ?? data.level, 12), cx, 108, 21, COLORS.text, 700);
            const status = data.moreWorkspaces ? `${data.level} · +${data.moreWorkspaces} more` : data.level;
            body += k.text(status, cx, 130, 14, accent, 600);
            return body;
        }

        body += k.text("0", cx, 92, 58, COLORS.dim, 800);
        const caption = data.working > 0 ? `${data.working} working` : "all quiet";
        body += k.text(caption, cx, 124, 17, data.working > 0 ? COLORS.working : COLORS.label, 500);
        return body;
    }
}
