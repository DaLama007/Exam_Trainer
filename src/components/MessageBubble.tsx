import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';

export function MessageBubble({ role, content }: { role: 'user' | 'assistant' | 'system'; content: string }) {
  const isUser = role === 'user';

  return (
    <div className={isUser ? 'ml-auto max-w-3xl rounded-3xl bg-ink-800 px-5 py-4 text-white' : 'max-w-4xl rounded-3xl border border-slate-200 bg-white px-5 py-4 text-ink-900 shadow-sm'}>
      <div className="prose prose-slate max-w-none prose-pre:bg-slate-950 prose-pre:text-slate-100">
        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>{content}</ReactMarkdown>
      </div>
    </div>
  );
}