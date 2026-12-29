"use client";

import { useEffect, useRef } from "react";
import { SensoryUIProvider, useSensoryUI } from "@/components/ui/sensory-ui/config/provider";
import { useUserSettings } from "@/lib/local-store";
import type { SoundCategory, SoundRole } from "@/components/ui/sensory-ui/config/sound-roles";

const CATEGORIES: Record<SoundCategory, boolean> = {
  interaction: true,
  overlay: true,
  navigation: true,
  notification: true,
  hero: true,
};

/**
 * Plays one short confirmation note the moment the user switches sounds on,
 * so enabling the setting is not silent. Rendered inside the provider so the
 * sound context already reflects the new config.
 */
let activePlayer: ((role: SoundRole) => void) | null = null;

/**
 * Trigger a cue outside React event props without threading a hook through
 * every component (used by raw custom buttons in screens). Routes through the
 * provider so the sound setting, mute and reduced-motion rules still apply.
 */
export function playUiSound(role: SoundRole): void {
  activePlayer?.(role);
}

/** Keeps `playUiSound` pointed at the provider's current playback function. */
function SoundPlayerBridge({ children }: { children: React.ReactNode }) {
  const { playSound } = useSensoryUI();
  useEffect(() => {
    activePlayer = (role) => {
      void playSound(role);
    };
    return () => {
      activePlayer = null;
    };
  }, [playSound]);
  return <>{children}</>;
}

function SoundEnabledChime({ enabled }: { enabled: boolean }) {
  const { playSound } = useSensoryUI();
  const wasEnabled = useRef(enabled);
  useEffect(() => {
    if (enabled && !wasEnabled.current) void playSound("interaction.confirm");
    wasEnabled.current = enabled;
  }, [enabled, playSound]);
  return null;
}

/**
 * Wraps the app with sensory-ui's Web Audio sound layer. The existing
 * "Interface sounds" setting is the master switch (off by default), the
 * "Motion" setting maps to sensory-ui's reduced-motion handling, and the
 * "soft" pack matches the app's warm, understated study-desk identity.
 */
export function SensoryProvider({ children }: { children: React.ReactNode }) {
  const settings = useUserSettings();
  const reducedMotion: "inherit" | "force-off" | "force-on" =
    settings.motion === "reduced" ? "force-off" : settings.motion === "full" ? "force-on" : "inherit";
  const enabled = settings.sound;

  return (
    <SensoryUIProvider
      config={{
        enabled,
        volume: 0.42,
        theme: "soft",
        categories: CATEGORIES,
        reducedMotion,
      }}
    >
      <SoundEnabledChime enabled={enabled} />
      <SoundPlayerBridge>{children}</SoundPlayerBridge>
    </SensoryUIProvider>
  );
}
