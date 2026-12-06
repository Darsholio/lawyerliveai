"use client"

import * as React from "react"
import { useToast } from "../../app/hooks/use-toast"
import { useRouter } from "next/navigation"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "./toast"
import { playNotificationSoundLoop } from "@/lib/audio"
import { useLanguage } from "@/components/language-switcher" // استدعاء هوك اللغة

export function Toaster() {
  const { toasts, dismiss } = useToast()
  const router = useRouter()
  const { t, language } = useLanguage() // تفعيل اللغة الحالية
  const activeSoundStopper = React.useRef<(() => void) | null>(null)
  const [jellyToastId, setJellyToastId] = React.useState<string | null>(null) // حالة تأثير الجيلي للتوست

  const uniqueToasts = React.useMemo(() => {
    const seen = new Set()
    return toasts.filter((toast) => {
      const identifier = `${toast.title}-${toast.description}`
      if (seen.has(identifier)) {
        return false
      }
      seen.add(identifier)
      return true
    }).slice(0, 1)
  }, [toasts])

  React.useEffect(() => {
    const latestToast = uniqueToasts[0]
    const shouldPlaySound = latestToast?.playSound === true

    if (latestToast && shouldPlaySound) {
      if (activeSoundStopper.current) {
        activeSoundStopper.current()
      }
      const { stop } = playNotificationSoundLoop(3, 2000, latestToast.id)
      activeSoundStopper.current = stop
    }
    
    return () => {
      if (activeSoundStopper.current) {
        activeSoundStopper.current()
        activeSoundStopper.current = null
      }
    }
  }, [uniqueToasts])

  const handleInteraction = () => {
    if (activeSoundStopper.current) {
      activeSoundStopper.current()
      activeSoundStopper.current = null
    }
  }

  return (
    <ToastProvider>
      {uniqueToasts.map(function ({ id, title, description, action, ...props }: any) {
        const isJelly = jellyToastId === id

        return (
          <Toast 
            key={id} 
            {...props}
            onMouseEnter={handleInteraction}
            onPointerDown={() => {
              handleInteraction();
              setJellyToastId(id);
            }}
            onPointerCancel={() => setJellyToastId(null)}
            onPointerUp={() => setJellyToastId(null)}
            style={{
              transform: isJelly ? 'scale3d(0.88, 1.15, 1) translateY(-2px)' : 'scale3d(1, 1, 1) translateY(0px)',
              transition: 'transform 0.25s cubic-bezier(0.25, 1.56, 0.6, 1)'
            }}
            onClick={async () => {
              handleInteraction();
              dismiss(id);
              
              try {
                const currentRole = props.userData?.userType || localStorage.getItem('userType') || 'client';
                const n = props.notificationData || {};

                if (n.type === 'issue_report' || n.title?.includes(t('بلاغ جديد من '))) {
                  if (currentRole === 'admin' || currentRole === 'owner') {
                      router.push('/messages');
                      return;
                  }
                }

                if (n.type === 'new_user_alert' || n.title?.includes(t('تسجيل مستخدم جديد'))) {
                  if (currentRole === 'admin' || currentRole === 'owner') {
                      router.push('/legal-consultant/users');
                      return;
                  }
                }
                
                if (n.type === 'admin_signup_request'|| n.title?.includes(t('طلب تسجيل حساب مدير'))) {
                  if (currentRole === 'admin' || currentRole === 'owner') {
                      router.push('/legal-consultant/admin-accounts-review'); 
                      return;
                  }
              }

                if (n.type === 'direct_admin_message' || n.type === 'new_message' || n.type === 'issue_report' || n.type === 'owner_issue_report' || n.title?.includes(t('رسالة جديدة')) || n.title?.includes(t('رسالة مباشرة من الإدارة')) || n.title?.includes(t('بلاغ'))) {
                    router.push('/messages');
                    return;
                }

                if (n.type === 'schedule_update' || n.type === 'new_reminder' || n.title?.includes('الأجندة')) {
                    router.push('/lawyer/agenda');
                    return;
                }

                if (n.type === 'wallet_credited' || n.type === 'payout_rejected' || n.type === 'payout_approved') {
                    if (currentRole === 'lawyer' || currentRole === 'admin' || currentRole === 'owner') {
                        router.push('/payments');
                        return;
                    }
                }

                if (n.requestId) {
                  if (currentRole === 'lawyer') {
                      if (n.type === 'colleague_request' || n.type === 'new_offer_from_colleague' || n.title === t('طلب خدمة من زميل') || n.title?.includes(t('عرض جديد على مهمتك'))) {
                          router.push(`/lawyer/colleagues?requestId=${n.requestId}`);
                      } else if (n.type === 'new_comment' || n.title?.includes(t('تعليق جديد'))) {
                          router.push(`/lawyer/colleagues?requestId=${n.requestId}`);
                      } else if (n.type === 'unread_chat_message' || n.type === 'chat_opened' || n.title?.includes(t('محادثة'))) {
                          router.push(`/chat/${n.requestId}`);
                      } else if (n.type === 'emergency_offer_accepted' || n.type === 'emergency_request' || n.type === 'emergency_update') {
                          router.push(`/lawyer/emergency?openId=${n.requestId}`);
                      } else if (n.type === 'new_consultation' || n.title?.includes(t('استشارة'))) {
                          router.push('/lawyer/tasks');
                      } else {
                          return;
                      }
                  } else if (currentRole === 'admin' || currentRole === 'owner') {
                      router.push('/admin/dashboard');
                  } else if (currentRole === 'client') {
                      router.push('/client/dashboard');
                  }
                } else {
                    return;
                }
              } catch (err) {
                  console.error("Error handling notification click:", err);
              }
            }}
            // استخدام الاتجاه الديناميكي والمحاذاة بناءً على اللغة
            className={`rounded-[1.5rem] border-none shadow-2xl bg-white/95 backdrop-blur-md p-4 cursor-pointer hover:bg-slate-50/85 transition-colors ${
              language === 'ar' ? 'text-right' : 'text-left'
            }`}
            dir={language === 'ar' ? 'rtl' : 'ltr'}
          >
            <div className="grid gap-1 w-full overflow-hidden">
              {title && (
                <ToastTitle className="flex items-center gap-2 font-black text-slate-900 text-sm leading-tight">
                  <span className="leading-tight">{title}</span>
                </ToastTitle>
              )}
              {description && (
                <ToastDescription className={`font-bold text-slate-500 text-xs line-clamp-2 overflow-hidden text-ellipsis ${
                  language === 'ar' ? 'pl-4' : 'pr-4'
                }`}>
                  {description}
                </ToastDescription>
              )}
            </div>
            {action}
            <ToastClose 
              onClick={(e) => { e.stopPropagation(); handleInteraction(); dismiss(id); }} 
              className={`text-slate-400 hover:text-slate-900 absolute top-2 ${
                language === 'ar' ? 'left-2' : 'right-2'
              }`} 
            />
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}