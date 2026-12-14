"use client";

import React from "react";
import Link from "next/link";
import { useLanguage } from "@/components/language-switcher";

export default function PrivacyPolicyPage() {
  const { language } = useLanguage();
  const isEnglish = language === "en";
  const tx = (ar: string, en: string): string => (isEnglish ? en : ar);
  const alignClass = isEnglish ? "text-left" : "text-right";

  return (
    <main
      dir={isEnglish ? "ltr" : "rtl"}
      className={`min-h-screen bg-neutral-950 text-neutral-100 py-12 px-4 sm:px-6 lg:px-8 ${alignClass}`}
    >
      <div
        dir={isEnglish ? "ltr" : "rtl"}
        className={`max-w-4xl mx-auto bg-neutral-900 border border-neutral-800 rounded-2xl p-6 sm:p-10 shadow-xl space-y-8 ${alignClass}`}
      >
        <header className={`border-b border-neutral-800 pb-6 space-y-3 ${alignClass}`}>
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
              {tx("الخصوصية والشؤون القانونية", "Legal & Privacy")}
            </span>
            <Link
              href="/"
              className="text-sm text-neutral-400 hover:text-white transition-colors"
            >
              {tx("العودة إلى الرئيسية", "Back to Home")}
            </Link>
          </div>

          <h1 className={`text-3xl sm:text-4xl font-bold text-white ${alignClass}`}>
            {tx("سياسة الخصوصية", "Privacy Policy")}
          </h1>

          <p className={`text-sm text-neutral-400 ${alignClass}`}>
            {tx(
              "آخر تحديث: نوفمبر 2026 — منصة محامي لايڤ AI",
              "Last updated: November 2026 — LawyerLiveAI"
            )}
          </p>

          <p className={`text-neutral-300 leading-relaxed ${alignClass}`}>
            {tx(
              "تلتزم منصة محامي لايڤ AI بحماية خصوصية وسرية وأمان البيانات الشخصية والقانونية الخاصة بالعملاء والمحامين وجميع مستخدمي المنصة. توضح سياسة الخصوصية هذه أنواع البيانات التي نجمعها، وكيفية استخدامها وحمايتها، والحالات التي يتم فيها مشاركتها، وحقوقك الكاملة فيما يتعلق ببياناتك.",
              "LawyerLiveAI is committed to protecting the privacy, confidentiality, and security of personal and legal information provided by clients, lawyers, and platform users. This Privacy Policy explains what data we collect, how we use and protect it, when we share it, and what rights you have over your information."
            )}
          </p>
        </header>

        <section className={`space-y-3 ${alignClass}`}>
          <h2 className={`text-xl font-semibold text-white ${alignClass}`}>
            {tx(
              "1. المعلومات والبيانات التي نجمعها",
              "1. Information We Collect"
            )}
          </h2>
          <p className={`text-neutral-300 leading-relaxed ${alignClass}`}>
            {tx(
              "بحسب طبيعة استخدامك للمنصة وتطبيق الهاتف المحمول، قد نقوم بجمع الفئات التالية من البيانات:",
              "Depending on how you use the platform and mobile application, we may collect the following categories of information:"
            )}
          </p>
          <ul className={`list-disc list-inside space-y-2 text-neutral-300 leading-relaxed ${alignClass}`}>
            <li className={alignClass}>
              {tx(
                "بيانات الحساب والملف الشخصي مثل الاسم، ومعرف المستخدم، والبريد الإلكتروني، ورقم الهاتف، والدور داخل المنصة (عميل، محامٍ، أو مدير)، وبيانات التحقق المهني عند الاقتضاء.",
                "Account and profile details such as your name, user identifier, email address, phone number, role (client, lawyer, or manager), and professional verification details where applicable."
              )}
            </li>
            <li className={alignClass}>
              {tx(
                "تفاصيل طلبات الاستشارات القانونية، وطلبات إنجاز المهام أو الخدمات بين الزملاء، وعروض الأسعار، ورسائل المحادثات الفورية داخل التطبيق، وبلاغات المشكلات المقدمة عبر المنصة.",
                "Consultation requests, service or task delegation details, offers, in-app chat messages, and problem reports submitted through the platform."
              )}
            </li>
            <li className={alignClass}>
              {tx(
                "بيانات الموقع الجغرافي عند استخدام الميزات المعتمدة على الموقع، مثل البحث عن المحامين القريبين أو إسناد المهام القانونية المرتبطة بمكان محدد، وذلك وفقاً للأذونات التي تمنحها من جهازك.",
                "Location information when you use location-based features, such as finding nearby lawyers or delegating location-specific legal tasks, subject to your device permissions."
              )}
            </li>
            <li className={alignClass}>
              {tx(
                "سجلات المعاملات وحالة الدفع المرتبطة بالاستشارات والخدمات المدفوعة التي تتم عبر بوابة الدفع الإلكتروني المعتمدة، دون تخزين بيانات البطاقات البنكية الكاملة على خوادمنا.",
                "Transaction and payment status records associated with paid consultations or services processed through our payment gateway, without storing full raw card credentials on our servers."
              )}
            </li>
            <li className={alignClass}>
              {tx(
                "البيانات التقنية والتشخيصية مثل نوع الجهاز، ونظام التشغيل، وإصدار التطبيق، ورموز الإشعارات، وسجلات الأعطال لضمان استقرار النظام وأمانه.",
                "Technical and diagnostic information such as device type, operating system, app version, notification tokens, and error logs used to maintain reliability and security."
              )}
            </li>
          </ul>
        </section>

        <section className={`space-y-3 ${alignClass}`}>
          <h2 className={`text-xl font-semibold text-white ${alignClass}`}>
            {tx("2. كيفية استخدام المعلومات", "2. How We Use Your Information")}
          </h2>
          <ul className={`list-disc list-inside space-y-2 text-neutral-300 leading-relaxed ${alignClass}`}>
            <li className={alignClass}>
              {tx(
                "تشغيل وتقديم الخدمات الأساسية للمنصة، بما في ذلك إدارة طلبات الاستشارات، وتقديم العروض، وتبادل الخدمات بين المحامين، وتشغيل المحادثات الفورية.",
                "Operate, maintain, and deliver core platform workflows, including consultation requests, lawyer offers, colleague service delegation, and real-time communications."
              )}
            </li>
            <li className={alignClass}>
              {tx(
                "إرسال الإشعارات الفورية والصوتية والمرئية المتعلقة بالطلبات النشطة، والعروض الجديدة، والرسائل، وتحديثات الحساب.",
                "Send relevant visual, audio, or push notifications related to active requests, offers, messages, and account updates."
              )}
            </li>
            <li className={alignClass}>
              {tx(
                "إتمام عمليات الدفع المالي، ومنع الاحتيال، وفحص بلاغات المشكلات الفنية أو التشغيلية، وتطبيق قواعد الأمان.",
                "Process payments, prevent fraud, investigate reported issues, and enforce platform rules and security controls."
              )}
            </li>
            <li className={alignClass}>
              {tx(
                "تحسين تجربة المستخدم، ودعم تعدد اللغات، ورفع كفاءة الأداء واستقرار التطبيق عبر الويب والهاتف المحمول.",
                "Improve user experience, localization, performance, and system stability across web and mobile interfaces."
              )}
            </li>
          </ul>
        </section>

        <section className={`space-y-3 ${alignClass}`}>
          <h2 className={`text-xl font-semibold text-white ${alignClass}`}>
            {tx(
              "3. مشاركة البيانات والخدمات الخارجية",
              "3. Sharing Information and Third-Party Services"
            )}
          </h2>
          <p className={`text-neutral-300 leading-relaxed ${alignClass}`}>
            {tx(
              "نحن لا نقوم ببيع بياناتك الشخصية لأي جهة تحت أي ظرف. وتتم مشاركة المعلومات فقط في الحدود الضرورية لتقديم الخدمة أو الالتزام بالقانون:",
              "We do not sell your personal data. Information is shared only as necessary to provide the service or comply with applicable law:"
            )}
          </p>
          <ul className={`list-disc list-inside space-y-2 text-neutral-300 leading-relaxed ${alignClass}`}>
            <li className={alignClass}>
              {tx(
                "مع أطراف الخدمة المعنيين داخل المنصة أو الإدارة المختصة بالقدر اللازم لإتمام الاستشارة، أو عرض السعر، أو المحادثة، أو معالجة بلاغ مشكلة.",
                "With relevant platform participants or authorized administrators when necessary to process a consultation, service offer, chat thread, or submitted issue report."
              )}
            </li>
            <li className={alignClass}>
              {tx(
                "مع مزودي البنية التحتية السحابية، وخدمات الخرائط، والإشعارات، وبوابات الدفع الإلكتروني المعتمدين لتشغيل الوظائف التقنية للمنصة بأمان.",
                "With trusted infrastructure, cloud hosting, mapping, notification, and payment processing providers strictly to perform technical operations on our behalf."
              )}
            </li>
            <li className={alignClass}>
              {tx(
                "عند وجود التزام قانوني ملزم أو أمر قضائي صادر عن جهة مختصة وفقاً للقوانين المعمول بها.",
                "When required by valid legal process, court order, or applicable statutory obligations."
              )}
            </li>
          </ul>
        </section>

        <section className={`space-y-3 ${alignClass}`}>
          <h2 className={`text-xl font-semibold text-white ${alignClass}`}>
            {tx(
              "4. أمان البيانات والاحتفاظ بها",
              "4. Data Security and Retention"
            )}
          </h2>
          <p className={`text-neutral-300 leading-relaxed ${alignClass}`}>
            {tx(
              "نطبق إجراءات حماية تقنية وتنظيمية مشددة، تشمل التشفير الكامل للاتصالات (HTTPS/TLS) وضوابط الصلاحيات، لحماية بياناتك من الوصول غير المصرح به أو التعديل أو الإفشاء. ونحتفظ بالبيانات فقط للمدة اللازمة لتقديم الخدمات، أو تسوية النزاعات، أو الوفاء بالالتزامات القانونية والمحاسبية.",
              "We apply technical and organizational safeguards, including encrypted connections (HTTPS/TLS) and access controls, to protect your data against unauthorized access, alteration, or disclosure. We retain information only for as long as needed to provide services, resolve disputes, maintain security, or meet legal and accounting requirements."
            )}
          </p>
        </section>

        <section className={`space-y-3 ${alignClass}`}>
          <h2 className={`text-xl font-semibold text-white ${alignClass}`}>
            {tx(
              "5. حقوقك وطلب حذف البيانات",
              "5. Your Rights and Data Deletion"
            )}
          </h2>
          <p className={`text-neutral-300 leading-relaxed ${alignClass}`}>
            {tx(
              "يحق لك مراجعة وتحديث بيانات حسابك من خلال ملفك الشخصي، والتحكم في أذونات الموقع الجغرافي والإشعارات من إعدادات جهازك، كما يمكنك طلب الوصول إلى بياناتك الشخصية أو تصحيحها أو حذف حسابك والبيانات المرتبطة به عن طريق إرسال بريد إلكتروني من البريد الإلكتروني المسجل لحسابك إلى contact@lawyerliveai.com مع توضيح بيانات الحساب المطلوب حذفه، وذلك مع مراعاة الالتزامات القانونية ومتطلبات أمان المعاملات والفترات اللازمة لحفظ السجلات الواجبة نظاماً.",
              "You may review or update certain account details within your profile, manage location and notification permissions from your device settings, and request access to, correction of, or deletion of your account and associated personal data by sending an email from your registered account email address to contact@lawyerliveai.com with your account identification details, subject to legal retention obligations, platform safety requirements, and statutory record-keeping periods."
            )}
          </p>
        </section>

        <section className={`space-y-3 ${alignClass}`}>
          <h2 className={`text-xl font-semibold text-white ${alignClass}`}>
            {tx(
              "6. التعديلات على سياسة الخصوصية",
              "6. Changes to This Privacy Policy"
            )}
          </h2>
          <p className={`text-neutral-300 leading-relaxed ${alignClass}`}>
            {tx(
              "قد نقوم بتحديث سياسة الخصوصية هذه من وقت لآخر لتعكس التطورات في خدماتنا أو المتطلبات القانونية والتقنية. وسيتم نشر أي تحديث على هذه الصفحة مع توضيح تاريخ آخر تحديث.",
              "We may update this Privacy Policy from time to time to reflect changes in our services, legal requirements, or security practices. Any updates will be posted on this page with a revised effective date."
            )}
          </p>
        </section>

        <section className={`space-y-3 border-t border-neutral-800 pt-6 ${alignClass}`}>
          <h2 className={`text-xl font-semibold text-white ${alignClass}`}>
            {tx("7. تواصل معنا", "7. Contact Us")}
          </h2>
          <p className={`text-neutral-300 leading-relaxed ${alignClass}`}>
            {tx(
              "إذا كانت لديك أي استفسارات حول سياسة الخصوصية هذه أو رغبت في تقديم طلب متعلق ببياناتك الشخصية أو حذف الحساب في منصة محامي لايڤ AI، يرجى إرسال رسالة من بريدك الإلكتروني المسجل إلى contact@lawyerliveai.com أو التواصل معنا عبر قنوات الدعم الرسمية داخل المنصة أو الموقع الإلكتروني.",
              "If you have questions about this Privacy Policy or wish to submit a privacy or account deletion request regarding LawyerLiveAI, please send an email from your registered email address to contact@lawyerliveai.com or contact us through our official platform channels or website."
            )}
          </p>
        </section>
      </div>
    </main>
  );
}