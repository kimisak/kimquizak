'use client';

import { useSyncExternalStore } from "react";

const LIVE_MODE_KEY = "kimquizak_live_mode";
const listeners = new Set<() => void>();
let currentMode: boolean | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function readMode() {
  if (currentMode !== undefined) return currentMode;
  try {
    return window.sessionStorage.getItem(LIVE_MODE_KEY) === "on";
  } catch {
    return false;
  }
}

function toggleMode() {
  currentMode = !readMode();
  try {
    window.sessionStorage.setItem(LIVE_MODE_KEY, currentMode ? "on" : "off");
  } catch { /* Still apply the change for the current page session. */ }
  listeners.forEach(listener => listener());
}

export function useLiveMode() {
  return [useSyncExternalStore(subscribe, readMode, () => false), toggleMode] as const;
}
