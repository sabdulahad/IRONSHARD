import type { InputMode, PlatformKind } from './types.ts';

export interface PlatformProbe {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  hasTouchEvent: boolean;
  userAgentDataMobile: boolean;
  coarsePointer: boolean;
  anyCoarsePointer: boolean;
  hoverNone: boolean;
  innerWidth: number;
  innerHeight: number;
}

const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet|Silk|Kindle/i;

export function isMobileProbe(probe: PlatformProbe): boolean {
  if (probe.userAgentDataMobile) return true;
  if (MOBILE_UA_RE.test(probe.userAgent)) return true;
  // iPadOS Safari requests MacIntel desktop UA while exposing multi-touch
  if (probe.platform === 'MacIntel' && probe.maxTouchPoints > 1) return true;
  // Touch device whose primary pointer is coarse with no hover (phones/tablets even in "Desktop site" mode)
  if ((probe.coarsePointer || probe.anyCoarsePointer) && probe.hoverNone) return true;
  // Fallback: touch capability on typical phone/tablet viewport dimensions
  const hasTouch = probe.maxTouchPoints > 0 || probe.hasTouchEvent || probe.coarsePointer;
  if (hasTouch && (probe.innerWidth < 1280 || probe.innerHeight < 820)) return true;
  return false;
}

export function detectPlatformFromProbe(probe: PlatformProbe): {
  isMobile: boolean;
  platform: PlatformKind;
  inputMode: InputMode;
} {
  const mobile = isMobileProbe(probe);
  return mobile
    ? { isMobile: true, platform: 'mobile', inputMode: 'touch' }
    : { isMobile: false, platform: 'pc', inputMode: 'keyboard-mouse' };
}

export function readBrowserPlatformProbe(): PlatformProbe | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return null;
  }
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  return {
    userAgent: nav.userAgent ?? '',
    platform: nav.platform ?? '',
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    hasTouchEvent: 'ontouchstart' in window,
    userAgentDataMobile: nav.userAgentData?.mobile === true,
    coarsePointer: window.matchMedia?.('(pointer: coarse)').matches === true,
    anyCoarsePointer: window.matchMedia?.('(any-pointer: coarse)').matches === true,
    hoverNone: window.matchMedia?.('(hover: none)').matches === true,
    innerWidth: window.innerWidth || 0,
    innerHeight: window.innerHeight || 0,
  };
}

export function detectBrowserPlatform(): {
  isMobile: boolean;
  platform: PlatformKind;
  inputMode: InputMode;
} {
  const probe = readBrowserPlatformProbe();
  if (!probe) {
    return { isMobile: false, platform: 'pc', inputMode: 'keyboard-mouse' };
  }
  return detectPlatformFromProbe(probe);
}
