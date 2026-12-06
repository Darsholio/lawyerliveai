'use client';

import dynamic from 'next/dynamic';
import { 
   Loader2
} from 'lucide-react';

// بنقول للنكست جي اس: متشوفش الصفحة دي غير في المتصفح بس!
const SignupContent = dynamic(() => import('@/app/signup/signupClientComponent'), { 
  ssr: false,
  loading: () => <div className="h-screen flex items-center justify-center bg-slate-50">
  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
</div>

});

export default function SignupPage() {
  return <SignupContent />;
}