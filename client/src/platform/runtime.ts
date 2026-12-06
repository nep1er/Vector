import type { User } from '../types';

interface DesktopPlatform {
  readonly restoredUser: User | null;
  token: string | null;
  persistSession(token: string, user: User): Promise<void>;
  clearSession(): Promise<void>;
  request<T>(method: string, path: string, token: string | null, execute: () => Promise<T>): Promise<T>;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  saveDownload(blob: Blob, fileName: string): Promise<void>;
  readPreference(name: string): string | null;
  writePreference(name: string, value: string): void;
}

export let desktopPlatform: DesktopPlatform | null = null;

export function installDesktopPlatform(platform: DesktopPlatform): void {
  desktopPlatform = platform;
}

export function readPreference(name: string): string | null {
  return desktopPlatform ? desktopPlatform.readPreference(name) : localStorage.getItem(name);
}

export function writePreference(name: string, value: string): void {
  if (desktopPlatform) desktopPlatform.writePreference(name, value);
  else localStorage.setItem(name, value);
}
