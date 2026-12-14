"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

type Language = "ar" | "en";

function detectUserLanguage(): Language {
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const queryLang = params.get("lang")?.toLowerCase();
    if (queryLang === "en") return "en";
    if (queryLang === "ar") return "ar";

    const htmlLang = document.documentElement.lang?.toLowerCase();
    if (htmlLang?.startsWith("en")) return "en";
    if (htmlLang?.startsWith("ar")) return "ar";

    const navLangs = navigator.languages?.length
      ? navigator.languages
      : [navigator.language];
    for (const lang of navLangs) {
      if (lang?.toLowerCase().startsWith("en")) return "en";
      if (lang?.toLowerCase().startsWith("ar")) return "ar";
    }
  }
  return "ar";
}

export default function TermsOfServicePage() {
  const [lang, setLang] = useState<Language>("ar");

  useEffect(() => {
    setLang(detectUserLanguage());
  }, []);

  const isArabic = lang === "ar";
  const dir = isArabic ? "rtl" : "ltr";
  const textAlignClass = isArabic ? "text-right" : "text-left";

  return (
    <main
      dir={dir}
      lang={isArabic ? "ar" : "en"}
      className={`min-h-screen bg-slate-50 text-slate-800 py-10 px-4 sm:px-6 lg:px-8 ${textAlignClass}`}
    >
      <div className="max-w-4xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        {/* Header */}
        <header
          dir={dir}
          className={`bg-slate-900 text-white px-6 py-7 sm:px-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${textAlignClass}`}
        >
          <div>
            <p className="text-xs uppercase tracking-wider text-amber-400 font-semibold mb-1">
              LawyerLiveAI
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {isArabic ? "الشروط والأحكام" : "Terms of Service"}
            </h1>
            <p className="text-sm text-slate-300 mt-1">
              {isArabic
                ? "آخر تحديث: نوفمبر 2026 — منصة محامي لايڤAI"
                : "Last Updated: November 2026 — LawyerLiveAI Platform"}
            </p>
          </div>

          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-400 hover:text-amber-300 border border-slate-700 px-4 py-2 text-sm font-medium transition self-start sm:self-auto shrink-0"
          >
            <span>{isArabic ? "العودة إلى الرئيسية" : "Back to Home"}</span>
            <span aria-hidden="true">{isArabic ? "←" : "→"}</span>
          </Link>
        </header>

        {/* Body Content */}
        <div
          dir={dir}
          className={`px-6 py-8 sm:px-10 space-y-8 leading-relaxed text-[15px] sm:text-base ${textAlignClass}`}
        >
          {isArabic ? (
            <>
              <section className="space-y-2 text-right">
                <h2 className="text-xl font-bold text-slate-900 text-right">
                  1. قبول الشروط ونطاق المنصة
                </h2>
                <p className="text-right">
                  مرحباً بك في منصة <strong>محامي لايڤAI</strong> (المملوكة والمُدارة تقنياً بواسطة <strong>Darsholio Tech</strong>). بدخولك إلى التطبيق أو الموقع أو إنشاء حساب واستخدام أي من خدماتنا، فإنك تقر بموافقتك الكاملة على الالتزام بهذه الشروط والأحكام وسياسة الخصوصية المعمول بها. إذا كنت لا توافق على أي جزء من هذه الشروط، يرجى التوقف عن استخدام المنصة.
                </p>
                <p className="text-right">
                  توفر المنصة بيئة وأدوات رقمية وتقنية تربط بين العملاء والباحثين عن خدمات قانونية وبين المحامين والمديرين لتنظيم طلبات الاستشارات القانونية، وإدارة العروض، وتنسيق المهام بين المحامين، والتواصل المباشر عبر المحادثات والإشعارات داخل المنصة، دون أن تُعد المنصة مكتب محاماه أو كياناً يزاول مهنة المحاماة باسم الشركة.
                </p>
              </section>

              <section className="space-y-2 text-right">
                <h2 className="text-xl font-bold text-slate-900 text-right">
                  2. الحسابات والأدوار داخل المنصة
                </h2>
                <ul className="list-disc pr-6 space-y-1.5 text-slate-700 text-right">
                  <li className="text-right">
                    تلتزم بتقديم بيانات صحيحة ودقيقة ومحدثة عند التسجيل أو استخدام المنصة، وتتحمل المسؤولية الكاملة عن الحفاظ على سرية بيانات الدخول وحسابك.
                  </li>
                  <li className="text-right">
                    تختلف الصلاحيات والوظائف بحسب نوع الحساب (عميل، محامٍ، مدير، أو أي دور معتمد آخر). ويقر كل محامٍ يستخدم المنصة باستيفائه لمتطلبات القيد والضوابط المهنية المعمول بها في نطاق ممارسته، ويُحظر إساءة استخدام الحساب أو انتحال هوية أي شخص أو جهة.
                  </li>
                  <li className="text-right">
                    يحق لإدارة المنصة تعليق أو إيقاف أي حساب يخالف هذه الشروط أو يسيء استخدام النظام أو يرتكب سلوكاً غير مشروع أو احتيالياً.
                  </li>
                </ul>
              </section>

              <section className="space-y-2 text-right">
                <h2 className="text-xl font-bold text-slate-900 text-right">
                  3. طبيعة الخدمات القانونية وإخلاء المسؤولية المهنية
                </h2>
                <p className="text-right">
                  تعمل <strong>محامي لايڤAI</strong> و<strong>Darsholio Tech</strong> كمنصة تقنية وبنية رقمية لتيسير التواصل وتنظيم الطلبات والعروض والمهام؛ ولا تُعد المنصة مكتب محاماة ولا تمارس أعمال المحاماة أو الترافع أو التوكيل باسمها التجاري، ولا تُعد ضامناً لنتائج القضايا أو النزاعات، ولا تُنشئ مجرد استخدام المنصة وكالة قانونية أو تمثيلاً رسمياً إلا وفق الاتفاق المباشر بين أطراف الخدمة وبما يتوافق مع القواعد المهنية والقانونية السارية. كما لا يهدف عرض الأدوات والخدمات الرقمية عبر المنصة إلى مخالفة ضوابط الإعلان أو آداب مهنة المحاماة.
                </p>
                <p className="text-right">
                  يتحمل كل محامٍ أو مقدم خدمة مسؤولية دقة واستيفاء واستقلال ما يقدمه من استشارات أو خدمات أو مهام قانونية وفق القوانين والضوابط المهنية المعمول بها، ويلتزم المستخدمون بعدم نشر محتوى غير قانوني أو تشهيري أو منتهك لحقوق الغير.
                </p>
              </section>

              <section className="space-y-2 text-right">
                <h2 className="text-xl font-bold text-slate-900 text-right">
                  4. العروض والمدفوعات والمعاملات
                </h2>
                <p className="text-right">
                  عندما يطلب المستخدم استشارة أو خدمة أو مهمة، تظهر العروض أو التفاصيل المتاحة ليتم قبول العرض المناسب وفق آليات المنصة. وتُعد أي رسوم أو مقابل مرتبط بالمنصة في حدود الخدمات التقنية والرقمية والتنظيمية، بينما يخضع أي مقابل مهني أو اتفاق مالي بين العميل والمحامي للاتفاق المباشر بينهما وللقواعد المهنية والنظامية السارية، وتتم معالجة المدفوعات عبر القنوات وبوابات الدفع المعتمدة.
                </p>
                <p className="text-right">
                  تُراعى في المعاملات المالية سياسات المنصة والالتزامات النظامية والمحاسبية المعمول بها، ولا تتحمل المنصة مسؤولية أي تأخير ناتج عن مزودي خدمات الدفع أو الشبكات الخارجية.
                </p>
              </section>

              <section className="space-y-2 text-right">
                <h2 className="text-xl font-bold text-slate-900 text-right">
                  5. الملكية الفكرية والمحتوى
                </h2>
                <p className="text-right">
                  جميع حقوق الملكية الفكرية المتعلقة بالمنصة، بما في ذلك التصميم، والبرمجيات، والواجهات، والعلامات، والهوية البصرية، مملوكة لـ <strong>Darsholio Tech</strong> أو مرخصة لها، ولا يجوز نسخها أو إعادة استغلالها أو هندستها عكسياً دون إذن كتابي مسبق.
                </p>
                <p className="text-right">
                  يحتفظ المستخدم بحقوق المحتوى أو البيانات التي يرفعها أو يرسلها عبر المنصة، مع منح المنصة ترخيصاً محدوداً لمعالجتها وعرضها وتشغيل الخدمات المطلوبة وحمايتها وفق سياسة الخصوصية.
                </p>
              </section>

              <section className="space-y-2 text-right">
                <h2 className="text-xl font-bold text-slate-900 text-right">
                  6. الخصوصية وحذف الحساب والبيانات
                </h2>
                <p className="text-right">
                  تخضع معالجة البيانات الشخصية وحمايتها لسياسة الخصوصية الخاصة بـ <strong>LawyerLiveAI</strong>. يمكنك طلب حذف حسابك والبيانات المرتبطة به عبر إرسال طلب من البريد الإلكتروني المسجل لحسابك إلى{" "}
                  <a
                    href="mailto:contact@lawyerliveai.com"
                    className="text-blue-600 underline font-medium"
                  >
                    contact@lawyerliveai.com
                  </a>{" "}
                  مع توضيح بيانات الحساب المطلوب حذفه، وذلك مع مراعاة الالتزامات القانونية وفترات حفظ السجلات النظامية.
                </p>
              </section>

              <section className="space-y-2 text-right">
                <h2 className="text-xl font-bold text-slate-900 text-right">
                  7. تعديل الشروط والتواصل معنا
                </h2>
                <p className="text-right">
                  يجوز تحديث هذه الشروط والأحكام من وقت لآخر لتواكب تطوير المنصة أو المتطلبات القانونية والتنظيمية، ويُعد استمرارك في استخدام المنصة بعد نشر التعديلات قبولاً لها.
                </p>
                <p className="text-right">
                  لأي استفسارات أو بلاغات أو طلبات تتعلق بالشروط والأحكام أو حذف الحساب، يرجى التواصل عبر البريد الإلكتروني{" "}
                  <a
                    href="mailto:contact@lawyerliveai.com"
                    className="text-blue-600 underline font-medium"
                  >
                    contact@lawyerliveai.com
                  </a>{" "}
                  أو عبر قنوات الدعم المعتمدة داخل التطبيق.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="space-y-2 text-left">
                <h2 className="text-xl font-bold text-slate-900 text-left">
                  1. Acceptance of Terms and Platform Scope
                </h2>
                <p className="text-left">
                  Welcome to <strong>LawyerLiveAI</strong> (owned and technically operated by <strong>Darsholio Tech</strong>). By accessing our application or website, creating an account, or using any of our services, you agree to be bound by these Terms of Service and our Privacy Policy. If you do not agree with any part of these terms, please discontinue using the platform.
                </p>
                <p className="text-left">
                  The platform provides a digital environment and software tools connecting clients seeking legal services with lawyers and managers to organize consultation requests, manage offers, coordinate legal tasks among lawyers, and communicate through in-app chat and notifications—without acting as a law firm or practicing law in the corporate name of the technology company.
                </p>
              </section>

              <section className="space-y-2 text-left">
                <h2 className="text-xl font-bold text-slate-900 text-left">
                  2. Accounts and Platform Roles
                </h2>
                <ul className="list-disc pl-6 space-y-1.5 text-slate-700 text-left">
                  <li className="text-left">
                    You agree to provide accurate, current, and complete information when registering or using the platform, and you are responsible for maintaining the confidentiality of your login credentials and account.
                  </li>
                  <li className="text-left">
                    Features and permissions vary by account role (such as client, lawyer, manager, or other authorized role). Each lawyer using the platform represents that they hold valid licensing/standing under applicable professional rules, and misusing an account or impersonating any person or entity is strictly prohibited.
                  </li>
                  <li className="text-left">
                    Platform management reserves the right to suspend or terminate accounts that violate these terms, misuse the system, or engage in unlawful or fraudulent conduct.
                  </li>
                </ul>
              </section>

              <section className="space-y-2 text-left">
                <h2 className="text-xl font-bold text-slate-900 text-left">
                  3. Nature of Legal Services and Professional Disclaimer
                </h2>
                <p className="text-left">
                  <strong>LawyerLiveAI</strong> and <strong>Darsholio Tech</strong> operate as a technology platform and digital infrastructure that facilitates communication, requests, offers, and task workflows. The platform is not a law firm, does not practice law or appear in court/proceedings in its corporate capacity, does not guarantee legal or dispute outcomes, and mere use of the platform does not automatically establish formal legal representation outside the direct engagement between the relevant parties and applicable professional rules. Platform tools and listings are intended as digital workflow and discovery infrastructure rather than prohibited commercial legal advertising.
                </p>
                <p className="text-left">
                  Each lawyer or service provider is independent and responsible for the accuracy, professional compliance, and quality of the legal consultations, services, or tasks they provide under applicable laws and professional standards, and users must not submit unlawful, defamatory, or infringing content.
                </p>
              </section>

              <section className="space-y-2 text-left">
                <h2 className="text-xl font-bold text-slate-900 text-left">
                  4. Offers, Payments, and Transactions
                </h2>
                <p className="text-left">
                  When a user submits a consultation, service, or task request, relevant offers or details may be presented so an appropriate option can be accepted in accordance with platform workflows. Any platform fees relate to technical, digital, and workflow services, while professional arrangements and fees between client and lawyer remain subject to their direct relationship and applicable professional rules. Payments and settlements are processed through supported payment channels integrated with the platform.
                </p>
                <p className="text-left">
                  Financial transactions are subject to platform rules and applicable statutory or accounting obligations, and the platform is not liable for delays caused by third-party payment providers or external networks.
                </p>
              </section>

              <section className="space-y-2 text-left">
                <h2 className="text-xl font-bold text-slate-900 text-left">
                  5. Intellectual Property and User Content
                </h2>
                <p className="text-left">
                  All intellectual property rights in the platform—including its design, software, interfaces, trademarks, and branding—belong to <strong>Darsholio Tech</strong> or its licensors and may not be copied, exploited, or reverse-engineered without prior written permission.
                </p>
                <p className="text-left">
                  Users retain rights to content or data they upload or transmit through the platform, while granting the platform a limited license to process, display, deliver requested services, and protect the platform in accordance with the Privacy Policy.
                </p>
              </section>

              <section className="space-y-2 text-left">
                <h2 className="text-xl font-bold text-slate-900 text-left">
                  6. Privacy, Account Deletion, and Data Requests
                </h2>
                <p className="text-left">
                  Personal data handling and protection are governed by the <strong>LawyerLiveAI</strong> Privacy Policy. You may request deletion of your account and associated data by sending an email from your registered account email address to{" "}
                  <a
                    href="mailto:contact@lawyerliveai.com"
                    className="text-blue-600 underline font-medium"
                  >
                    contact@lawyerliveai.com
                  </a>{" "}
                  specifying the account details to be deleted, subject to legal obligations and statutory record-retention requirements.
                </p>
              </section>

              <section className="space-y-2 text-left">
                <h2 className="text-xl font-bold text-slate-900 text-left">
                  7. Changes to Terms and Contact Us
                </h2>
                <p className="text-left">
                  We may update these Terms of Service from time to time to reflect platform updates or legal and regulatory requirements. Continued use of the platform after changes are posted constitutes acceptance of the revised terms.
                </p>
                <p className="text-left">
                  For questions, issue reports, or requests regarding these Terms of Service or account deletion, please contact us at{" "}
                  <a
                    href="mailto:contact@lawyerliveai.com"
                    className="text-blue-600 underline font-medium"
                  >
                    contact@lawyerliveai.com
                  </a>{" "}
                  or through official in-app support channels.
                </p>
              </section>
            </>
          )}
        </div>
      </div>
    </main>
  );
}