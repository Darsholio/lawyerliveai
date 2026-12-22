"use client";

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useRef,
  useEffect,
} from "react";

interface AndroidBridgeInterface {
  getAppVersionCode?: () => string | number;
  hasForegroundLocationPermission?: () => boolean;
  hasBackgroundLocationPermission?: () => boolean;
  isLocationServiceEnabled?: () => boolean;
  requestForegroundLocationPermission?: () => void;
  requestBackgroundLocationPermission?: () => void;
  openLocationSettings?: () => void;
  openAppSettings?: () => void;
}

interface WindowWithBridge extends Window {
  AndroidBridge?: AndroidBridgeInterface;
}

type DisclosureMode = "foreground" | "background" | "gps_off";

interface BackgroundLocationOptions {
  skipNativeSettingsOnAccept?: boolean;
}

interface BackgroundLocationContextValue {
  ensureForegroundLocation: (
    onReady?: () => void,
    onDecline?: () => void
  ) => void;
  requestBackgroundLocation: (
    onProceed?: () => void,
    options?: BackgroundLocationOptions
  ) => void;
  hasForegroundPermission: () => boolean;
  hasBackgroundPermission: () => boolean;
}

const BackgroundLocationContext =
  createContext<BackgroundLocationContextValue | null>(null);

function detectCurrentLang(explicitLang?: "ar" | "en"): "ar" | "en" {
  if (explicitLang) return explicitLang;
  if (typeof window !== "undefined") {
    try {
      const saved =
        window.localStorage.getItem("lawyer_live_lang") ||
        window.localStorage.getItem("language");
      if (saved === "en" || saved === "ar") return saved;
      const htmlLang = document.documentElement?.lang?.toLowerCase();
      if (htmlLang?.startsWith("en")) return "en";
    } catch {
      // تجاهل أي خطأ في الوصول للتخزين المحلي
    }
  }
  return "ar";
}

export function BackgroundLocationProvider({
  children,
  lang,
}: {
  children: React.ReactNode;
  lang?: "ar" | "en";
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<DisclosureMode>("foreground");
  const [currentLang, setCurrentLang] = useState<"ar" | "en">(() =>
    detectCurrentLang(lang)
  );
  const pendingCallbackRef = useRef<(() => void) | undefined>(undefined);
  const pendingDeclineCallbackRef = useRef<(() => void) | undefined>(undefined);
  const waitingForNativeResultRef = useRef<DisclosureMode | null>(null);
  const skipNativeSettingsOnAcceptRef = useRef(false);

  useEffect(() => {
    setCurrentLang(detectCurrentLang(lang));
  }, [lang]);

  const getBridge = (): AndroidBridgeInterface | undefined => {
    if (typeof window === "undefined") return undefined;
    return (window as WindowWithBridge).AndroidBridge;
  };

  const hasForegroundPermission = useCallback((): boolean => {
    const bridge = getBridge();
    if (!bridge?.hasForegroundLocationPermission) return true;
    try {
      return Boolean(bridge.hasForegroundLocationPermission());
    } catch {
      return false;
    }
  }, []);

  const hasBackgroundPermission = useCallback((): boolean => {
    const bridge = getBridge();
    if (!bridge?.hasBackgroundLocationPermission) return false;
    try {
      return Boolean(bridge.hasBackgroundLocationPermission());
    } catch {
      return false;
    }
  }, []);

  const isGpsEnabled = useCallback((): boolean => {
    const bridge = getBridge();
    if (!bridge?.isLocationServiceEnabled) return true;
    try {
      return Boolean(bridge.isLocationServiceEnabled());
    } catch {
      return true;
    }
  }, []);

  const flushPendingCallback = useCallback(() => {
    const cb = pendingCallbackRef.current;
    pendingCallbackRef.current = undefined;
    pendingDeclineCallbackRef.current = undefined;
    waitingForNativeResultRef.current = null;
    if (cb) {
      try {
        cb();
      } catch {
        // تجاهل أي خطأ في الـ callback
      }
    }
  }, []);

  const flushDeclineCallback = useCallback(() => {
    const declineCb = pendingDeclineCallbackRef.current;
    const readyCb = pendingCallbackRef.current;
    pendingDeclineCallbackRef.current = undefined;
    pendingCallbackRef.current = undefined;
    waitingForNativeResultRef.current = null;

    if (declineCb) {
      try {
        declineCb();
      } catch {
        // تجاهل أي خطأ في الـ callback
      }
      return;
    }

    if (readyCb) {
      try {
        readyCb();
      } catch {
        // تجاهل أي خطأ في الـ callback
      }
    }
  }, []);

  // الاستماع لنتيجة إذن الأندرويد أو رجوع المستخدم من الإعدادات
  useEffect(() => {
    const handleForegroundResult = (event: Event) => {
      if (waitingForNativeResultRef.current !== "foreground") return;
      const customEvent = event as CustomEvent<{ granted?: boolean }>;
      const granted =
        typeof customEvent.detail?.granted === "boolean"
          ? customEvent.detail.granted
          : hasForegroundPermission();

      if (!granted) {
        flushDeclineCallback();
        return;
      }

      if (!isGpsEnabled()) {
        waitingForNativeResultRef.current = "gps_off";
        setMode("gps_off");
        setOpen(true);
        return;
      }

      flushPendingCallback();
    };

    const handleBackgroundResult = () => {
      if (waitingForNativeResultRef.current !== "background") return;
      flushPendingCallback();
    };

    const handleAppResume = () => {
      if (document.visibilityState && document.visibilityState !== "visible") {
        return;
      }
      if (waitingForNativeResultRef.current === "gps_off") {
        if (isGpsEnabled()) {
          flushPendingCallback();
        } else {
          flushDeclineCallback();
        }
      } else if (waitingForNativeResultRef.current === "background") {
        flushPendingCallback();
      }
    };

    window.addEventListener(
      "androidForegroundLocationResult",
      handleForegroundResult
    );
    window.addEventListener(
      "androidBackgroundLocationResult",
      handleBackgroundResult
    );
    document.addEventListener("visibilitychange", handleAppResume);
    window.addEventListener("focus", handleAppResume);

    return () => {
      window.removeEventListener(
        "androidForegroundLocationResult",
        handleForegroundResult
      );
      window.removeEventListener(
        "androidBackgroundLocationResult",
        handleBackgroundResult
      );
      document.removeEventListener("visibilitychange", handleAppResume);
      window.removeEventListener("focus", handleAppResume);
    };
  }, [
    flushPendingCallback,
    flushDeclineCallback,
    hasForegroundPermission,
    isGpsEnabled,
  ]);

  const ensureForegroundLocation = useCallback(
    (onReady?: () => void, onDecline?: () => void) => {
      setCurrentLang(detectCurrentLang(lang));
      const bridge = getBridge();

      // متصفح ويب عادي
      if (!bridge?.requestForegroundLocationPermission) {
        onReady?.();
        return;
      }

      // 1. لو إذن الموقع أثناء الاستخدام مش متاخد -> نظهر الإفصاح أولاً
      if (!hasForegroundPermission()) {
        pendingCallbackRef.current = onReady;
        pendingDeclineCallbackRef.current = onDecline;
        setMode("foreground");
        setOpen(true);
        return;
      }

      // 2. لو الإذن متاخد بس GPS الجهاز نفسه مقفول -> نطلب فتح خدمة الموقع
      if (!isGpsEnabled()) {
        pendingCallbackRef.current = onReady;
        pendingDeclineCallbackRef.current = onDecline;
        setMode("gps_off");
        setOpen(true);
        return;
      }

      onReady?.();
    },
    [lang, hasForegroundPermission, isGpsEnabled]
  );

  const requestBackgroundLocation = useCallback(
    (onProceed?: () => void, options?: BackgroundLocationOptions) => {
      setCurrentLang(detectCurrentLang(lang));
      skipNativeSettingsOnAcceptRef.current = Boolean(
        options?.skipNativeSettingsOnAccept
      );
      const bridge = getBridge();

      if (!bridge?.requestBackgroundLocationPermission) {
        onProceed?.();
        return;
      }

      if (hasBackgroundPermission()) {
        skipNativeSettingsOnAcceptRef.current = false;
        onProceed?.();
        return;
      }

      pendingCallbackRef.current = onProceed;
      pendingDeclineCallbackRef.current = undefined;
      setMode("background");
      setOpen(true);
    },
    [lang, hasBackgroundPermission]
  );

  const handleAccept = () => {
    setOpen(false);
    const bridge = getBridge();

    if (mode === "foreground") {
      waitingForNativeResultRef.current = "foreground";
      try {
        bridge?.requestForegroundLocationPermission?.();
      } catch {
        flushDeclineCallback();
      }
      return;
    }

    if (mode === "gps_off") {
      waitingForNativeResultRef.current = "gps_off";
      try {
        if (bridge?.openLocationSettings) {
          bridge.openLocationSettings();
        } else {
          bridge?.openAppSettings?.();
        }
      } catch {
        flushDeclineCallback();
      }
      return;
    }

    if (skipNativeSettingsOnAcceptRef.current) {
      skipNativeSettingsOnAcceptRef.current = false;
      flushPendingCallback();
      return;
    }

    waitingForNativeResultRef.current = "background";
    try {
      bridge?.requestBackgroundLocationPermission?.();
    } catch {
      flushPendingCallback();
    }
  };

  const handleDecline = () => {
    skipNativeSettingsOnAcceptRef.current = false;
    setOpen(false);
    if (mode === "foreground" || mode === "gps_off") {
      flushDeclineCallback();
    } else {
      flushPendingCallback();
    }
  };

  const isAr = currentLang === "ar";

  const titleText =
    mode === "gps_off"
      ? isAr
        ? "تفعيل خدمة الموقع (GPS)"
        : "Enable Location Services (GPS)"
      : mode === "foreground"
      ? isAr
        ? "السماح بالوصول إلى موقعك الجغرافي"
        : "Allow Location Access"
      : isAr
      ? "إذن استخدام الموقع الجغرافي في الخلفية"
      : "Background Location Permission";

  const bodyText =
    mode === "gps_off"
      ? isAr
        ? "خدمة تحديد الموقع (GPS) مغلقة حالياً على هاتفك. يرجى تفعيلها ليتمكن تطبيق محامي لايڤ AI من تحديد موقعك بدقة على الخريطة."
        : "Location services (GPS) are currently turned off on your device. Please enable them so LawyerLiveAI can locate you accurately on the map."
      : mode === "foreground"
      ? isAr
        ? "يحتاج تطبيق محامي لايڤ AI إلى الوصول لموقعك الجغرافي أثناء استخدام التطبيق لعرض موقعك بدقة على الخريطة وربطك بأقرب المحامين وطلبات الاستشارات."
        : "LawyerLiveAI needs access to your location while using the app to show your exact position on the map and connect you with nearby lawyers and requests."
      : isAr
      ? "يجمع تطبيق محامي لايڤ AI بيانات موقعك الجغرافي لتحديد قربك من طلبات الاستشارات والخدمات العاجلة وإرسال الإشعارات الفورية، وذلك حتى عندما يكون التطبيق مغلقاً أو غير مستخدم."
      : "LawyerLiveAI collects your location data to match you with nearby consultation and urgent requests and send timely alerts, even when the app is closed or not in use.";

  const acceptText =
    mode === "gps_off"
      ? isAr
        ? "فتح إعدادات الموقع"
        : "Open Location Settings"
      : isAr
      ? "موافق"
      : "Allow & Continue";

  return (
    <BackgroundLocationContext.Provider
      value={{
        ensureForegroundLocation,
        requestBackgroundLocation,
        hasForegroundPermission,
        hasBackgroundPermission,
      }}
    >
      {children}

      {open && (
        <div
          dir={isAr ? "rtl" : "ltr"}
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl">
            <h2 className="mb-3 text-center text-lg font-bold text-gray-900">
              {titleText}
            </h2>

            <p className="mb-5 text-start text-sm leading-6 text-gray-700">
              {bodyText}
            </p>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={handleDecline}
                className="rounded-xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
              >
                {isAr ? "لاحقاً" : "No, thanks"}
              </button>

              <button
                type="button"
                onClick={handleAccept}
                className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                {acceptText}
              </button>
            </div>
          </div>
        </div>
      )}
    </BackgroundLocationContext.Provider>
  );
}

export function useBackgroundLocation() {
  const context = useContext(BackgroundLocationContext);
  if (!context) {
    throw new Error(
      "useBackgroundLocation must be used within a BackgroundLocationProvider"
    );
  }
  return context;
}