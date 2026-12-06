'use client';

import { useLanguage } from '@/components/language-switcher';

export default function AssistantPage() {
  const { t, language } = useLanguage();

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} className="flex flex-col h-[80vh] bg-white rounded-2xl shadow-xl overflow-hidden border border-gray-100">
      {/* رأس الشات */}
      <div className="bg-gradient-to-r from-blue-700 to-indigo-600 p-4 text-white flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="bg-white/20 p-2 rounded-full backdrop-blur-sm">
            🤖
          </div>
          <div>
            <h2 className="font-bold">{t('امين سر')}</h2>
          </div>
        </div>
      </div>

      {/* منطقة الرسائل */}
      <div className="flex-1 p-6 overflow-y-auto bg-[#f9fafb] space-y-4">
        <div className="bg-white p-4 rounded-2xl rounded-tr-none shadow-sm border border-gray-100 max-w-[80%] mr-auto">
          <p className="text-gray-700 text-sm leading-relaxed">
            {t('أهلاً بك يا سيادة المستشار. أنا مساعدك الذكي، يمكنني صياغة العقود، تلخيص محاضر الجلسات، أو حتى البحث في الثغرات القانونية. كيف يمكنني مساعدتك اليوم؟')}
          </p>
        </div>
      </div>

      {/* منطقة الكتابة */}
      <div className="p-4 bg-white border-t">
        <div className="flex gap-2">
          <input 
            type="text" 
            placeholder={t('اكتب استفسارك هنا')}
            className="flex-1 bg-gray-100 border-none rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-blue-600 outline-none transition-all"
          />
          <button className="bg-blue-600 text-white p-3 rounded-xl hover:bg-blue-700 transition-transform active:scale-95">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
          </button>
        </div>
      </div>
    </div>
  );
}