'use client';

import Link from 'next/link';
import { useLanguage } from '@/components/language-switcher';
import { LEGAL_SERVICES, type LegalServiceItem } from '@/lib/legal-services';

export function ServiceClientView({ service }: { service: LegalServiceItem }) {
  const { language } = useLanguage();
  const lang = language || 'ar';
  const isAr = lang !== 'en';
  const tx = (ar: string, en: string): string => (isAr ? ar : en);
  const content = isAr ? service.ar : service.en;

  return (
    <main
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-[100dvh] w-full overflow-x-hidden bg-slate-50 px-3 py-5 sm:px-6 sm:py-10 flex flex-col justify-between gap-6"
    >
      <div className="w-full max-w-5xl min-w-0 mx-auto space-y-6">
        {/* الكارت الرئيسي */}
        <section
          className={`w-full min-w-0 bg-white rounded-3xl p-4 sm:p-8 shadow-sm border border-slate-100 space-y-5 ${
            isAr ? 'text-right' : 'text-left'
          }`}
        >
          {/* الهوية العلوية: أمين + AI + اسم المنصة (بنفس منطق الهيدر والفوتر) */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3 min-w-0">
              <div className="inline-flex flex-col items-center shrink-0">
                <img
                  src="/ameen-secret-keeper.jpg"
                  alt={tx('أمين - مساعد محامي لايڤ AI', 'Ameen - LawyerLiveAI Assistant')}
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover object-top border border-slate-200 shadow-sm"
                />
                <span className="text-[11px] font-black text-slate-700 leading-none mt-1">
                  AI
                </span>
              </div>

              <div className="min-w-0">
                <p className="text-lg sm:text-2xl font-black text-slate-900 leading-tight truncate">
                  {tx('محامي لايڤ', 'LawyerLive')}
                </p>
                <p className="text-xs font-semibold text-slate-500 truncate">
                  {tx('الخدمات القانونية حسب الموقع', 'Location-Based Legal Services')}
                </p>
              </div>
            </div>

            <Link
              href="/"
              className="min-h-[40px] w-full sm:w-auto inline-flex items-center justify-center px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 transition-colors shrink-0 whitespace-nowrap"
            >
              {tx('العودة للرئيسية', 'Back to Home')}
            </Link>
          </div>

          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 leading-tight break-words">
            {content.title}
          </h1>

          <p className="text-sm sm:text-base text-slate-600 leading-relaxed break-words">
            {content.intro}
          </p>

          <ul className="space-y-2.5 pt-1 text-sm text-slate-700 list-disc list-inside">
            {content.highlights.map((item, idx) => (
              <li key={idx} className="leading-relaxed break-words">
                {item}
              </li>
            ))}
          </ul>

          {/* أزرار التوجيه */}
          <div className="flex flex-col sm:flex-row gap-3 pt-3">
            <Link
              href="/signup"
              className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center px-6 py-3 rounded-2xl bg-[#1e293b] hover:bg-indigo-600 text-white text-xs sm:text-sm font-black transition-colors whitespace-nowrap"
            >
              {tx('اطلب الخدمة / سجّل الآن', 'Request Service / Sign Up')}
            </Link>

            <Link
              href="/login?role=lawyer"
              className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center px-5 py-3 rounded-2xl border border-slate-200 hover:border-indigo-600 hover:text-indigo-600 text-slate-700 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
            >
              {tx('دخول المحامين', 'Lawyer Login')}
            </Link>
          </div>

          {/* الأسئلة الشائعة */}
          {content.faqs?.length > 0 && (
            <div className="pt-6 space-y-4 border-t border-slate-100">
              <h2 className="text-base sm:text-lg font-black text-slate-900">
                {tx('أسئلة شائعة', 'Frequently Asked Questions')}
              </h2>
              <div className="space-y-3">
                {content.faqs.map((faq, idx) => (
                  <div key={idx} className="rounded-2xl bg-slate-50/80 p-4 space-y-1">
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900">{faq.q}</h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{faq.a}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* تنقل سريع بين باقي الخدمات */}
        <section
          className={`w-full min-w-0 bg-white rounded-3xl p-4 sm:p-6 shadow-sm border border-slate-100 space-y-3 ${
            isAr ? 'text-right' : 'text-left'
          }`}
        >
          <h2 className="text-xs sm:text-sm font-black text-slate-800">
            {tx('خدمات قانونية أخرى', 'More Legal Services')}
          </h2>
          <div className="flex flex-wrap gap-2">
            {LEGAL_SERVICES.map((item) => {
              const isActive = item.slug === service.slug;
              return (
                <Link
                  key={item.slug}
                  href={`/services/${item.slug}`}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                    isActive
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {isAr ? item.ar.title : item.en.title}
                </Link>
              );
            })}
          </div>
        </section>
      </div>

      {/* الفوتر: أمين بنفس مقاس الهيدر + لوجو المحامي المبرمج */}
      <footer className="w-full max-w-5xl min-w-0 mx-auto">
        <div
          className={`bg-white rounded-3xl p-4 sm:p-5 shadow-sm border border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${
            isAr ? 'text-right' : 'text-left'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/ameen-secret-keeper.jpg"
              alt={tx('أمين - محامي لايڤ AI', 'Ameen - LawyerLiveAI')}
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover object-top border border-slate-200 shadow-sm shrink-0"
            />
            <img
              src="/Attorney-Developer-logo-black&white.png"
              alt={tx('المحامي المبرمج - درشوليو تك', 'The Attorney Developer - Darsholio Tech')}
              className="h-14 sm:h-16 w-auto max-w-[160px] sm:max-w-[210px] rounded-2xl object-contain bg-white px-2 py-1 border border-slate-200 shadow-sm shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-black text-slate-900 truncate">
                {tx('المحامي المبرمج', 'The Attorney Developer')}
              </p>
              <p className="text-[11px] sm:text-xs font-semibold text-slate-500 truncate">
                {tx('جميع الحقوق محفوظة لشركة درشوليو تك', 'All rights reserved © Darsholio Tech')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs font-bold text-slate-600 shrink-0">
  <Link href="/privacy-policy" className="hover:text-indigo-600 transition-colors">
    {tx('سياسة الخصوصية', 'Privacy')}
  </Link>
</div>
        </div>
      </footer>
    </main>
  );
}