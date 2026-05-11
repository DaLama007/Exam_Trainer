import { subjectPrompts } from '@/lib/prompts/subjects';

export function buildSubjectPrompt(subjectId: string, summaryText: string, documents: Array<{ title: string; content: string; type: string }>, latestMessage: string) {
  const documentBlock = documents.length
    ? documents.map((document) => `### ${document.title} (${document.type})\n${document.content}`).join('\n\n')
    : 'No relevant documents were retrieved.';

  return [
    subjectPrompts[subjectId as keyof typeof subjectPrompts] ?? subjectPrompts.PHILO,
    summaryText ? `Conversation summary:\n${summaryText}` : '',
    `Retrieved documents:\n${documentBlock}`,
    `Latest user message:\n${latestMessage}`
  ].filter(Boolean).join('\n\n');
}
