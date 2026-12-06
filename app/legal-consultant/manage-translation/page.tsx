'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useUser, useFirestore } from '@/app/firebase/provider';
import { collection, getDocs, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { useLanguage } from '@/components/language-switcher';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Loader2, Save, UploadCloud, ArrowRight, Languages, Plus, Trash2, Search, FileText } from 'lucide-react';
import { useToast } from '@/app/hooks/use-toast';

interface TranslationItem {
  id: string;
  ar: string;
  en: string;
}

export default function ManageTranslationPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { user, isUserLoading } = useUser();
  const db = useFirestore();
  const { language } = useLanguage();

  const [translations, setTranslations] = useState<TranslationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // حقول إضافة مصطلح جديد
  const [newAr, setNewAr] = useState('');
  const [newEn, setNewEn] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  // تحديد الاتجاه بناءً على اللغة الحالية
  const currentDir = language === 'ar' ? 'rtl' : 'ltr';

  // جلب البيانات من قاعدة بيانات Firestore
  const fetchTranslations = async () => {
    if (!db) return;
    setLoading(true);
    try {
      const querySnapshot = await getDocs(collection(db, 'manage_translation'));
      const items: TranslationItem[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        items.push({
          id: docSnap.id,
          ar: data.ar || '',
          en: data.en || '',
        });
      });

      if (items.length > 0) {
        setTranslations(items);
      } else {
        try {
          const res = await fetch('/extracted_translations.json');
          if (res.ok) {
            const extractedData: TranslationItem[] = await res.json();
            setTranslations(extractedData);
          }
        } catch (e) {
          setTranslations([]);
        }
      }
    } catch (error) {
      console.error("Error fetching translations:", error);
      toast({ variant: 'destructive', title: "خطأ في جلب الترجمات" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user && db) {
      fetchTranslations();
    }
  }, [user, db]);

  // فلترة وترتيب النتائج تصاعدياً بالحروف المتسلسلة
  const filteredTranslations = useMemo(() => {
    if (!searchQuery || searchQuery.trim() === '') return translations;
    const q = searchQuery.toLowerCase().trim();
    
    const filtered = translations.filter((item) => {
      const arVal = (item.ar || '').toLowerCase().trim();
      const enVal = (item.en || '').toLowerCase().trim();
      return arVal.startsWith(q) || enVal.startsWith(q) || arVal.includes(q) || enVal.includes(q);
    });

    return filtered.sort((a, b) => {
      const aAr = (a.ar || '').toLowerCase();
      const bAr = (b.ar || '').toLowerCase();
      const aStarts = aAr.startsWith(q) ? 0 : 1;
      const bStarts = bAr.startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return aAr.localeCompare(bAr);
    });
  }, [translations, searchQuery]);

  if (isUserLoading) {
    return <div className="flex h-screen items-center justify-center"><Loader2  className="animate-spin rounded-full h-8 w-8 border-b-2 border-black" /></div>;
  }

  if (!user) {
    router.replace('/login');
    return null;
  }

  const handleImportExtractedFiles = async () => {
    try {
      setLoading(true);
      const res = await fetch('/extracted_translations.json');
      if (!res.ok) {
        throw new Error("لم يتم العثور على ملف النصوص المستخرجة. شغّل السكريبت أولاً!");
      }
      const extractedData: TranslationItem[] = await res.json();
      
      setTranslations(prev => {
        const existingArs = new Set(prev.map(p => p.ar.trim().toLowerCase()));
        const newItemsFiltered = extractedData.filter(item => !existingArs.has(item.ar.trim().toLowerCase()));
        return [...newItemsFiltered, ...prev];
      });

      toast({ title: `تم تحميل ودمج النصوص المستخرجة بنجاح!` });
    } catch (error: any) {
      console.error("Import error:", error);
      toast({ variant: 'destructive', title: error.message || "فشل استيراد النصوص المستخرجة" });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAllToFirestore = async () => {
    if (!db) return;
    try {
      setLoading(true);
      for (const item of translations) {
        const safeId = item.id && !item.id.startsWith('txt_') ? item.id : item.ar.trim().replace(/\s+/g, '_').substring(0, 30);
        const docRef = doc(db, 'manage_translation', safeId || `key_${Math.random()}`);
        await setDoc(docRef, { ar: item.ar, en: item.en }, { merge: true });
      }
      toast({ title: "تم حفظ وتخزين القاموس بالكامل في قاعدة البيانات بنجاح!" });
      fetchTranslations();
    } catch (error) {
      console.error("Error saving all:", error);
      toast({ variant: 'destructive', title: "خطأ أثناء حفظ القاموس" });
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (id: string, field: 'ar' | 'en', value: string) => {
    setTranslations(prev => 
      prev.map(item => item.id === id ? { ...item, [field]: value } : item)
    );
  };

  const handleSaveItem = async (item: TranslationItem) => {
    if (!db) return;
    setSavingId(item.id);
    try {
      const safeId = item.id && !item.id.startsWith('txt_') ? item.id : item.ar.trim().replace(/\s+/g, '_').substring(0, 30);
      const docRef = doc(db, 'manage_translation', safeId);
      await setDoc(docRef, { ar: item.ar, en: item.en }, { merge: true });
      toast({ title: "تم حفظ المصطلح بنجاح" });
    } catch (error) {
      console.error("Error saving translation:", error);
      toast({ variant: 'destructive', title: "خطأ في الحفظ" });
    } finally {
      setSavingId(null);
    }
  };

  const handleAddNewItem = async () => {
    if (!db || !newAr.trim()) {
      toast({ variant: 'destructive', title: "يجب إدخال النص العربي على الأقل" });
      return;
    }

    const exists = translations.some(
      (item) => item.ar.trim().toLowerCase() === newAr.trim().toLowerCase()
    );

    if (exists) {
      toast({ variant: 'destructive', title: "المصطلح موجود بالفعل في القاموس!" });
      return;
    }

    setIsAdding(true);
    try {
      const formattedKey = newAr.trim().replace(/\s+/g, '_').substring(0, 30);
      const docRef = doc(db, 'manage_translation', formattedKey);
      await setDoc(docRef, { ar: newAr.trim(), en: newEn.trim() });
      
      toast({ title: "تم إضافة المصطلح الجديد بنجاح" });
      setNewAr('');
      setNewEn('');
      fetchTranslations();
    } catch (error) {
      console.error("Error adding translation:", error);
      toast({ variant: 'destructive', title: "خطأ في الإضافة" });
    } finally {
      setIsAdding(false);
    }
  };

  const handleDeleteItem = async (id: string) => {
    if (!db || !confirm(`هل أنت متأكد من حذف هذا المصطلح؟`)) return;
    try {
      if (!id.startsWith('txt_')) {
        await deleteDoc(doc(db, 'manage_translation', id));
      }
      setTranslations(prev => prev.filter(item => item.id !== id));
      toast({ title: "تم الحذف بنجاح" });
    } catch (error) {
      console.error("Error deleting:", error);
      toast({ variant: 'destructive', title: "خطأ في الحذف" });
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] p-6 pt-24" dir={currentDir}>
      <div className="max-w-5xl mx-auto">
        
        {/* رأس الصفحة */}
        <div className="mb-8 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="flex items-center gap-2 text-indigo-600 mb-1">
              <Languages size={28} />
              <h1 className="text-2xl font-black text-slate-800">إدارة ترجمات المنصة الذكية</h1>
            </div>
            <p className="text-slate-500 text-sm font-bold">استخرج النصوص، راجعها، أضف الترجمة الإنجليزية، واحفظها بضغطة زر.</p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <Button 
              onClick={handleImportExtractedFiles} 
              variant="outline"
              className="flex items-center gap-2 border-indigo-200 text-indigo-600 hover:bg-indigo-50 font-bold rounded-xl"
            >
              <FileText size={18} />
              تحميل النصوص المستخرجة
            </Button>
            <Button 
              onClick={handleSaveAllToFirestore} 
              className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm"
            >
              <UploadCloud size={18} />
              حفظ الكل في قاعدة البيانات
            </Button>
            <Button 
              onClick={() => router.push('/legal-consultant/dashboard')} 
              variant="ghost"
              className="flex items-center gap-2 font-bold text-slate-600"
            >
              <ArrowRight size={18} />
              العودة
            </Button>
          </div>
        </div>

        {/* خانة البحث الفوري والتصفية بالحروف */}
        <Card className="border-none shadow-sm rounded-3xl bg-white p-4 mb-6">
          <div className="relative flex items-center">
            <Search className={`absolute ${currentDir === 'rtl' ? 'right-4' : 'left-4'} text-slate-400`} size={20} />
            <Input 
              placeholder="ابحث بالحروف المتسلسلة (ستظهر نتائج البحث مستقلة فوراً هنا)..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={`w-full ${currentDir === 'rtl' ? 'pr-12 pl-4' : 'pl-12 pr-4'} py-3 rounded-2xl border-slate-100 bg-slate-50 font-bold text-slate-700 focus:bg-white transition-all`}
            />
          </div>
        </Card>

        {/* إضافة مصطلح جديد */}
        <Card className="border-none shadow-sm rounded-3xl bg-white p-6 mb-6 space-y-4">
          <div className="flex items-center">
            <div className="w-10 h-10 rounded-full bg-indigo-600 flex items-center justify-center text-white shadow-md shrink-0">
              <Plus size={22} />
            </div>
          </div>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input 
              placeholder="النص بالعربية" 
              value={newAr}
              onChange={(e) => setNewAr(e.target.value)}
              className="rounded-2xl border-slate-200 p-4 font-bold text-slate-700 bg-slate-50 focus:bg-white"
              dir="rtl"
            />
            <Input 
              placeholder="النص بالإنجليزية" 
              value={newEn}
              onChange={(e) => setNewEn(e.target.value)}
              className="rounded-2xl border-slate-200 p-4 font-bold text-slate-700 bg-slate-50 focus:bg-white"
              dir="ltr"
            />
          </div>

          <div className="flex justify-end">
            <Button 
              onClick={handleAddNewItem}
              disabled={isAdding}
              className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-bold px-6 py-3 gap-2 shadow-sm"
            >
              {isAdding ? <Loader2  className="animate-spin rounded-full h-4 w-4 border-b-2 border-black" /> : <Plus size={18} />}
              إضافة وحفظ
            </Button>
          </div>
        </Card>

        {/* منطقة عرض البيانات: إذا كان هناك بحث نشط، تُخفى القائمة الكاملة وتظهر ماب مستقلة لنتائج البحث فقط */}
        <Card className="border-none shadow-sm rounded-3xl bg-white overflow-hidden p-6">
          {loading ? (
            <div className="flex py-20 items-center justify-center">
              <Loader2  className="animate-spin rounded-full h-8 w-8 border-b-2 border-black" />
            </div>
          ) : searchQuery.trim() !== '' ? (
            /* --- عرض ماب مستقلة خاصة بنتائج البحث فقط وإخفاء القائمة الكبيرة --- */
            <div>
              <div className="mb-4 pb-2 border-b border-slate-100 flex justify-between items-center">
                <span className="text-xs font-black text-indigo-600 bg-indigo-50 px-3 py-1.5 rounded-xl">
                  نتائج البحث الحالية ({filteredTranslations.length})
                </span>
                <Button 
                  size="sm" 
                  variant="ghost" 
                  onClick={() => setSearchQuery('')}
                  className="text-xs text-slate-500 hover:text-rose-500 font-bold"
                >
                  إلغاء البحث والعودة للقائمة
                </Button>
              </div>

              {filteredTranslations.length === 0 ? (
                <div className="py-16 text-center text-slate-400 font-bold text-sm">
                  لا توجد أي مصطلحات مطابقة للحروف المدخلة.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredTranslations.map((item) => (
                    <div key={item.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 flex flex-col sm:flex-row items-center gap-3">
                      <div className="w-full sm:w-1/2">
                        <Input 
                          value={item.ar} 
                          onChange={(e) => handleInputChange(item.id, 'ar', e.target.value)}
                          className="rounded-xl border-slate-200 font-bold text-slate-700 bg-white"
                          dir="rtl"
                        />
                      </div>
                      <div className="w-full sm:w-1/2">
                        <Input 
                          value={item.en} 
                          placeholder="اكتب الترجمة الإنجليزية..."
                          onChange={(e) => handleInputChange(item.id, 'en', e.target.value)}
                          className="rounded-xl border-slate-200 font-bold text-slate-700 bg-white"
                          dir="ltr"
                        />
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button 
                          size="sm"
                          onClick={() => handleSaveItem(item)}
                          disabled={savingId === item.id}
                          className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold px-3 gap-1 shadow-sm"
                        >
                          {savingId === item.id ? <Loader2  className="animate-spin rounded-full h-4 w-4 border-b-2 border-black" /> : <Save size={14} />}
                          حفظ
                        </Button>
                        <Button 
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDeleteItem(item.id)}
                          className="text-rose-500 hover:bg-rose-50 rounded-xl px-2"
                        >
                          <Trash2 size={16} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* --- القائمة الكاملة العادية في حالة عدم البحث --- */
            translations.length === 0 ? (
              <div className="py-16 text-center text-slate-400 font-bold text-sm">
                القاموس فارغ حالياً، قم بتحميل النصوص المستخرجة أو أضف مصطلحات جديدة.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className={`w-full ${currentDir === 'rtl' ? 'text-right' : 'text-left'} border-collapse`}>
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-400 text-xs font-black uppercase tracking-wider">
                      <th className="py-4 px-4">النص بالعربية (Arabic)</th>
                      <th className="py-4 px-4">النص بالإنجليزية (English)</th>
                      <th className="py-4 px-4 text-center">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {translations.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="py-4 px-4">
                          <Input 
                            value={item.ar} 
                            onChange={(e) => handleInputChange(item.id, 'ar', e.target.value)}
                            className="rounded-xl border-slate-200 font-bold text-slate-700 bg-white"
                            dir="rtl"
                          />
                        </td>
                        <td className="py-4 px-4">
                          <Input 
                            value={item.en} 
                            placeholder="اكتب الترجمة الإنجليزية هنا..."
                            onChange={(e) => handleInputChange(item.id, 'en', e.target.value)}
                            className="rounded-xl border-slate-200 font-bold text-slate-700 bg-white"
                            dir="ltr"
                          />
                        </td>
                        <td className="py-4 px-4 text-center flex items-center justify-center gap-2">
                          <Button 
                            size="sm"
                            onClick={() => handleSaveItem(item)}
                            disabled={savingId === item.id}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold px-3 gap-1 shadow-sm"
                          >
                            {savingId === item.id ? <Loader2  className="animate-spin rounded-full h-4 w-4 border-b-2 border-black" /> : <Save size={14} />}
                            حفظ
                          </Button>
                          <Button 
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDeleteItem(item.id)}
                            className="text-rose-500 hover:bg-rose-50 rounded-xl px-2"
                          >
                            <Trash2 size={16} />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </Card>

      </div>
    </div>
  );
}