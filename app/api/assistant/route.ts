import { NextRequest, NextResponse } from 'next/server';
import { guestAssistantFlow } from '@/ai/flows/guest-assistant-flow';
import { lawyerAssistantFlow } from '@/ai/flows/lawyer-assistant-flow';
import { consultantAssistantFlow } from '@/ai/flows/consultant-assistant-flow';


export async function POST(req: NextRequest) {
    try {
        const { prompt, history = [], userType = 'guest' } = await req.json();

        let response;

        // توجيه الطلب للفلو المناسب بناءً على دور المستخدم
        switch (userType) {
            case 'lawyer':
                // استبدل guestAssistantFlow بـ فلو المحامي الخاص بك لو موجود، أو خليه حالياً مع تمرير الصلاحية
                response = await guestAssistantFlow({ prompt, history }); 
                break;
            case 'client':
                response = await guestAssistantFlow({ prompt, history });
                break;
            case 'admin':
                response = await guestAssistantFlow({ prompt, history });
                break;
            default:
                response = await guestAssistantFlow({ prompt, history });
                break;
        }

        return NextResponse.json({ response: response });

    } catch (error: any) {
        console.error("Route Error:", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}