'use client';
import dynamic from 'next/dynamic';

// هنا بنقول لـ Next.js: "ما تحمليش الملف ده خالص غير لما المتصفح يفتح"
const ColleaguesContent = dynamic(() => import('./ColleaguesRequests'), {
  ssr: false,
});

export default function Page() {
  return <ColleaguesContent />;
}