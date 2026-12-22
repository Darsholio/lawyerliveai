'use client';

import React, { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import Link from 'next/link';
import { useLanguage } from '../language-switcher';
import { Dialog, DialogContent, DialogTrigger } from '../ui/dialog';
import ChatDialog from '../assistant/ChatDialog';

const GOOGLE_PLAY_URL =
  'https://play.google.com/store/apps/details?id=com.LawyerliveAI.app&pcampaignid=web_share';

const FACEBOOK_PAGE_ID = '61590489416505';
const FACEBOOK_PAGE_URL = `https://www.facebook.com/profile.php?id=${FACEBOOK_PAGE_ID}`;

const ROBOT_ASSISTANT_IMAGE = '/ameen-secret-keeper.jpg';
const FACEBOOK_LOGO_IMAGE = '/facebook-logo.png';

function isRunningInsideMobileApp(): boolean {
  if (typeof window === 'undefined') return false;

  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  };

  if (win.Capacitor?.isNativePlatform?.()) {
    return true;
  }

  const platform = win.Capacitor?.getPlatform?.();
  if (platform && platform !== 'web') {
    return true;
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroidWebView = /\bwv\b/i.test(ua) || /;\s*wv\)/i.test(ua);
  const isCapacitorUa = /Capacitor/i.test(ua);

  return isAndroidWebView || isCapacitorUa;
}

function isIosPlatformDevice(): boolean {
  if (typeof window === 'undefined') return false;

  const win = window as unknown as {
    Capacitor?: {
      getPlatform?: () => string;
    };
  };

  const platform = win.Capacitor?.getPlatform?.();
  if (platform === 'ios') {
    return true;
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

function isMobileBrowserOrWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile|Capacitor|\bwv\b/i.test(navigator.userAgent || '');
}

export function Hero() {
  const { t, language } = useLanguage();
  const lang = language || 'ar';
  const tx = (ar: string, en: string): string => (lang === 'en' ? en : ar);
  const [hideStoreButton, setHideStoreButton] = useState(false);
  const [isIosDevice, setIsIosDevice] = useState(false);

  useEffect(() => {
    setHideStoreButton(isRunningInsideMobileApp());
    setIsIosDevice(isIosPlatformDevice());
  }, []);

  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, []);

  const handleOpenFacebookPage = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isMobileBrowserOrWebView()) return;

    e.preventDefault();
    const encodedUrl = encodeURIComponent(FACEBOOK_PAGE_URL);
    const appSchemeUrl = `fb://facewebmodal/f?href=${encodedUrl}`;
    const fallbackTimer = window.setTimeout(() => {
      window.location.href = FACEBOOK_PAGE_URL;
    }, 800);

    const clearFallback = () => {
      window.clearTimeout(fallbackTimer);
      document.removeEventListener('visibilitychange', clearFallback);
    };

    document.addEventListener('visibilitychange', clearFallback);
    window.location.href = appSchemeUrl;
  };

  return (
    <section
      className={`relative w-full overflow-hidden ${
        isIosDevice ? 'pt-0 pb-4' : 'pt-14 pb-4'
      } sm:py-8 md:py-12 flex items-center justify-center text-center bg-background`}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="container overflow-hidden px-4 md:px-6 text-foreground">
        <div className="mx-auto max-w-4xl space-y-2.5 sm:space-y-3.5">
          <div
            className={`flex justify-center items-end gap-2.5 sm:gap-3 ${
              isIosDevice ? 'pt-1' : 'pt-6'
            } sm:pt-6`}
          >
            <h1 className="text-3xl sm:text-5xl md:text-6xl lg:text-7xl font-headline tracking-tighter text-primary leading-none">
              {t('محامي لايڤ')}
            </h1>
            <Dialog>
              <div className="relative inline-flex flex-col items-center ml-1">
                <DialogTrigger asChild>
                  <button
                    type="button"
                    aria-label={tx('فتح مساعد الذكاء الاصطناعي', 'Open AI Assistant')}
                    className="w-14 h-16 sm:w-20 sm:h-24 md:w-24 md:h-28 mb-0.5 flex items-center justify-center cursor-pointer hover:scale-105 transition-transform focus:outline-none shrink-0 rounded-xl overflow-hidden shadow-sm border border-slate-200/80 bg-white"
                  >
                    <img
                      src={ROBOT_ASSISTANT_IMAGE}
                      alt={tx('أمين سر المحامي الذكي', 'AI Legal Assistant')}
                      className="w-full h-full object-cover object-top"
                    />
                  </button>
                </DialogTrigger>
                <DialogTrigger asChild>
                  <span className="text-xl sm:text-3xl md:text-4xl font-bold text-primary/80 cursor-pointer hover:text-primary transition-colors leading-none">
                    AI
                  </span>
                </DialogTrigger>
              </div>
              <DialogContent className="p-0 max-w-2xl h-3/4 flex flex-col">
                <ChatDialog userType="guest" />
              </DialogContent>
            </Dialog>
          </div>

          <p className="max-w-xl mx-auto text-muted-foreground text-xs sm:text-base md:text-xl font-bold">
            {t('المحاماه كما يجب أن تكون')}
          </p>

          <p className="text-base sm:text-xl md:text-2xl font-black text-foreground max-w-3xl mx-auto leading-snug sm:leading-relaxed">
            {t('منصة ذكية تربط المحامين ببعضهم وبالعملاء حسب موقعك')}
          </p>

          <div className="flex flex-wrap gap-2 sm:gap-4 justify-center pt-1.5">
            <Button
              asChild
              size="lg"
              className="bg-[#1e293b] hover:bg-indigo-600 text-white px-4 sm:px-8 py-3 sm:py-6 rounded-2xl font-black transition-all shadow-lg text-xs sm:text-base"
            >
              <Link href="/login?role=lawyer">{t('انا محامي')}</Link>
            </Button>

            <span className="sr-only"> | </span>

            <Button
              asChild
              size="lg"
              variant="secondary"
              className="bg-slate-100 text-slate-600 px-4 sm:px-8 py-3 sm:py-6 rounded-2xl font-black hover:bg-slate-200 text-xs sm:text-base"
            >
              <Link href="/login?role=client">{t('انا عميل')}</Link>
            </Button>

            <span className="sr-only"> | </span>

            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-slate-200 text-slate-400 px-4 sm:px-8 py-3 sm:py-6 rounded-2xl font-black hover:border-indigo-600 hover:text-indigo-600 text-xs sm:text-base"
            >
              <Link href="/login?role=admin">{t('انا مدير')}</Link>
            </Button>
          </div>

          <div
            className={`${
              isIosDevice ? 'pt-20 space-y-2.5' : 'pt-16 space-y-2.5'
            } sm:pt-24 sm:space-y-3.5`}
          >
            {!hideStoreButton && (
              <div className="flex justify-center">
                <a
                  href={GOOGLE_PLAY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-col items-center gap-1 group"
                >
                  <img
                    src="/play-store-logo.jpg"
                    alt={tx('تطبيق محامي لايڤ AI على جوجل بلاي', 'LawyerLiveAI on Google Play')}
                    className="h-9 sm:h-11 w-auto object-contain rounded-lg shadow-sm group-hover:scale-105 transition-transform"
                  />
                  <span className="text-[11px] sm:text-xs font-bold text-blue-600 group-hover:text-blue-700 group-hover:underline transition-colors">
                    {tx('حمل التطبيق من هنا', 'Download the app here')}
                  </span>
                </a>
              </div>
            )}

            <div
              className={`max-w-2xl mx-auto opacity-90 ${
                isIosDevice ? 'pt-[72px]' : 'pt-1'
              }`}
            >
              <div className="flex items-center justify-center gap-3">
                <img
                  src="/AttorneyDeveloper_logo.jpg"
                  alt={tx(
                    'شعار درشوليو تك - منصة محامي لايڤ AI',
                    'Darsholio Tech Logo - LawyerLiveAI'
                  )}
                  className="w-11 sm:w-14 h-auto shrink-0 rounded-xl shadow-md"
                />

                <div
                  className={`flex flex-col space-y-0.5 ${
                    lang === 'ar' ? 'text-right' : 'text-left'
                  }`}
                >
                  <p className="text-xs sm:text-sm text-muted-foreground font-bold">
                    {t('كل خدماتك القانونية في مكان واحد')}
                  </p>
                  <p className="text-xs sm:text-sm text-muted-foreground font-bold">
                    {t('جميع الحقوق محفوظة لشركة درشوليو تك')}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-center pt-0.5">
              <a
                href={FACEBOOK_PAGE_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleOpenFacebookPage}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50/80 hover:bg-blue-100/80 border border-blue-200/70 transition-all group"
              >
                <img
                  src={FACEBOOK_LOGO_IMAGE}
                  alt={tx('فيسبوك', 'Facebook')}
                  className="w-3.5 h-3.5 rounded-full object-cover shrink-0"
                />
                <span className="text-[11px] font-bold text-blue-600 group-hover:text-blue-700 leading-none">
                  {tx('فيسبوك', 'Facebook')}
                </span>
              </a>
            </div>

            <div className="flex items-center justify-center gap-6 sm:gap-8 pt-1">
              <Link
                href="/terms&condtions"
                className="inline-block text-blue-400 hover:text-blue-500 font-semibold text-xs sm:text-sm hover:underline transition-colors"
              >
                {tx('شروط الخدمة', 'Terms of Service')}
              </Link>
              <Link
                href="/privacy-policy"
                className="inline-block text-blue-400 hover:text-blue-500 font-semibold text-xs sm:text-sm hover:underline transition-colors"
              >
                {tx('سياسة الخصوصية', 'Privacy Policy')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}