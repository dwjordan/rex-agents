import streamDeck, {
    action,
    DidReceiveSettingsEvent,
    KeyDownEvent,
    SingletonAction,
    WillAppearEvent,
    WillDisappearEvent,
} from "@elgato/streamdeck";
import { RexAgent, RexMonitor, Snapshot } from "../services/rex-monitor";
import { Blip, TileData, TileLevel, TileRenderer } from "../ui/tile-renderer";

type Settings = {
    /** "all" (coding agents), "any" (every program reporting a status), or a provider such as "claude". */
    provider?: string;
    /** Rex session label to watch (case-insensitive); blank watches every session. */
    session?: string;
    /** Count finished-but-unseen agents, not just blocked ones. */
    includeDone?: boolean;
    flash?: boolean;
    /** Visual theme: jarvis, galaxy, radar, reactor, flux, sid or classic. */
    theme?: string;
};

type Tile = {
    action: { setImage(image: string): Promise<void>; showAlert(): Promise<void> };
    settings: Settings;
    waiting: RexAgent[];
    lastFocused?: string;
    /** Last frame's data, so the orb animation can repaint without re-filtering agents. */
    last?: TileData;
};

const FLASH_MS = 700;
/** ~12 fps: smooth enough for animated themes without flooding the Stream Deck socket.
 * Each theme paints every Nth of these frames for its current state. */
const ORB_FRAME_MS = 80;

const PROVIDER_LABELS: Record<string, string> = {
    all: "Agents",
    any: "Rex",
    claude: "Claude",
    codex: "Codex",
    cursor: "Cursor",
};

@action({ UUID: "com.dwjordan.rex-agents.waiting" })
export class AgentsAction extends SingletonAction<Settings> {
    private readonly monitor = RexMonitor.getInstance();
    private readonly renderer = new TileRenderer();
    private tiles = new Map<string, Tile>();
    private unsubscribe: (() => void) | null = null;
    private flashTimer: NodeJS.Timeout | null = null;
    private flashOn = false;
    private orbTimer: NodeJS.Timeout | null = null;
    private frame = 0;

    override async onWillAppear(ev: WillAppearEvent<Settings>): Promise<void> {
        this.tiles.set(ev.action.id, { action: ev.action as any, settings: ev.payload.settings ?? {}, waiting: [] });
        if (!this.unsubscribe) {
            this.unsubscribe = this.monitor.subscribe((snapshot) => this.drawAll(snapshot));
        } else if (this.monitor.latest) {
            await this.draw(ev.action.id, this.monitor.latest);
        }
    }

    override async onWillDisappear(ev: WillDisappearEvent<Settings>): Promise<void> {
        this.tiles.delete(ev.action.id);
        if (this.tiles.size === 0) {
            this.unsubscribe?.();
            this.unsubscribe = null;
            this.setFlashing(false);
            this.setAnimating(false);
        }
    }

    override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<Settings>): Promise<void> {
        const tile = this.tiles.get(ev.action.id);
        if (!tile) return;
        tile.settings = ev.payload.settings ?? {};
        // drawAll, not draw: a theme change can start or stop the animation timer.
        if (this.monitor.latest) await this.drawAll(this.monitor.latest);
    }

    /**
     * Jump to the agent that has waited longest. Repeated presses cycle through
     * the rest, since a blocked agent stays blocked until it is answered.
     */
    override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
        const tile = this.tiles.get(ev.action.id);
        if (!tile) return;
        if (tile.waiting.length === 0) {
            this.monitor.poll();
            return;
        }

        const lastIndex = tile.waiting.findIndex((a) => a.key === tile.lastFocused);
        const target = tile.waiting[(lastIndex + 1) % tile.waiting.length];
        tile.lastFocused = target.key;

        try {
            await this.monitor.focus(target);
        } catch (err) {
            streamDeck.logger.error(`[rex-agents] focus ${target.key} failed: ${err}`);
            await ev.action.showAlert();
        }
    }

    private async drawAll(snapshot: Snapshot): Promise<void> {
        await Promise.all([...this.tiles.keys()].map((id) => this.draw(id, snapshot)));
        const anyWaiting = [...this.tiles.values()].some((t) => t.settings.flash !== false && t.waiting.length > 0);
        this.setFlashing(anyWaiting);
        this.setAnimating([...this.tiles.values()].some((t) => this.frameEvery(t) != null));
    }

    private async draw(id: string, snapshot: Snapshot): Promise<void> {
        const tile = this.tiles.get(id);
        if (!tile) return;
        const provider = tile.settings.provider ?? "all";
        const label = PROVIDER_LABELS[provider] ?? provider;

        if (!snapshot.ok) {
            tile.waiting = [];
            await this.paint(tile, { level: "offline", label, waiting: 0, working: 0, flashOn: false });
            return;
        }

        const includeDone = tile.settings.includeDone !== false;
        const session = tile.settings.session?.trim().toLowerCase();
        const mine = snapshot.agents.filter(
            (a) =>
                (provider === "any" || (provider === "all" ? a.isAgent : a.provider === provider)) &&
                (!session || a.sessionLabel.toLowerCase() === session),
        );
        tile.waiting = mine
            .filter((a) => a.status === "blocked" || (includeDone && a.status === "done"))
            .sort((a, b) => rank(a) - rank(b) || a.since - b.since);

        const level: TileLevel = tile.waiting.some((a) => a.status === "blocked")
            ? "blocked"
            : tile.waiting.length > 0
              ? "done"
              : "quiet";

        const lastIndex = tile.waiting.findIndex((a) => a.key === tile.lastFocused);
        const next = tile.waiting[(lastIndex + 1) % Math.max(tile.waiting.length, 1)];

        await this.paint(tile, {
            level,
            label,
            waiting: tile.waiting.length,
            working: mine.filter((a) => a.status === "working").length,
            workspace: next?.sessionLabel,
            moreWorkspaces: Math.max(new Set(tile.waiting.map((a) => a.sessionLabel)).size - 1, 0),
            flashOn: tile.settings.flash !== false && this.flashOn,
            blips: mine.map(toBlip).filter((b): b is Blip => b != null),
        });
    }

    private async paint(tile: Tile, data: TileData): Promise<void> {
        tile.last = data;
        const svg = this.renderer.render({ ...data, time: Date.now() }, tile.settings.theme);
        await tile.action.setImage(`data:image/svg+xml;charset=utf8,${encodeURIComponent(svg)}`);
    }

    /** Runs only while some tile is showing working agents; idle tiles cost nothing. */
    private setAnimating(on: boolean): void {
        if (on && !this.orbTimer) {
            this.orbTimer = setInterval(() => {
                this.frame++;
                for (const tile of this.tiles.values()) {
                    const every = this.frameEvery(tile);
                    if (every == null || this.frame % every !== 0) continue;
                    void this.paint(tile, tile.last!);
                }
            }, ORB_FRAME_MS);
        } else if (!on && this.orbTimer) {
            clearInterval(this.orbTimer);
            this.orbTimer = null;
        }
    }

    private frameEvery(tile: Tile): number | null {
        return tile.last ? this.renderer.frameEvery(tile.last, tile.settings.theme) : null;
    }

    private setFlashing(on: boolean): void {
        if (on && !this.flashTimer) {
            this.flashTimer = setInterval(() => {
                this.flashOn = !this.flashOn;
                if (this.monitor.latest) void this.drawAll(this.monitor.latest);
            }, FLASH_MS);
        } else if (!on && this.flashTimer) {
            clearInterval(this.flashTimer);
            this.flashTimer = null;
            this.flashOn = false;
        }
    }
}

function toBlip(agent: RexAgent): Blip | null {
    const status = agent.status;
    if (status !== "working" && status !== "blocked" && status !== "done") return null;
    return { id: agent.key, status, workspace: agent.sessionLabel };
}

/** Blocked agents are waiting on a decision, so they jump the queue. */
function rank(agent: RexAgent): number {
    return agent.status === "blocked" ? 0 : 1;
}
