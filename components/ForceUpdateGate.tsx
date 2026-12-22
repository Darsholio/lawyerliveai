'use client';

import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useLanguage } from '@/components/language-switcher';

declare global {
  interface Window {
    AndroidBridge?: {
      getAppVersionCode?: () => number | string;
      openExternalUrl?: (url: string) => void;
    };
  }
}

const DEFAULT_UPDATE_URL =
  'https://play.google.com/store/apps/details?id=com.LawyerliveAI.app';

export default function ForceUpdateGate({ children }: { children: React.ReactNode }) {
  const { t, language } = useLanguage();
  const [blocked, setBlocked] = useState(false);
  const [updateUrl, setUpdateUrl] = useState(DEFAULT_UPDATE_URL);
  const [configData, setConfigData] = useState<{
    forceUpdateEnabled: boolean;
    minRequiredVersionCode: number;
    updateUrl: string;
  } | null>(null);

  useEffect(() => {
    const configRef = doc(db, 'settings', 'global_config');
    const unsubscribe = onSnapshot(
      configRef,
      (snap) => {
        if (!snap.exists()) {
          setBlocked(false);
          return;
        }

        const data = snap.data();
        const forceEnabled = Boolean(data.forceUpdateEnabled);
        const minRequired = Number(data.minRequiredVersionCode);
        const storeUrl =
          typeof data.updateUrl === 'string' && data.updateUrl.trim().length > 0
            ? data.updateUrl.trim()
            : DEFAULT_UPDATE_URL;

        setUpdateUrl(storeUrl);
        setConfigData({
          forceUpdateEnabled: forceEnabled,
          minRequiredVersionCode: minRequired,
          updateUrl: storeUrl,
        });
      },
      (err) => {
        console.error('ForceUpdateGate config snapshot failed:', err);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!configData) return;

    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const evaluateGate = () => {
      try {
        const rawVersion = window?.AndroidBridge?.getAppVersionCode?.();
        if (rawVersion === undefined || rawVersion === null) {
          setBlocked(false);
          retryTimer = setTimeout(evaluateGate, 1500);
          return;
        }

        const currentVersionCode = Number(rawVersion);
        if (!Number.isFinite(currentVersionCode)) {
          setBlocked(false);
          return;
        }

        const shouldBlock =
          configData.forceUpdateEnabled &&
          Number.isFinite(configData.minRequiredVersionCode) &&
          currentVersionCode < configData.minRequiredVersionCode;

        setBlocked(shouldBlock);
      } catch (err) {
        console.error('ForceUpdateGate evaluation failed:', err);
      }
    };

    evaluateGate();

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [configData]);

  const handleUpdateClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const targetUrl = updateUrl || DEFAULT_UPDATE_URL;
    if (typeof window !== 'undefined' && window.AndroidBridge?.openExternalUrl) {
      e.preventDefault();
      try {
        window.AndroidBridge.openExternalUrl(targetUrl);
        return;
      } catch (err) {
        console.error('Failed to open update URL via AndroidBridge:', err);
      }
    }
  };

  if (blocked) {
    return (
      <div
        dir={language === 'en' ? 'ltr' : 'rtl'}
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/90 p-6 text-white"
      >
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center shadow-2xl">
          <h2 className="mb-3 text-xl font-bold">{t('تحديث مطلوب للتطبيق')}</h2>
          <p className="mb-6 text-sm leading-relaxed text-slate-300">
            {t(
              'الإصدار الحالي من التطبيق لم يعد مدعوماً. يرجى التحديث إلى أحدث نسخة من متجر جوجل بلاي للمتابعة'
            )}
          </p>
          <a
            href={updateUrl || DEFAULT_UPDATE_URL}
            onClick={handleUpdateClick}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block w-full rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-500"
          >
            {t('تحديث الآن')}
          </a>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}