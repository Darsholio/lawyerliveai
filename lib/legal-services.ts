export interface LegalServiceItem {
    slug: string;
    ar: {
      title: string;
      metaTitle: string;
      metaDescription: string;
      intro: string;
      highlights: string[];
      faqs: { q: string; a: string }[];
    };
    en: {
      title: string;
      metaTitle: string;
      metaDescription: string;
      intro: string;
      highlights: string[];
      faqs: { q: string; a: string }[];
    };
  }
  
  export const LEGAL_SERVICES: LegalServiceItem[] = [
    {
      slug: 'company-formation',
      ar: {
        title: 'تأسيس الشركات في مصر',
        metaTitle: 'تأسيس الشركات في مصر | محامي لايڤ AI — LawyerLiveAI',
        metaDescription:
          'اعثر على محامي تأسيس شركات قريب من موقعك في مصر عبر محامي لايڤ AI. صياغة عقود التأسيس ومقارنة عروض الأسعار بسهولة وأمان.',
        intro:
          'تواصل مع محامين متخصصين في تأسيس الشركات بجميع أنواعها وصياغة عقود الشراكة والأنظمة الأساسية حسب موقعك الجغرافي في مصر.',
        highlights: [
          'ربط جغرافي مباشر مع محامين قريبين من موقعك',
          'استلام ومقارنة عروض أسعار واضحة قبل الاتفاق',
          'متابعة الإجراءات والمستندات داخل محادثة آمنة',
        ],
        faqs: [
          {
            q: 'هل أقدر أطلب صياغة عقد الشركة فقط؟',
            a: 'أيوه، تقدر تحدد في طلبك إذا كنت محتاج تأسيس كامل أو صياغة ومراجعة عقد تأسيس فقط.',
          },
          {
            q: 'إزاي أختار المحامي المناسب؟',
            a: 'بتشوف عروض الأسعار من المحامين القريبين منك وتختار العرض الأنسب لتفتح معاه شات مباشر.',
          },
        ],
      },
      en: {
        title: 'Company Formation in Egypt',
        metaTitle: 'Company Formation in Egypt | LawyerLiveAI',
        metaDescription:
          'Find a nearby corporate lawyer in Egypt for company formation and incorporation agreements through LawyerLiveAI.',
        intro:
          'Connect with nearby lawyers experienced in company formation, incorporation contracts, and regulatory setup across Egypt.',
        highlights: [
          'Location-based matching with nearby corporate lawyers',
          'Transparent fee proposals before you hire',
          'In-app chat with instant notifications',
        ],
        faqs: [
          {
            q: 'Can I request only contract drafting for a new company?',
            a: 'Yes, specify whether you need full incorporation or drafting/review of articles of association only.',
          },
        ],
      },
    },
    {
      slug: 'contracts',
      ar: {
        title: 'صياغة ومراجعة العقود',
        metaTitle: 'صياغة ومراجعة العقود التجارية والمدنية | محامي لايڤ AI',
        metaDescription:
          'اطلب صياغة أو مراجعة عقود تجارية، عقود بيع، إيجار، وشراكة من محامين معتمدين قريبين منك عبر محامي لايڤ AI.',
        intro:
          'احصل على صياغة قانونية دقيقة أو مراجعة بنود العقود قبل التوقيع مع محامين متخصصين حسب موقعك الجغرافي.',
        highlights: [
          'مراجعة بنود المسؤولية والجزاءات والاختصاص القضائي',
          'صياغة عقود بالعربي والإنجليزي حسب طبيعة النشاط',
          'تنسيق سريع ومقارنة عروض الأتعاب في مكان واحد',
        ],
        faqs: [
          {
            q: 'هل تشمل الخدمة العقود التجارية والإدارية؟',
            a: 'أيوه، المنصة تغطي العقود التجارية والمدنية وعقود العمل والشراكة والإيجار.',
          },
        ],
      },
      en: {
        title: 'Contract Drafting & Review',
        metaTitle: 'Contract Drafting & Review | LawyerLiveAI',
        metaDescription:
          'Hire nearby lawyers for drafting and reviewing commercial, civil, employment, and partnership contracts on LawyerLiveAI.',
        intro:
          'Protect your agreements with tailored contract drafting and clause review from verified lawyers near you.',
        highlights: [
          'Risk and liability clause review before signing',
          'Bilingual Arabic and English contract support',
          'Clear proposals and direct in-app chat',
        ],
        faqs: [
          {
            q: 'Do lawyers handle both Arabic and English contracts?',
            a: 'Yes, you can specify the contract language in your request to match the right lawyer.',
          },
        ],
      },
    },
    {
      slug: 'consultations',
      ar: {
        title: 'استشارات قانونية فورية',
        metaTitle: 'استشارة قانونية أونلاين وقريبة منك | محامي لايڤ AI',
        metaDescription:
          'احصل على استشارة قانونية فورية من محامي قريب من موقعك في مصر مع مساعد ذكي لصياغة طلبك عبر محامي لايڤ AI.',
        intro:
          'اعرض مشكلتك القانونية واحصل على ردود وعروض من محامين قريبين منك جغرافياً، مع إمكانية متابعة الاستشارة أونلاين.',
        highlights: [
          'تغطية جميع فروع القانون في مصر',
          'وصول طلبك للمحامين المتواجدين بالقرب منك',
          'إشعارات فورية فور تلقي عروض أو رسائل',
        ],
        faqs: [
          {
            q: 'هل الاستشارة بتتم أونلاين؟',
            a: 'أيوه، تقدر تتواصل داخل الشات في التطبيق أو تنسّق مقابلة لو الموضوع محتاج حضور فعلي.',
          },
        ],
      },
      en: {
        title: 'Instant Legal Consultations',
        metaTitle: 'Online & Nearby Legal Consultations | LawyerLiveAI',
        metaDescription:
          'Get fast legal consultations from nearby lawyers in Egypt through LawyerLiveAI with transparent fee offers.',
        intro:
          'Submit your legal question, receive offers from nearby lawyers, and start a secure chat immediately.',
        highlights: [
          'Coverage across civil, commercial, family, and criminal matters',
          'Geo-matched with available lawyers near you',
          'Real-time notifications for every reply',
        ],
        faqs: [
          {
            q: 'Can consultations be handled online?',
            a: 'Yes, communicate directly in-app or arrange an in-person meeting if required.',
          },
        ],
      },
    },
    {
      slug: 'litigation',
      ar: {
        title: 'القضايا والتمثيل القانوني',
        metaTitle: 'محامي قضايا ومحاكم بجميع أنواعها في مصر | محامي لايڤ AI',
        metaDescription:
          'اعثر على محامي قضايا مدنية، تجارية، جنائية، عمالية، وإدارية قريب من المحكمة عبر محامي لايڤ AI.',
        intro:
          'سواء كنت عميلاً تبحث عن محامي لقضيتك أو محامياً يحتاج إنابة زميل لحضور جلسة في محكمة أخرى، المنصة بتربطك فوراً حسب الموقع.',
        highlights: [
          'قضايا مدنية، تجارية، جنائية، أحوال شخصية، وإدارية',
          'تنسيق مهام وإنابات حضور جلسات وتحقيقات بين المحامين',
          'اختيار العرض الأنسب ومحادثة مباشرة لتبادل المستندات',
        ],
        faqs: [
          {
            q: 'هل ينفع المحامي يطلب إنابة زميل لحضور جلسة؟',
            a: 'بالظبط، قسم مهام الزملاء بيسمح بنشر المهمة وتحديد التاريخ والمحكمة واستلام عروض الزملاء القريبين.',
          },
        ],
      },
      en: {
        title: 'Litigation & Court Representation',
        metaTitle: 'Litigation & Court Lawyers in Egypt | LawyerLiveAI',
        metaDescription:
          'Find nearby lawyers for civil, commercial, criminal, labor, and administrative court cases in Egypt on LawyerLiveAI.',
        intro:
          'Whether you need representation in court or lawyer-to-lawyer session attendance near a specific courthouse, LawyerLiveAI connects you fast.',
        highlights: [
          'Civil, commercial, criminal, family, and administrative disputes',
          'Lawyer-to-lawyer court session delegation by location and date',
          'Transparent proposals and direct document coordination',
        ],
        faqs: [
          {
            q: 'Can lawyers delegate court hearings to colleagues?',
            a: 'Yes, post a colleague task with the courthouse location and date to receive nearby offers.',
          },
        ],
      },
    },
    {
      slug: 'social-insurance-pensions',
      ar: {
        title: 'التأمينات الاجتماعية والمعاشات',
        metaTitle: 'محامي تأمينات اجتماعية ومعاشات في مصر | محامي لايڤ AI',
        metaDescription:
          'استشارات وقضايا التأمينات الاجتماعية، تسوية المعاشات، ومنازعات العمل والتأمين عبر محامين متخصصين في محامي لايڤ AI.',
        intro:
          'تواصل مع محامين متخصصين في قضايا التأمينات الاجتماعية والمعاشات وتسوية الحقوق التأمينية ومنازعات مكاتب التأمينات.',
        highlights: [
          'استشارات حساب المعاش وضم مدد الاشتراك',
          'متابعة المنازعات والتظلمات التأمينية',
          'ربط مباشر مع محامين قريبين منك لسرعة الإنجاز',
        ],
        faqs: [
          {
            q: 'هل تشمل الخدمة منازعات الشركات مع التأمينات؟',
            a: 'أيوه، سواء كانت استشارة فردية لمعاش أو منازعة تأمينية خاصة بشركة.',
          },
        ],
      },
      en: {
        title: 'Social Insurance & Pensions',
        metaTitle: 'Social Insurance & Pension Lawyers in Egypt | LawyerLiveAI',
        metaDescription:
          'Legal advice and representation for social insurance disputes, pension settlements, and compliance in Egypt on LawyerLiveAI.',
        intro:
          'Connect with nearby lawyers handling social insurance claims, pension calculations, and employer compliance disputes.',
        highlights: [
          'Pension entitlement and service-period disputes',
          'Administrative appeals and insurance claims',
          'Direct geo-matching with specialized lawyers',
        ],
        faqs: [
          {
            q: 'Are corporate social insurance disputes covered?',
            a: 'Yes, both individual pension matters and corporate compliance cases are supported.',
          },
        ],
      },
    },
    {
      slug: 'intellectual-property',
      ar: {
        title: 'الملكية الفكرية والعلامات التجارية وبراءات الاختراع',
        metaTitle: 'تسجيل علامات تجارية وملكية فكرية وبراءات اختراع | محامي لايڤ AI',
        metaDescription:
          'احمِ علامتك التجارية وحقوق الملكية الفكرية وبراءات الاختراع مع محامين متخصصين قريبين منك في مصر عبر محامي لايڤ AI.',
        intro:
          'تواصل مع محامين متخصصين في تسجيل وحماية العلامات التجارية، حقوق المؤلف، وبراءات الاختراع والتصدي للتقليد والمنافسة غير المشروعة.',
        highlights: [
          'البحث عن العلامة التجارية وإجراءات التسجيل والاعتراض',
          'حماية براءات الاختراع والنماذج الصناعية وحقوق المؤلف',
          'مقارنة عروض الأتعاب ومتابعة الملف خطوة بخطوة',
        ],
        faqs: [
          {
            q: 'هل أقدر أسجل علامة تجارية لشركة ناشئة أو مشروع؟',
            a: 'أيوه، ارفع تفاصيل علامتك واستقبل عروض محامين متخصصين في الملكية الفكرية.',
          },
        ],
      },
      en: {
        title: 'Intellectual Property, Trademarks & Patents',
        metaTitle: 'Trademarks, Patents & IP Lawyers in Egypt | LawyerLiveAI',
        metaDescription:
          'Register trademarks, protect patents, and enforce intellectual property rights in Egypt with specialized lawyers on LawyerLiveAI.',
        intro:
          'Work with nearby IP lawyers for trademark searches and registration, patent filings, copyright protection, and infringement disputes.',
        highlights: [
          'Trademark clearance, filing, and opposition proceedings',
          'Patent, industrial design, and copyright protection',
          'Clear proposals and direct in-app communication',
        ],
        faqs: [
          {
            q: 'Can startups register trademarks through the platform?',
            a: 'Yes, submit your trademark details and compare offers from IP lawyers near you.',
          },
        ],
      },
    },
  ];
  
  export function getLegalServiceBySlug(slug: string) {
    return LEGAL_SERVICES.find((item) => item.slug === slug);
  }