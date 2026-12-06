'use client';

import { useState, useEffect, useRef, Suspense, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { auth, db } from '@/lib/firebase'; 
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { useToast } from '@/app/hooks/use-toast';
import { Loader2, MapPin, Search, LocateFixed, AlertTriangle, ExternalLink } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/components/language-switcher';
import { useBackgroundLocation } from '@/app/background-location/location-disclosure';

const DEFAULT_FALLBACK_CENTER = { lat: 30.0444, lng: 31.2357 };

function MapContent() {
  const router = useRouter();
  const { toast } = useToast();
  const [user, setUser] = useState<User | null>(null);
  const { t, language } = useLanguage();
  const { ensureForegroundLocation, requestBackgroundLocation } = useBackgroundLocation();
  const isRtl = language === 'ar';
  
  const mapRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mapInstanceRef = useRef<google.maps.Map | null>(null);

  const [mapInstance, setMapInstance] = useState<google.maps.Map | null>(null);
  const [markerInstance, setMarkerInstance] = useState<google.maps.marker.AdvancedMarkerElement | google.maps.Marker | null>(null);
  const [markerPos, setMarkerPos] = useState<google.maps.LatLngLiteral | null>(null);
  const [address, setAddress] = useState<string>("");
  
  const [hasMovedLocation, setHasMovedLocation] = useState(false);
  
  const [isSaving, setIsSaving] = useState(false);
  const [isLocating, setIsLocating] = useState(true);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const fetchAddress = useCallback(async (coords: google.maps.LatLngLiteral) => {
    if (typeof window !== 'undefined' && window.google && window.google.maps) {
      try {
        const geocodingLib = await window.google.maps.importLibrary("geocoding") as google.maps.GeocodingLibrary;
        const geocoder = new geocodingLib.Geocoder();
        geocoder.geocode({ location: coords, language: language || 'ar' }, (results, status) => {
          if (status === 'OK' && results?.[0]) {
            setAddress(results[0].formatted_address);
          }
        });
      } catch (e) {
        console.error("Geocoder error:", e);
      }
    }
  }, [language]);

  // استرجاع الدقة مع التحقق من تفعيل الـ GPS ومنع التعليق
  const runGeolocationLookup = useCallback((map?: google.maps.Map) => {
    setIsLocating(true);
    
    const timer = setTimeout(() => {
      setIsLocating((locating) => {
        if (locating) {
          setMarkerPos(DEFAULT_FALLBACK_CENTER);
          fetchAddress(DEFAULT_FALLBACK_CENTER);
          setHasMovedLocation(false);
          const activeMap = map || mapInstanceRef.current;
          if (activeMap) {
            activeMap.panTo(DEFAULT_FALLBACK_CENTER);
          }
          toast({
            variant: 'destructive',
            title: t("تنبيه"),
            description: t("تعذر الحصول على موقعك تلقائياً، يرجى التأكد من تفعيل الـ GPS.")
          });
          return false;
        }
        return locating;
      });
    }, 10000);

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(timer);
          const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setMarkerPos(coords);
          fetchAddress(coords);
          setHasMovedLocation(false); 
          setIsLocating(false);
          const activeMap = map || mapInstanceRef.current;
          if (activeMap) {
            activeMap.panTo(coords);
          }
        },
        (error) => {
          clearTimeout(timer);
          console.warn("Geolocation error:", error);
          setMarkerPos(DEFAULT_FALLBACK_CENTER);
          fetchAddress(DEFAULT_FALLBACK_CENTER);
          setHasMovedLocation(false);
          setIsLocating(false);
          const activeMap = map || mapInstanceRef.current;
          if (activeMap) {
            activeMap.panTo(DEFAULT_FALLBACK_CENTER);
          }
          toast({
            variant: 'destructive',
            title: t("خدمة الموقع مغلقة"),
            description: t("يرجى تفعيل الـ GPS أو اختيار موقعك يدويًا على الخريطة.")
          });
        },
        { timeout: 9000, enableHighAccuracy: true, maximumAge: 0 }
      );
    } else {
      clearTimeout(timer);
      setMarkerPos(DEFAULT_FALLBACK_CENTER);
      fetchAddress(DEFAULT_FALLBACK_CENTER);
      setHasMovedLocation(false);
      setIsLocating(false);
      toast({
        variant: 'destructive',
        title: t("خطأ"),
        description: t("متصفحك لا يدعم تحديد الموقع الجغرافي")
      });
    }
  }, [fetchAddress, toast, t]);

  const getMyLocation = useCallback((map?: google.maps.Map) => {
    setIsLocating(true);
    ensureForegroundLocation(() => {
      runGeolocationLookup(map);
    });
  }, [ensureForegroundLocation, runGeolocationLookup]);

  useEffect(() => {
    let isMounted = true;
    const initMap = async () => {
      if (mapRef.current && !mapInstanceRef.current && window.google && window.google.maps) {
        try {
          const { Map } = await window.google.maps.importLibrary("maps") as google.maps.MapsLibrary;
          const map = new Map(mapRef.current, {
            center: DEFAULT_FALLBACK_CENTER,
            zoom: 15,
            disableDefaultUI: true,
            mapId: 'DEMO_MAP_ID',
          });

          map.addListener('click', (e: google.maps.MapMouseEvent) => {
            if (e.latLng) {
              const lat = e.latLng.lat();
              const lng = e.latLng.lng();
              const newPos = { lat, lng };
              setMarkerPos(newPos);
              fetchAddress(newPos);
              setHasMovedLocation(true); 
            }
          });

          if (isMounted) {
            mapInstanceRef.current = map;
            setMapInstance(map);
            getMyLocation(map);
          }
        } catch (error) {
          console.error("Error loading maps library:", error);
        }
      }
    };

    initMap();

    return () => {
      isMounted = false;
    };
  }, [fetchAddress, getMyLocation]);

  useEffect(() => {
    if (mapInstance && window.google && window.google.maps && markerPos) {
      if (markerInstance) {
        if ('setMap' in markerInstance) {
          (markerInstance as google.maps.Marker).setMap(null);
        } else if (markerInstance.map) {
          markerInstance.map = null;
        }
      }

      let newMarker: any = null;
      if (window.google.maps.marker && window.google.maps.marker.AdvancedMarkerElement) {
        const pinElement = document.createElement('div');
        pinElement.innerHTML = `
          <div class="relative flex items-center justify-center">
            <div class="absolute w-12 h-12 bg-sky-500/30 rounded-full animate-ping" style="animation-duration: 1.4s;"></div>
            <div class="w-6 h-6 bg-sky-500 border-2 border-white rounded-full shadow-2xl flex items-center justify-center">
              <div class="w-2 h-2 bg-white rounded-full"></div>
            </div>
          </div>
        `;
        newMarker = new window.google.maps.marker.AdvancedMarkerElement({
          map: mapInstance,
          position: markerPos,
          content: pinElement,
        });
      } else {
        newMarker = new window.google.maps.Marker({
          map: mapInstance,
          position: markerPos,
          icon: {
            path: window.google.maps.SymbolPath.CIRCLE,
            scale: 8,
            fillColor: '#0ea5e9',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
          },
        });
      }

      setMarkerInstance(newMarker);
      mapInstance.panTo(markerPos);
    }
  }, [mapInstance, markerPos]);

  useEffect(() => {
    let autocomplete: google.maps.places.Autocomplete | null = null;
    let listener: google.maps.MapsEventListener | null = null;

    const initAutocomplete = async () => {
      if (
        typeof window !== 'undefined' &&
        window.google &&
        window.google.maps &&
        searchInputRef.current
      ) {
        try {
          let PlacesLib: any = window.google.maps.places;
          if (!PlacesLib?.Autocomplete && window.google.maps.importLibrary) {
            PlacesLib = await window.google.maps.importLibrary("places");
          }
          if (PlacesLib?.Autocomplete) {
            autocomplete = new PlacesLib.Autocomplete(searchInputRef.current, {
              fields: ['geometry', 'formatted_address', 'name']
            });
            listener = autocomplete.addListener('place_changed', () => {
              const place = autocomplete?.getPlace();
              if (place && place.geometry && place.geometry.location) {
                const coords = {
                  lat: place.geometry.location.lat(),
                  lng: place.geometry.location.lng()
                };
                setMarkerPos(coords);
                setAddress(place.formatted_address || place.name || t("موقع"));
                setHasMovedLocation(true); 
              }
            });
          }
        } catch (err) {
          console.error("Autocomplete error:", err);
        }
      }
    };

    const timer = setTimeout(initAutocomplete, 1500);

    return () => {
      clearTimeout(timer);
      if (listener && window.google?.maps?.event) {
        window.google.maps.event.removeListener(listener);
      }
    };
  }, [t]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => { 
      if (u) setUser(u); 
    });
    return () => unsubscribe();
  }, []);

  const persistLocationToDb = useCallback(async () => {
    const currentUser = user || auth.currentUser;
    if (!currentUser || !markerPos) {
      setIsSaving(false);
      return;
    }

    setIsSaving(true);
    try {
      const userRef = doc(db, 'users', currentUser.uid);
      await updateDoc(userRef, {
        tomorrowsLocation: {
          lat: markerPos.lat,
          lng: markerPos.lng,
          address: address || t("موقع"),
          scheduledAt: serverTimestamp()
        }
      });

      toast({ title: t('تم تحديد موقعك للغد ✅') });
      router.push('/lawyer/dashboard');
    } catch (error) {
      console.error("Save Error:", error);
      toast({ variant: 'destructive', title: t('فشل الحفظ في قاعدة البيانات') });
    } finally { 
      setIsSaving(false); 
    }
  }, [user, markerPos, address, t, toast, router]);

  const handleSaveLocation = () => {
    const currentUser = user || auth.currentUser;
    if (!currentUser || !markerPos || !hasMovedLocation) return;

    setShowConfirmModal(false);
    requestBackgroundLocation(
      () => {
        void persistLocationToDb();
      },
      { skipNativeSettingsOnAccept: true }
    );
  };

  // دالة فتح جوجل مابس مباشرة بدلاً من أي صفحة أوفلاين
  const openInGoogleMaps = () => {
    if (markerPos) {
      const url = `https://www.google.com/maps/search/?api=1&query=${markerPos.lat},${markerPos.lng}`;
      window.open(url, '_blank');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-8 pt-2" dir={isRtl ? "rtl" : "ltr"}>
      <div className="max-w-md mx-auto px-4 space-y-4">
        <Card className="rounded-[2.5rem] overflow-hidden border-none shadow-2xl bg-white relative">
          
          <div className="absolute top-6 left-1/2 -translate-x-1/2 z-[50] w-[90%]">
            <div className="relative shadow-xl rounded-2xl overflow-hidden bg-white border border-slate-100">
              <Search className={`absolute ${isRtl ? 'right-4' : 'left-4'} top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5`} />
              <input
                ref={searchInputRef}
                type="text"
                placeholder={t("بحث")}
                className={`w-full h-14 ${isRtl ? 'pr-12 pl-6 text-right' : 'pl-12 pr-6 text-left'} outline-none font-bold text-slate-700 bg-transparent text-sm`}
              />
            </div>
          </div>

          <div className="relative w-full h-[50vh] min-h-[350px] max-h-[500px]">
            {isLocating && (
              <div className="absolute inset-0 w-full h-full flex items-center justify-center bg-slate-100/80 z-20">
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="animate-spin h-8 w-8 text-sky-500" />
                  <p className="text-xs font-bold text-slate-500">{t("جاري تحديد الموقع")}</p>
                </div>
              </div>
            )}
            
            <div ref={mapRef} className="w-full h-full" />

            {/* زر فتح الموقع في Google Maps */}
            <button 
              onClick={openInGoogleMaps}
              className={`absolute top-24 ${isRtl ? 'left-6' : 'right-6'} bg-white p-3 rounded-full shadow-2xl z-30 border border-slate-200 active:scale-95 transition-all hover:bg-slate-50`}
              title={t("فتح في Google Maps")}
            >
              <ExternalLink className="text-sky-500 w-5 h-5" />
            </button>

            <button 
              onClick={() => getMyLocation()}
              className={`absolute bottom-6 ${isRtl ? 'left-6' : 'right-6'} bg-white p-3 rounded-full shadow-2xl z-30 border border-slate-200 active:scale-95 transition-all hover:bg-slate-50`}
              title={t("تحديد موقعي")}
            >
              <LocateFixed className="text-sky-500 w-6 h-6" />
            </button>
          </div>

          <div className="p-6 space-y-4 bg-white">
            <div className={`flex items-start gap-3 p-4 rounded-2xl border transition-all ${hasMovedLocation ? 'bg-sky-50/50 border-sky-200 shadow-sm shadow-sky-100' : 'bg-slate-50 border-slate-200'}`}>
              <MapPin className={`h-5 w-5 mt-1 shrink-0 ${hasMovedLocation ? 'text-sky-500' : 'text-slate-400'}`} />
              <div className={`${isRtl ? 'text-right' : 'text-left'} flex-1 overflow-hidden`}>
                <p className={`text-[10px] font-black ${hasMovedLocation ? 'text-sky-600' : 'text-slate-500'}`}>
                  {hasMovedLocation ? t("موقع غداً") : t("موقع غداً قم بتحريك الموقع لتفعيله")}
                </p>
                <p className="text-xs font-bold text-slate-800 truncate">{address || t("جاري تحديد الموقع")}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Button 
                onClick={() => setShowConfirmModal(true)} 
                disabled={isSaving || !hasMovedLocation} 
                className={`h-14 rounded-2xl font-black text-white shadow-lg transition-all ${!hasMovedLocation ? 'bg-slate-300 opacity-60 cursor-not-allowed hover:bg-slate-300 shadow-none' : 'bg-sky-500 hover:bg-sky-600'}`}
              >
                {isSaving ? <Loader2 className="animate-spin" /> : t("حفظ")}
              </Button>
              <Button 
                variant="outline" 
                onClick={() => router.back()} 
                className="h-14 rounded-2xl font-bold border-slate-200 hover:bg-slate-100 transition-all text-slate-700"
              >
                {t("رجوع")}
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fadeIn" dir={isRtl ? "rtl" : "ltr"}>
          <div className={`bg-white rounded-[2rem] shadow-2xl max-w-sm w-full p-6 ${isRtl ? 'text-right' : 'text-left'} space-y-5 border border-slate-100`}>
            <div className={`flex items-center gap-3 ${isRtl ? 'flex-row' : 'flex-row'}`}>
              <div className="w-12 h-12 rounded-2xl bg-amber-50 flex items-center justify-center text-amber-600 shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-slate-800 text-base">{t("تأكيد تحديد موقع الغد")}</h3>
                <p className="text-xs text-slate-400 font-medium">{t("تنبيه هام")}</p>
              </div>
            </div>

            <p className="text-slate-600 text-sm font-bold leading-relaxed bg-slate-50 p-4 rounded-2xl border border-slate-100">
              {t("هل أنت متأكد من تحديد موقع الغد؟ لا يمكن التراجع عنه وسيتم مسحه بعد منتصف الليل وفي حالة العدول عنه لا تقبل طلبات او تقدم عروض علي مهام الزملاء والتزم بالأمانة المهنية")}
            </p>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <Button
                onClick={handleSaveLocation}
                disabled={isSaving}
                className="h-12 bg-sky-500 hover:bg-sky-600 rounded-xl font-bold text-white shadow-md"
              >
                {isSaving ? <Loader2 className="animate-spin" /> : t("تأكيد و حفظ")}
              </Button>
              <Button
                variant="outline"
                onClick={() => setShowConfirmModal(false)}
                className="h-12 rounded-xl font-bold border-slate-200 text-slate-700 hover:bg-slate-100"
              >
                {t("إلغاء")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SetLocationPage() {
  return (
    <Suspense fallback={<div className="h-screen flex items-center justify-center"><Loader2 className="animate-spin text-sky-500 w-10 h-10" /></div>}>
      <MapContent />
    </Suspense>
  );
}