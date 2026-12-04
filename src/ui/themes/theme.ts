import { TileData } from "./kit";

export interface Theme {
    /** Full SVG body for the tile, background included. */
    render(data: TileData, size: number): string;
    /**
     * Repaint every Nth animation frame (one frame = ORB_FRAME_MS), or null to
     * repaint only on Rex events and flash beats.
     */
    frameEvery(data: TileData): number | null;
}
