// Lawyer_live_ai_sync/PlatformSyncButton.tsx

'use client';

import React, { useState, useEffect } from 'react';
import { 
  getSyncSettings, 
  updateSyncSettings, 
  SyncInterval, 
  PageCacheRule 
} from './syncConfig';
import { clearPlatformCache } from './localCacheManager';
import { RefreshCw, CheckCircle, ShieldCheck, X, Sliders, Layers, Trash2, CheckSquare, Square, Search, FolderTree } from 'lucide-react';
import { useLanguage } from '@/components/language-switcher';

// قائمة المسارات الشاملة المكتشفة تلقائياً من مجلد App
const DISCOVERED_APP_ROUTES: Omit<PageCacheRule, 'id' | 'cached'>[] = [
  
];

export default function PlatformSyncButton() {
  const [isOpen, setIsOpen] = useState(false);
  const [interval, setIntervalVal] = useState<SyncInterval>('realtime');
  const [pagesRules, setPagesRules] = useState<PageCacheRule[]>([]);
  const [customKeywords, setCustomKeywords] = useState<string[]>([]);
  const [newKeywordInput, setNewKeywordInput] = useState('');
  const [filterSearch, setFilterSearch] = useState('');
  const { t, language } = useLanguage();
  
  const [isSyncing, setIsSyncing] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  // دالة الاكتشاف والتزامن التلقائي لمسارات فولدر app
  const syncAndDiscoverRoutes = (savedRules: PageCacheRule[]) => {
    const existingPaths = new Set(savedRules.map(r => r.path));
    
    const newDiscoveredRules: PageCacheRule[] = DISCOVERED_APP_ROUTES
      .filter(route => !existingPaths.has(route.path))
      .map((route, idx) => ({
        id: `auto_${Date.now()}_${idx}`,
        name: route.name,
        path: route.path,
        cached: false
      }));

    return [...savedRules, ...newDiscoveredRules];
  };

  useEffect(() => {
    const settings = getSyncSettings();
    if (settings.interval) {
      setIntervalVal(settings.interval);
    }
    
    const fullPagesList = syncAndDiscoverRoutes(settings.pagesRules || []);
    setPagesRules(fullPagesList);
    
    if (settings.customExcludedKeywords) {
      setCustomKeywords(settings.customExcludedKeywords);
    }
  }, []);

  const handleIntervalChange = (newInterval: SyncInterval) => {
    setIntervalVal(newInterval);
    updateSyncSettings(newInterval, pagesRules, customKeywords);
    // إرسال إشعار للـ Providers والتبويبات الأخرى لتحديث الكاش فوراً
    window.dispatchEvent(new Event('storage'));
  };

  // تبديل الصح [✓] بضغطة واحدة على الصفحة
  const togglePageCheckbox = (id: string) => {
    const updated = pagesRules.map(page => {
      if (page.id === id) {
        return { ...page, cached: !page.cached };
      }
      return page;
    });
    setPagesRules(updated);
    updateSyncSettings(interval, updated, customKeywords);
    window.dispatchEvent(new Event('storage'));
  };

  // إتاحة تحديد الكل أو إلغاء تحديد الكل بضغطة واحدة
  const handleToggleAllPages = (enable: boolean) => {
    const updated = pagesRules.map(p => ({ ...p, cached: enable }));
    setPagesRules(updated);
    updateSyncSettings(interval, updated, customKeywords);
    window.dispatchEvent(new Event('storage'));
  };

  const handleAddKeyword = () => {
    if (!newKeywordInput.trim()) return;
    const updatedKeywords = [...customKeywords, newKeywordInput.trim()];
    setCustomKeywords(updatedKeywords);
    setNewKeywordInput('');
    updateSyncSettings(interval, pagesRules, updatedKeywords);
    window.dispatchEvent(new Event('storage'));
  };

  const handleRemoveKeyword = (indexToRemove: number) => {
    const updatedKeywords = customKeywords.filter((_, index) => index !== indexToRemove);
    setCustomKeywords(updatedKeywords);
    updateSyncSettings(interval, pagesRules, updatedKeywords);
    window.dispatchEvent(new Event('storage'));
  };

  const handleManualSync = () => {
    setIsSyncing(true);
    clearPlatformCache();
    
    setTimeout(() => {
      setIsSyncing(false);
      setShowSuccess(true);
      setTimeout(() => {
        setShowSuccess(false);
        setIsOpen(false);
      }, 1200);
    }, 800);
  };

  // تصفية المسارات المكتشفة بالبحث السريع
  const filteredPages = pagesRules.filter(
    p => p.name.toLowerCase().includes(filterSearch.toLowerCase()) || 
         p.path.toLowerCase().includes(filterSearch.toLowerCase())
  );

  return (
    <>
      {/* زرار فتح المودال في لوحة التحكم */}
      <button
        onClick={() => setIsOpen(true)}
        className="bg-white hover:bg-slate-50 border border-slate-200 p-5 rounded-[2rem] shadow-sm flex flex-col items-center justify-center gap-3 transition-all group w-full text-right"
      >
        <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-110 transition-transform">
          <Sliders className="h-6 w-6" />
        </div>
        <div className="text-center">
          <h4 className="font-black text-sm text-slate-800">{t('تزامن المنصة')}</h4>
        </div>
      </button>
  
      {/* النافذة المنبثقة (المودال) */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-slate-900 border border-slate-800 p-4 sm:p-6 rounded-[2rem] text-white shadow-2xl w-full max-w-xl flex flex-col max-h-[85vh] h-[85vh] relative animate-in zoom-in-95 duration-200">
            
            {/* زر الإغلاق */}
            <button
              onClick={() => setIsOpen(false)}
              className="absolute top-4 left-4 text-slate-400 hover:text-white bg-slate-800/80 p-2 rounded-full transition-colors z-10"
            >
              <X size={16} />
            </button>
  
            {/* الهيدر الثابت */}
            <div className="flex-none flex flex-col gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3 pr-2">
                <div className="w-10 h-10 rounded-xl bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0">
                  <RefreshCw className={`h-5 w-5 ${isSyncing ? 'animate-spin' : ''}`} />
                </div>
                <div>
                  <h4 className="font-black text-sm text-white">{t('الكشف التلقائي لمسارات فولدر')}</h4>
                  <p className="text-[11px] text-slate-400">{t('علم صح [✓] أمام أي صفحة تريد السماح بنزولها للكاش')}</p>
                </div>
              </div>
  
              {/* اختيار العداد العام مع التحديث الفوري للـ State */}
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                {(['realtime', 'weekly', 'monthly', 'yearly'] as SyncInterval[]).map((item) => (
                  <button
                    key={item}
                    onClick={() => handleIntervalChange(item)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold transition-all uppercase ${
                      interval === item
                        ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30 ring-2 ring-blue-400/30'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {item === 'realtime' && t('لحظي')}
                    {item === 'weekly' && t('أسبوعي')}
                    {item === 'monthly' && t('شهري')}
                    {item === 'yearly' && t('سنوي')}
                  </button>
                ))}
              </div>
            </div>
  
            {/* الجزء القابل للسكرول في المنتصف */}
            <div className="flex-1 min-h-0 overflow-y-auto my-3 pr-1 flex flex-col gap-4">
              {/* قائمة كشف مسارات App */}
              <div className="bg-slate-800/40 p-3 sm:p-4 rounded-2xl border border-slate-800 flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-700/60 pb-2.5 gap-2">
                  <span className="text-xs font-black text-slate-200 flex items-center gap-1.5">
                    <FolderTree size={15} className="text-blue-400" />
                    {t('مسارات')} ({pagesRules.length})
                  </span>
                  
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={() => handleToggleAllPages(true)}
                      className="text-[10px] bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 px-2 py-1 rounded-lg font-bold transition-colors"
                    >
                      {t('تحديد الكل')}
                    </button>
                    <button 
                      onClick={() => handleToggleAllPages(false)}
                      className="text-[10px] bg-amber-600/20 text-amber-400 hover:bg-amber-600/30 px-2 py-1 rounded-lg font-bold transition-colors"
                    >
                      {t('إلغاء الكل')}
                    </button>
                  </div>
                </div>
  
                {/* شريط البحث */}
                <div className="relative">
                  <input
                    type="text"
                    placeholder={t('بحث')}
                    value={filterSearch}
                    onChange={(e) => setFilterSearch(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700/80 text-white pr-9 pl-3 py-1.5 rounded-xl text-xs focus:outline-none focus:border-blue-500"
                  />
                  <Search size={14} className="absolute right-3 top-2.5 text-slate-500" />
                </div>
  
                {/* المسارات */}
                <div className="flex flex-col gap-2">
                  {filteredPages.map((page) => (
                    <div 
                      key={page.id} 
                      onClick={() => togglePageCheckbox(page.id)}
                      className="flex items-center justify-between bg-slate-900/90 p-2.5 rounded-xl border border-slate-800/80 cursor-pointer hover:bg-slate-800/70 transition-all select-none"
                    >
                      <div className="flex items-center gap-2.5">
                        {page.cached ? (
                          <CheckSquare className="text-blue-500 h-5 w-5 shrink-0" />
                        ) : (
                          <Square className="text-slate-500 h-5 w-5 shrink-0" />
                        )}
                        <div>
                          <h5 className="text-xs font-bold text-slate-200">{t(page.name)}</h5>
                          <span className="text-[10px] text-slate-500 font-mono">{page.path}</span>
                        </div>
                      </div>
  
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        page.cached ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                      }`}>
                        {page.cached ? t('[✓]') : t('لحظي')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
  
              {/* قسم المصطلحات الإضافية */}
              <div className="bg-slate-800/40 p-3 sm:p-4 rounded-2xl border border-slate-800 flex flex-col gap-3">
                <label className="text-xs font-bold text-slate-300">{t('مربع إضافة مصطلحات إضافية لمنع نزولها الكاش')}</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder={t('اكتب مصطلح مثل: chat, logs, settings...')}
                    value={newKeywordInput}
                    onChange={(e) => setNewKeywordInput(e.target.value)}
                    className="flex-1 bg-slate-900 border border-slate-700 text-white px-3 py-2 rounded-xl text-xs focus:outline-none focus:border-blue-500"
                  />
                  <button
                    onClick={handleAddKeyword}
                    className="bg-blue-600 hover:bg-blue-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 transition-all shrink-0"
                  >
                    {t('إضافة مصطلح')}
                  </button>
                </div>
  
                {customKeywords.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {customKeywords.map((keyword, index) => (
                      <span key={index} className="bg-slate-900 border border-slate-700 text-blue-300 text-[11px] px-2.5 py-1 rounded-lg flex items-center gap-1.5 font-medium">
                        {keyword}
                        <button onClick={() => handleRemoveKeyword(index)} className="text-red-400 hover:text-red-300">
                          <Trash2 size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
  
            {/* الفوتر الثابت */}
            <div className="flex-none pt-3 border-t border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                {showSuccess ? (
                  <span className="text-emerald-400 flex items-center gap-1 font-bold">
                    <CheckCircle size={14} /> {t('تم التزامن')}
                  </span>
                ) : (
                  t('')
                )}
              </span>
  
              <button
                onClick={handleManualSync}
                disabled={isSyncing}
                className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-xl text-xs font-black transition-all flex items-center gap-2 shadow-md disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{t('تزامن الآن')}</span>
              </button>
            </div>
  
          </div>
        </div>
      )}
    </>
  );
}