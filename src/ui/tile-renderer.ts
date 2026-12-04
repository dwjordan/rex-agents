import { Kit, TileData } from "./themes/kit";
import { themeFor } from "./themes";

export type { Blip, TileData, TileLevel } from "./themes/kit";

export class TileRenderer {
    private readonly kit = new Kit();

    render(data: TileData, theme?: string, size = 144): string {
        return this.kit.svg(size, themeFor(theme).render(data, size));
    }

    /** Animation cadence for this tile's current state, or null when it's static. */
    frameEvery(data: TileData, theme?: string): number | null {
        return themeFor(theme).frameEvery(data);
    }
}
