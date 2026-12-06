'use server';

import { ai } from '@/ai/genkit';
import { z } from 'zod';
import { lawyerAssistantFlow } from '@/ai/flows/lawyer-assistant-flow';

const ConsultantAssistantInputSchema = z.object({
  prompt: z.string(),
  userId: z.string(),
  userName: z.string().optional(),
  noteAlreadyAdded: z.boolean().optional(),
  history: z.any().optional(),
  language: z.enum(['ar', 'en', 'other']).optional(),
});

export const consultantAssistantFlow = ai.defineFlow(
  {
    name: 'consultantAssistantFlow',
    inputSchema: ConsultantAssistantInputSchema,
    outputSchema: z.string(),
  },
  async (input) => {
    return await lawyerAssistantFlow({
      prompt: input.prompt,
      userId: input.userId,
      userName: input.userName,
      noteAlreadyAdded: input.noteAlreadyAdded,
      history: input.history,
      language: input.language,
    });
  }
);