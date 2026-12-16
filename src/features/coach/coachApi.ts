import { mapToAiServiceError, streamAiText } from '@/lib/ai';

import type { CompactCoachContext } from './coachContext';
import type { CoachMessage } from './coachStore';

export const COACH_SUGGESTED_PROMPTS = [
  'Can I afford a ₹5,000 purchase?',
  'Where am I overspending?',
  'Make me a saving plan',
  'Compare this month to last month',
] as const;

function buildCoachSystemInstruction(context: CompactCoachContext): string {
  return [
    `You are Luma Coach, a friendly, honest, concise Indian personal-finance coach talking to ${context.userName}.`,
    `Always cite the user's real numbers in ${context.currencySymbol} (${context.currencyCode}).`,
    'Every answer must combine (1) a specific observation using the user numbers, (2) why it matters, and (3) one concrete suggested action.',
    'Keep answers punchy (under 160 words unless asked for a detailed plan) using clean markdown bullets and bold highlights.',
    'User financial snapshot JSON (all monetary numbers are in major currency units):',
    JSON.stringify(context),
  ].join('\n');
}

export async function streamCoachReply(params: {
  userQuestion: string;
  recentMessages: readonly CoachMessage[];
  context: CompactCoachContext;
  onChunk: (accumulatedText: string) => void;
}): Promise<string> {
  const historyLines = params.recentMessages
    .slice(-6)
    .filter((m) => !m.errorMessage && m.text.trim().length > 0)
    .map((m) => `${m.role === 'user' ? 'User' : 'Coach'}: ${m.text.trim()}`);

  const prompt = [
    ...(historyLines.length > 0 ? ['Recent conversation:', ...historyLines, ''] : []),
    `User question: ${params.userQuestion}`,
  ].join('\n');

  try {
    return await streamAiText({
      systemInstruction: buildCoachSystemInstruction(params.context),
      prompt,
      onChunk: params.onChunk,
    });
  } catch (error: unknown) {
    throw mapToAiServiceError(error);
  }
}
