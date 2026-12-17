import type { Look } from "./look.ts";

/** Saved settings outside the appearance document that matter for a report (bridge.ts `Ui`). */
export interface UiFacts {
  material: string;
  motion: string;
  tileSize: string;
}

/**
 * Settings for «Informar de un problema» (plan R3). A list of allowed fields, never a copy of the document: no paths,
 * no names of apps, containers or profiles, no colours chosen by the person. Only what helps to reproduce a fault.
 */
export function settingsSummary(look: Look, ui: UiFacts) {
  const t = look.taskbar;
  return {
    estilo: {
      preset: look.preset,
      glass: look.glass,
      theme: look.theme,
      motion: look.motion,
      menus: look.menus,
      material: ui.material,
      motionSetting: ui.motion,
      tileSize: ui.tileSize,
      opacity: look.opacity,
      intensity: look.intensity,
      reflections: look.reflections,
      shadow: look.shadow,
      radius: look.radius,
      ownAccent: look.accent !== null,
      iconSize: look.iconSize,
      density: look.density,
      labels: look.labels,
      header: look.header,
    },
    contenedores: {
      count: Object.keys(look.containers).length,
      sizing: look.sizing,
      frame: look.frame,
      profiles: look.profiles.length,
    },
    nexdock: {
      mode: t.mode,
      shape: t.shape,
      layout: t.layout,
      position: t.position,
      height: t.height,
      width: t.width,
      icon: t.icon,
      modules: t.modules.map((m) => ({ id: m.id, enabled: m.enabled, variant: m.variant })),
      startAction: t.startAction,
      mediaArt: t.mediaArt,
      waves: t.waves,
      playerPlace: t.playerPlace,
      playerPull: t.playerPull,
      widgetKind: t.widgetKind,
      lyrics: t.lyrics,
      lyricsSource: t.lyricsSource,
      lyricsFolderChosen: t.lyricsFolder !== null,
      pointer: t.pointer,
      grouping: t.grouping,
      fullscreen: t.fullscreen,
      overlap: t.overlap,
      reserve: t.reserve,
      pinnedApps: t.pinned.length,
    },
  };
}
