'use client';

import { Card } from '@/components/ui/card';
import ChatDialog from '@/components/assistant/ChatDialog';
export const dynamic = 'force-dynamic';

export default function AssistantPage() {
    return (
        <div className="container mx-auto p-4 pt-20 h-screen flex flex-col">
            <Card className="max-w-3xl w-full mx-auto flex-1 flex flex-col">
                <ChatDialog userType="lawyer" />
            </Card>
        </div>
    );
}