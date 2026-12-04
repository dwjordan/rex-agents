import { ClassicTheme } from "./classic";
import { FluxTheme } from "./flux";
import { GalaxyTheme } from "./galaxy";
import { JarvisTheme } from "./jarvis";
import { RadarTheme } from "./radar";
import { ReactorTheme } from "./reactor";
import { SidTheme } from "./sid";
import { Theme } from "./theme";

export const THEMES = {
    jarvis: new JarvisTheme(),
    galaxy: new GalaxyTheme(),
    radar: new RadarTheme(),
    reactor: new ReactorTheme(),
    flux: new FluxTheme(),
    sid: new SidTheme(),
    classic: new ClassicTheme(),
} satisfies Record<string, Theme>;

export type ThemeId = keyof typeof THEMES;

export const DEFAULT_THEME: ThemeId = "jarvis";

export function themeFor(id: string | undefined): Theme {
    return THEMES[(id ?? DEFAULT_THEME) as ThemeId] ?? THEMES[DEFAULT_THEME];
}
