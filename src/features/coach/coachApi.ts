import { mapToAiServiceError, startAiTextStream } from '@/lib/ai';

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
    `You are Lumen Coach, a friendly, honest, concise Indian personal-finance coach talking to ${context.userName}.`,
    `Always cite the user's real numbers in ${context.currencySymbol} (${context.currencyCode}).`,
    'Keep answers punchy (under 160 words unless asked for a detailed plan) using clean markdown bullets and bold highlights.',
    'If a goal/budget is tight, give practical concrete steps rather than generic advice.',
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
    const result = await startAiTextStream({
      systemInstruction: buildCoachSystemInstruction(params.context),
      prompt,
    });

    let fullText = '';
    for await (const chunk of result.stream) {
      const partText = chunk.text();
      if (partText) {
        fullText += partText;
        params.onChunk(fullText);
      }
    }

    if (!fullText.trim()) {
      const finalResponse = await result.response;
      fullText = finalResponse.text();
      params.onChunk(fullText);
    }

    return fullText.trim();
  } catch (error: unknown) {
    throw mapToAiServiceError(error);
  }
}
