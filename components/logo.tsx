'use client';

import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogTrigger } from './ui/dialog';
import ChatDialog from './assistant/ChatDialog';
import { useLanguage } from '@/components/language-switcher';

export function Logo({ className }: { className?: string }) {
  const { t } = useLanguage();
  const AssistantTrigger = () => (
     <Dialog>
        <DialogTrigger asChild>
            <span className="font-sans text-lg font-bold text-primary/80 cursor-pointer hover:text-primary transition-colors ml-1">
                AI
            </span>
        </DialogTrigger>
        <DialogContent className="p-0 max-w-2xl h-3/4 flex flex-col">
        </DialogContent>
    </Dialog>
  );

  return (
    <div className={cn('flex items-center gap-2 text-primary', className)}>
      <div className="flex items-baseline">
      <span className="font-headline text-2xl font-bold tracking-tight">
  {t('محامي لايڤ')}
</span>
      </div>
    </div>
  );
}
