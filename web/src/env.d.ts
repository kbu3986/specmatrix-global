/// <reference path="../.astro/types.d.ts" />

interface Window {
  smTrack?: (name: string, params?: Record<string, unknown>) => void;
  gtag?: (...args: unknown[]) => void;
  dataLayer?: unknown[];
  clarity?: (...args: unknown[]) => void;
}
