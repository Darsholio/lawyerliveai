// Lawyer_live_ai_sync/syncConfig.ts

import { clearPlatformCache } from './localCacheManager';

export type SyncInterval = 'realtime' | 'weekly' | 'monthly' | 'yearly';

export interface PageCacheRule {
  id: string;
  name: string;      
  path: string;      
  cached: boolean;   
}

export interface SyncSettings {
  interval: SyncInterval;
  lastSyncedAt: number;
  platformVersion: string;
  pagesRules: PageCacheRule[];
  customExcludedKeywords: string[];
}

export const SYNC_STORAGE_KEY = 'lawyer_live_ai_sync_settings';
export const LOCAL_CACHE_PREFIX = 'lawyer_live_cache_';
const CACHE_KEY = 'lawyer_live_ai_dictionary';

export const BASE_FINANCIAL_KEYWORDS = [
  'payment', 'payments', 'pay', 'wallet', 'salary', 'withdrawal', 'fee', 'price', 'invoice', 'credit'
];

export const getSyncSettings = (): SyncSettings => {
  if (typeof window === 'undefined') {
    return { 
      interval: 'realtime', 
      lastSyncedAt: Date.now(), 
      platformVersion: '1.0.0', 
      pagesRules: [],
      customExcludedKeywords: [] 
    };
  }

  try {
    const saved = localStorage.getItem(SYNC_STORAGE_KEY);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.error("Error reading sync settings:", e);
  }

  return { 
    interval: 'realtime', 
    lastSyncedAt: Date.now(), 
    platformVersion: '1.0.0', 
    pagesRules: [],
    customExcludedKeywords: [] 
  };
};

/**
 * تسجيل المسار تلقائياً للسوبر أدمن عند زيارته وبدون تكرار
 */
export const registerRouteForSuperAdmin = (pathname: string, isSuperAdmin: boolean = true) => {
  if (typeof window === 'undefined' || !pathname || pathname === '/') return;

  const currentSettings = getSyncSettings();
  const existingRules = currentSettings.pagesRules || [];

  const cleanPath = pathname.toLowerCase().trim();
  const existingIndex = existingRules.findIndex(r => r.path.toLowerCase() === cleanPath);

  const pathSegments = cleanPath.split('/').filter(Boolean);
  const rawName = pathSegments[pathSegments.length - 1] || 'صفحة جديدة';
  const formattedName = rawName.replace(/[-_]/g, ' ').toUpperCase();

  if (existingIndex > -1) {
    if (!existingRules[existingIndex].name) {
      existingRules[existingIndex].name = formattedName;
      currentSettings.pagesRules = existingRules;
      localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(currentSettings));
    }
    return;
  }

  const newRule: PageCacheRule = {
    id: 'auto_' + Date.now(),
    name: `صفحة: ${formattedName}`,
    path: cleanPath,
    cached: false 
  };

  existingRules.push(newRule);
  currentSettings.pagesRules = existingRules;
  localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(currentSettings));

  window.dispatchEvent(new CustomEvent('lawyer_live_sync_updated', { detail: currentSettings }));
};

export const isRouteExcludedFromCache = (routeOrPath: string): boolean => {
  if (!routeOrPath) return false;
  const lowerPath = routeOrPath.toLowerCase();
  const settings = getSyncSettings();

  const allExcludedKeywords = [...BASE_FINANCIAL_KEYWORDS, ...(settings.customExcludedKeywords || [])];
  if (allExcludedKeywords.some(keyword => keyword && lowerPath.includes(keyword.toLowerCase().trim()))) {
    return true;
  }

  const matchedPage = (settings.pagesRules || []).find(
    page => lowerPath.includes(page.path.toLowerCase())
  );

  if (matchedPage) {
    return !matchedPage.cached; 
  }

  return false;
};

export const updateSyncSettings = (
  newInterval: SyncInterval, 
  pagesRules?: PageCacheRule[], 
  customExcludedKeywords?: string[]
) => {
  if (typeof window === 'undefined') return;
  const current = getSyncSettings();
  
  const isIntervalChanged = current.interval !== newInterval;

  const updated: SyncSettings = {
    ...current,
    interval: newInterval,
    pagesRules: pagesRules !== undefined ? pagesRules : current.pagesRules,
    customExcludedKeywords: customExcludedKeywords !== undefined ? customExcludedKeywords : current.customExcludedKeywords,
    lastSyncedAt: isIntervalChanged ? Date.now() : current.lastSyncedAt
  };

  localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(updated));
  
  if (newInterval === 'realtime') {
    clearPlatformCache();
  }

  // --- إضافة جديدة: إبلاغ الـ Service Worker بالمسارات المفعل كاش ليها ---
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    const activeCachedPaths = (updated.pagesRules || [])
      .filter(rule => rule.cached)
      .map(rule => rule.path);

    navigator.serviceWorker.controller.postMessage({
      type: 'UPDATE_CACHED_ROUTES',
      paths: activeCachedPaths
    });
  }
  // -------------------------------------------------------------

  window.dispatchEvent(new CustomEvent('lawyer_live_sync_updated', { detail: updated }));
  window.dispatchEvent(new Event('EventStorage', { detail: updated } as any)); // تم تعديلها لتفادي التداخل
};