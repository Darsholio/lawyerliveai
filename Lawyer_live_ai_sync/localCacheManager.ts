// Lawyer_live_ai_sync/localCacheManager.ts

import { LOCAL_CACHE_PREFIX, getSyncSettings, isRouteExcludedFromCache } from './syncConfig';

/**
 * حفظ البيانات في الكاش المحلي
 */
export const setLocalCache = (key: string, data: any): void => {
  if (typeof window === 'undefined') return;
  
  const settings = getSyncSettings();
  if (settings.interval === 'realtime') {
    return; // في الوضع اللحظي لا نقوم بحفظ أي كاش
  }

  if (isRouteExcludedFromCache(key)) {
    console.warn(`[LawyerLiveAI Security]: Blocked caching for sensitive/financial key: ${key}`);
    return;
  }

  try {
    const payload = {
      timestamp: Date.now(),
      data: data
    };
    localStorage.setItem(LOCAL_CACHE_PREFIX + key, JSON.stringify(payload));
  } catch (e) {
    console.error("Error saving to local cache:", e);
  }
};

/**
 * استرجاع البيانات من الكاش المحلي
 */
export const getLocalCache = (key: string): any => {
  if (typeof window === 'undefined') return null;
  if (isRouteExcludedFromCache(key)) return null;

  try {
    const cachedItem = localStorage.getItem(LOCAL_CACHE_PREFIX + key);
    if (!cachedItem) return null;

    const parsed = JSON.parse(cachedItem);
    const settings = getSyncSettings();
    const now = Date.now();
    const age = now - parsed.timestamp;

    let maxAge = 0; // realtime
    if (settings.interval === 'weekly') maxAge = 7 * 24 * 60 * 60 * 1000;
    else if (settings.interval === 'monthly') maxAge = 30 * 24 * 60 * 60 * 1000;
    else if (settings.interval === 'yearly') maxAge = 365 * 24 * 60 * 60 * 1000;

    if (settings.interval !== 'realtime' && age > maxAge) {
      localStorage.removeItem(LOCAL_CACHE_PREFIX + key);
      return null;
    }

    return parsed.data;
  } catch (e) {
    console.error("Error reading local cache:", e);
    return null;
  }
};

/**
 * مسح كافة قواميس وكاش المنصة والترجمات فوراً
 * مع استثناء بيانات الجلسة والجهاز (firebase, token, deviceId)
 */
export const clearPlatformCache = (): void => {
  if (typeof window === 'undefined') return;
  
  const keysToPreserve = ['firebase', 'deviceid', 'tokenversion', 'ally-supports-cache'];

  const keys = Object.keys(localStorage);
  keys.forEach(key => {
    const lowerKey = key.toLowerCase();
    
    // عدم مسح بيانات تسجيل الدخول والجلسة
    const isPreserved = keysToPreserve.some(p => lowerKey.includes(p));
    
    if (!isPreserved) {
      // مسح كافة مفاتيح الكاش والقواميس والترجمات
      if (
        key.startsWith('lawyer_live_ai_dict') ||
        key.startsWith(LOCAL_CACHE_PREFIX) ||
        key.includes('translation') ||
        key.includes('dict')
      ) {
        localStorage.removeItem(key);
      }
    }
  });
};