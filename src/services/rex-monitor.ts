import streamDeck from "@elgato/streamdeck";
import { ChildProcess, execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Stream Deck launches plugins without the login shell's PATH, so resolve rex explicitly. */
const REX_CANDIDATES = [
    path.join(os.homedir(), "Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"),
    "/opt/homebrew/bin/rex",
    "/usr/local/bin/rex",
    path.join(os.homedir(), ".local/bin/rex"),
];

/** Shipped beside bin/plugin.js; runs inside Rex and prints a JSON snapshot per change. */
const WATCH_SCRIPT = fileURLToPath(new URL("../lua/watch.lua", import.meta.url));

const RESTART_MIN_MS = 1000;
const RESTART_MAX_MS = 30000;
const EXEC_TIMEOUT_MS = 5000;
/** How often to ask Rex.app what's on screen while a finished agent is unseen. */
const SEEN_CHECK_MS = 2000;

export type AgentStatus = "idle" | "working" | "blocked" | "done";

/** One program-status record as Rex reports it (OSC 7501). */
interface StatusRecord {
    id?: string;
    state: "idle" | "working" | "blocked" | "done" | "error";
    app?: string;
    effective_app?: string;
    kind?: string;
    msg?: string;
    title?: string;
    updated_at?: string;
}

/** One terminal pane with a program status, as watch.lua prints it. */
interface RawPane {
    session_id: string;
    session_label?: string;
    window_id: string;
    window_label?: string;
    block_id: string;
    block_label?: string;
    focused?: boolean;
    pwd?: string;
    records: StatusRecord[] | Record<string, never>;
}

export interface RexAgent {
    /** The pane's block ID, unique on the server. */
    key: string;
    /** The program's app id, e.g. "claude-code". */
    app: string;
    /** Normalised for the Provider filter: "claude", "codex", "cursor", or the app id. */
    provider: string;
    /** Whether the app looks like a coding agent rather than, say, a build tool. */
    isAgent: boolean;
    status: AgentStatus;
    /** For blocked agents: permission, question or auth. */
    kind?: string;
    msg?: string;
    sessionId: string;
    sessionLabel: string;
    windowId: string;
    cwd?: string;
    /** The focused pane of its session's active tab, i.e. what the session shows. */
    focused: boolean;
    /** When the status last changed (ms), for longest-waiting-first ordering. */
    since: number;
}

export type Snapshot = { ok: true; agents: RexAgent[] } | { ok: false; error: string };

type Listener = (snapshot: Snapshot) => void;

const AGENT_APP = /claude|codex|cursor|gemini|opencode|amp|aider|goose|copilot|crush|agent/i;

/**
 * Every tile's shared view of Rex. Runs watch.lua in a long-lived `rex do --all`,
 * which hears every session, and keeps track of which finished agents you've seen.
 */
export class RexMonitor {
    private static instance: RexMonitor | null = null;

    static getInstance(): RexMonitor {
        return (this.instance ??= new RexMonitor());
    }

    private listeners = new Set<Listener>();
    private last: Snapshot | null = null;
    /** Latest panes as the watcher reported them, before seen-filtering. */
    private panes: RexAgent[] = [];
    private watcherOk = false;
    private watcherError = "starting";

    private child: ChildProcess | null = null;
    private running = false;
    private restartTimer: NodeJS.Timeout | null = null;
    private restartDelay = RESTART_MIN_MS;
    private rexPath: string | null = null;

    /**
     * A `done` record stays until the user types in its pane, even after they've
     * looked at it. Remember which ones were seen, by the record's timestamp, so a
     * later finish in the same pane counts again.
     */
    private seen = new Map<string, number>();
    private seenTimer: NodeJS.Timeout | null = null;
    private seenInFlight = false;
    private seenWarned = false;

    get latest(): Snapshot | null {
        return this.last;
    }

    subscribe(listener: Listener): () => void {
        this.listeners.add(listener);
        if (this.last) listener(this.last);
        if (this.listeners.size === 1) this.start();
        return () => {
            this.listeners.delete(listener);
            if (this.listeners.size === 0) this.stop();
        };
    }

    /** Re-check what's on screen now, e.g. on a key press with nothing waiting. */
    poll(): void {
        void this.checkSeen();
    }

    /**
     * Select the agent's pane in its session, then have Rex.app show that session
     * and come to the front.
     * The `show` AppleScript command needs no Remote Control setting, but macOS asks
     * once for permission to let Stream Deck control Rex.
     */
    async focus(agent: RexAgent): Promise<void> {
        await this.rex(["focus", agent.key, "-s", agent.sessionId]);
        // `show` switches Rex to the session but doesn't raise the app when another
        // app is frontmost, despite its dictionary entry, so activate explicitly.
        const script = `tell application "Rex"
    show (first session whose id ends with "/${agent.sessionId}")
    activate
end tell`;
        await exec("/usr/bin/osascript", ["-e", script]);
        this.markSeen(agent);
    }

    private start(): void {
        if (this.running) return;
        this.running = true;
        this.spawnWatcher();
    }

    private stop(): void {
        this.running = false;
        if (this.restartTimer) clearTimeout(this.restartTimer);
        this.restartTimer = null;
        this.setSeenTimer(false);
        const child = this.child;
        this.child = null;
        child?.kill();
        this.last = null;
        this.panes = [];
    }

    private spawnWatcher(): void {
        const rexPath = this.findRex();
        if (!rexPath) {
            this.watcherFailed("rex not found");
            return;
        }

        // --autostart=false: when Rex isn't running, report offline rather than start a server.
        const child = spawn(rexPath, ["--autostart=false", "do", WATCH_SCRIPT, "--all"], {
            stdio: ["ignore", "pipe", "pipe"],
        });
        this.child = child;
        let buffer = "";
        let stderr = "";

        child.stdout!.setEncoding("utf8");
        child.stdout!.on("data", (chunk: string) => {
            buffer += chunk;
            let nl: number;
            while ((nl = buffer.indexOf("\n")) >= 0) {
                const line = buffer.slice(0, nl).trim();
                buffer = buffer.slice(nl + 1);
                if (line.startsWith("{")) this.onLine(line);
            }
        });
        child.stderr!.setEncoding("utf8");
        child.stderr!.on("data", (chunk: string) => {
            stderr = (stderr + chunk).slice(-2000);
        });
        child.on("error", (err) => streamDeck.logger.warn(`[rex-agents] watcher error: ${err.message}`));
        child.on("exit", (code, signal) => {
            if (this.child !== child) return;
            this.child = null;
            const detail = stderr.trim().split("\n").pop() || `exit ${code ?? signal}`;
            this.watcherFailed(detail);
        });
    }

    private watcherFailed(reason: string): void {
        if (!this.running) return;
        if (this.watcherOk || this.last === null) {
            streamDeck.logger.warn(`[rex-agents] Rex unavailable: ${reason}; retrying in ${this.restartDelay}ms`);
        }
        this.watcherOk = false;
        this.watcherError = reason;
        this.panes = [];
        this.publish();
        this.restartTimer = setTimeout(() => {
            this.restartTimer = null;
            if (this.running) this.spawnWatcher();
        }, this.restartDelay);
        this.restartDelay = Math.min(this.restartDelay * 2, RESTART_MAX_MS);
    }

    private onLine(line: string): void {
        let message: { type?: string; agents?: RawPane[] | Record<string, never>; error?: string };
        try {
            message = JSON.parse(line);
        } catch {
            return;
        }
        if (message.type === "error") {
            streamDeck.logger.warn(`[rex-agents] watcher: ${message.error}`);
            return;
        }
        if (message.type !== "snapshot") return;

        // Lua encodes an empty table as {}, so an empty list may not be an array.
        const raw = Array.isArray(message.agents) ? message.agents : [];
        if (!this.watcherOk) streamDeck.logger.info(`[rex-agents] watching Rex (${raw.length} panes with a status)`);
        this.watcherOk = true;
        this.restartDelay = RESTART_MIN_MS;
        this.panes = raw.map(toAgent).filter((a): a is RexAgent => a != null);

        // Forget seen marks for panes that are gone or no longer done.
        const done = new Set(this.panes.filter((a) => a.status === "done").map((a) => a.key));
        for (const key of this.seen.keys()) if (!done.has(key)) this.seen.delete(key);

        this.publish();
        void this.checkSeen();
    }

    /** Hide finished agents already seen, and start or stop watching the screen. */
    private publish(): void {
        if (!this.running) return;
        let snapshot: Snapshot;
        if (this.watcherOk) {
            const agents = this.panes.map((a) =>
                a.status === "done" && this.seen.get(a.key) === a.since ? { ...a, status: "idle" as const } : a,
            );
            snapshot = { ok: true, agents };
            this.setSeenTimer(agents.some((a) => a.status === "done"));
        } else {
            snapshot = { ok: false, error: this.watcherError };
            this.setSeenTimer(false);
        }
        this.last = snapshot;
        for (const listener of this.listeners) listener(snapshot);
    }

    private markSeen(agent: RexAgent): void {
        const pane = this.panes.find((a) => a.key === agent.key);
        if (pane?.status !== "done" || this.seen.get(pane.key) === pane.since) return;
        this.seen.set(pane.key, pane.since);
        this.publish();
    }

    private setSeenTimer(on: boolean): void {
        if (on && !this.seenTimer) {
            this.seenTimer = setInterval(() => void this.checkSeen(), SEEN_CHECK_MS);
        } else if (!on && this.seenTimer) {
            clearInterval(this.seenTimer);
            this.seenTimer = null;
        }
    }

    /**
     * A finished agent counts as seen once Rex.app is in front showing its session
     * with its pane focused, as herdr's "done" clears once you've looked.
     */
    private async checkSeen(): Promise<void> {
        const unseen = this.panes.filter((a) => a.status === "done" && a.focused && this.seen.get(a.key) !== a.since);
        if (unseen.length === 0 || this.seenInFlight) return;
        this.seenInFlight = true;
        try {
            const onScreen = await currentRexSession();
            for (const agent of unseen) {
                if (agent.sessionId === onScreen) this.markSeen(agent);
            }
        } catch (err) {
            if (!this.seenWarned) {
                this.seenWarned = true;
                streamDeck.logger.warn(`[rex-agents] can't read Rex.app's current session (Automation permission?): ${err}`);
            }
        } finally {
            this.seenInFlight = false;
        }
    }

    private findRex(): string | null {
        if (this.rexPath && fs.existsSync(this.rexPath)) return this.rexPath;
        this.rexPath = REX_CANDIDATES.find((p) => fs.existsSync(p)) ?? null;
        return this.rexPath;
    }

    private rex(args: string[]): Promise<string> {
        const rexPath = this.findRex();
        if (!rexPath) return Promise.reject(new Error("rex not found"));
        return exec(rexPath, ["--autostart=false", ...args]);
    }
}

/**
 * The bare session ID Rex.app shows while it's frontmost, or "" otherwise.
 * Checks `is running` first so asking never launches Rex.
 */
async function currentRexSession(): Promise<string> {
    const script = `
if application "Rex" is running then
    tell application "Rex"
        if frontmost then
            set s to current session
            if s is not missing value then return id of s
        end if
    end tell
end if
return ""`;
    const out = (await exec("/usr/bin/osascript", ["-e", script])).trim();
    // AppleScript IDs are "<host id>/session:…"; the server's are the part after the slash.
    return out.slice(out.lastIndexOf("/") + 1);
}

function toAgent(pane: RawPane): RexAgent | null {
    const records = Array.isArray(pane.records) ? pane.records : [];
    const root = records.find((r) => !r.id) ?? records[0];
    if (!root) return null;

    // Child records (Claude's background tasks, say) don't change the pane's state,
    // except that any of them being blocked means the user is needed.
    const blocked = records.find((r) => r.state === "blocked");
    const record = blocked ?? root;
    const status: AgentStatus = record.state === "error" ? "done" : record.state;

    const app = root.effective_app ?? root.app ?? record.effective_app ?? record.app ?? "unknown";
    const cwd = pane.pwd ? pathFromFileUrl(pane.pwd) : undefined;
    return {
        key: pane.block_id,
        app,
        provider: providerOf(app),
        isAgent: AGENT_APP.test(app),
        status,
        kind: blocked?.kind,
        msg: record.msg,
        sessionId: pane.session_id,
        sessionLabel: pane.session_label || (cwd ? path.basename(cwd) : app),
        windowId: pane.window_id,
        cwd,
        focused: pane.focused === true,
        since: Date.parse(record.updated_at ?? "") || 0,
    };
}

function providerOf(app: string): string {
    const lower = app.toLowerCase();
    if (lower.startsWith("claude")) return "claude";
    if (lower.includes("codex")) return "codex";
    if (lower.includes("cursor")) return "cursor";
    return lower;
}

function pathFromFileUrl(pwd: string): string | undefined {
    try {
        return decodeURIComponent(new URL(pwd).pathname);
    } catch {
        return undefined;
    }
}

function exec(file: string, args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
        execFile(file, args, { timeout: EXEC_TIMEOUT_MS }, (err, stdout, stderr) => {
            if (err) reject(new Error(String(stderr).trim() || err.message));
            else resolve(stdout);
        });
    });
}
