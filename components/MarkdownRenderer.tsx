'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownRendererProps {
  content: string;
  className?: string;
}

export function MarkdownRenderer({ content, className = '' }: MarkdownRendererProps) {
  return (
    <div className={`markdown-content text-xs leading-relaxed ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="text-sm font-black text-black dark:text-white mt-3.5 mb-1.5 border-b border-black/20 dark:border-white/20 pb-1">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-xs font-black uppercase tracking-wider text-black dark:text-white mt-3 mb-1">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-xs font-black text-black dark:text-white mt-2.5 mb-1">
              {children}
            </h3>
          ),
          h4: ({ children }) => (
            <h4 className="text-xs font-extrabold text-black dark:text-[#ECEFF4] mt-2 mb-0.5">
              {children}
            </h4>
          ),
          p: ({ children }) => (
            <p className="mb-2 last:mb-0 text-black dark:text-[#D8DEE9]">
              {children}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="space-y-1 mb-2.5 pl-1 list-none">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="space-y-1 mb-2.5 pl-4 list-decimal text-black dark:text-[#ECEFF4] font-bold">
              {children}
            </ol>
          ),
          li: ({ children }) => (
            <li className="flex items-start gap-1.5 text-black dark:text-[#D8DEE9]">
              <span className="text-[#88C0D0] font-extrabold text-[10px] select-none mt-0.5">•</span>
              <span className="flex-1">{children}</span>
            </li>
          ),
          strong: ({ children }) => (
            <strong className="font-black text-black dark:text-white">
              {children}
            </strong>
          ),
          em: ({ children }) => (
            <em className="italic text-black/90 dark:text-[#E5E9F0]">
              {children}
            </em>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-[#88C0D0] pl-3 py-1 my-2 bg-[#88C0D0]/10 dark:bg-[#88C0D0]/5 text-[#4C566A] dark:text-[#D8DEE9] rounded-r-md italic">
              {children}
            </blockquote>
          ),
          code: ({ className: codeClassName, node: _node, children, ...props }) => {
            const match = /language-(\w+)/.exec(codeClassName || '');
            const isInline = !match && !String(children).includes('\n');
            const codeText = String(children).replace(/\n$/, '');

            if (isInline) {
              // Special node ID tag highlighting (e.g., fn-1, srv-2, db-3, cls-1, api-1, pkg-1)
              const isNodeId = /^(srv|fn|db|cls|api|pkg)-\d+$/i.test(codeText.trim());
              if (isNodeId) {
                return (
                  <code className="px-1.5 py-0.5 bg-[#7C3AED]/15 dark:bg-[#B48EAD]/20 border border-[#7C3AED]/40 dark:border-[#B48EAD]/40 text-[#6D28D9] dark:text-[#D8DEE9] font-mono text-[10px] font-extrabold rounded-md shadow-sm">
                    {codeText}
                  </code>
                );
              }

              return (
                <code className="px-1.5 py-0.5 bg-[#2E3440]/10 dark:bg-[#1E222A] text-[#BF616A] dark:text-[#EBCB8B] font-mono text-[10px] font-bold rounded border border-black/10 dark:border-white/10">
                  {children}
                </code>
              );
            }

            return (
              <div className="my-2 rounded-xl border border-black dark:border-white/20 overflow-hidden bg-[#2E3440] text-[#ECEFF4] shadow-sm">
                {match && (
                  <div className="px-3 py-1 bg-[#3B4252] border-b border-black/40 text-[9px] font-mono font-bold text-[#D8DEE9] uppercase flex justify-between items-center">
                    <span>{match[1]}</span>
                  </div>
                )}
                <pre className="p-3 overflow-x-auto font-mono text-[11px] leading-relaxed">
                  <code className={codeClassName} {...props}>
                    {children}
                  </code>
                </pre>
              </div>
            );
          },
          table: ({ children }) => (
            <div className="overflow-x-auto my-2 border border-black rounded-lg">
              <table className="w-full text-left border-collapse text-[11px]">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[#D8DEE9] dark:bg-[#2E3440] border-b border-black font-bold">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="p-2 border-r border-black/20 last:border-r-0 font-extrabold text-black dark:text-white">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="p-2 border-t border-black/10 dark:border-white/10 border-r border-black/10 dark:border-white/10 last:border-r-0">
              {children}
            </td>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
