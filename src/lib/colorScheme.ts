/**
 * Two-state color-scheme override (modern-web-guidance "dark-mode-toggle"): system by default; a stored
 * override only when the user picks the opposite of the system preference. The override lives in
 * localStorage and in <meta name="color-scheme">, which CSS maps to the `color-scheme` property.
 */
import { useSyncExternalStore } from 'react';
import type { ColorScheme } from '@/config/palette';

const STORAGE_KEY = 'color-scheme';
const listeners = new Set<() => void>();

function systemScheme(): ColorScheme {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function readOverride(): ColorScheme | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function applyMeta(override: ColorScheme | null) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = override ?? 'light dark';
}

let override: ColorScheme | null = typeof window !== 'undefined' ? readOverride() : null;

function emit() {
  for (const l of listeners) l();
}

if (typeof window !== 'undefined') {
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', emit);
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    override = readOverride();
    applyMeta(override);
    emit();
  });
}

export function renderedScheme(): ColorScheme {
  return override ?? systemScheme();
}

/** Flip to the opposite of what is shown; drop the override when that equals the system preference. */
export function toggleColorScheme(): void {
  const target: ColorScheme = renderedScheme() === 'dark' ? 'light' : 'dark';
  override = target === systemScheme() ? null : target;
  try {
    if (override) localStorage.setItem(STORAGE_KEY, override);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: the scheme still applies for this page view.
  }
  applyMeta(override);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The scheme currently rendered (override or system), reactive to both. */
export function useColorScheme(): ColorScheme {
  return useSyncExternalStore(subscribe, renderedScheme, () => 'light');
}
