'use client';

import { useState, useEffect, useRef } from 'react';
import { getActiveGraphPayloadJson, isDemoGraphActive, nodeStore } from '@/lib/graphStore';
import { 
  Send, 
  Terminal, 
  ChevronRight,
  ChevronDown,
  ChevronUp, 
  GripVertical,
  Loader2,
  Wrench,
  Sparkles
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { getBlastRadii, isChatReply, type BlastRadiusData, type ChangelogDiffData } from '@/lib/chatContract';

// ─── Types ───

interface ToolCallInfo {
  name: string;
  args: Record<string, unknown>;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  isLoading?: boolean;
  loadingStage?: string | undefined;
  toolCalls?: ToolCallInfo[];
  resolvedNodes?: { id: string; name: string; type: string }[];
  predictedChangelog?: ChangelogDiffData | undefined;
  blastRadii?: BlastRadiusData[];
}

interface ChatBotPanelProps {
  indexId: string | null;
  isOpen: boolean;
  onToggle: () => void;
  width: number;
  onWidthChange: (width: number) => void;
  onSelectNode?: (nodeId: string) => void;
  onOpenChangelogDiff?: (diff: ChangelogDiffData) => void;
  onHighlightBlastRadius?: (blast: BlastRadiusData | null) => void;
}

// ─── Component ───

export default function ChatBotPanel({ indexId, isOpen, onToggle, width, onWidthChange, onSelectNode, onOpenChangelogDiff, onHighlightBlastRadius }: ChatBotPanelProps) {
  const [inputText, setInputText] = useState('');
  const [isResizing, setIsResizing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => () => activeRequest.current?.abort(), []);
  const [expandedToolCalls, setExpandedToolCalls] = useState<Set<string>>(new Set());
  
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'msg-welcome',
      sender: 'bot',
      text: 'Hello! I\'m your DevAtlas AI Assistant. Ask me anything about the codebase — function dependencies, service architectures, database schemas, or commit history. I query the live knowledge graph to answer.'
    }
  ]);

  // Auto scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Focus input when panel opens
  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => inputRef.current?.focus(), 400);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // Mouse drag handler for panel resizing
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const newWidth = window.innerWidth - e.clientX;
      const clampedWidth = Math.min(Math.max(newWidth, 300), 600);
      onWidthChange(clampedWidth);
    };

    const handleMouseUp = () => setIsResizing(false);

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, onWidthChange]);

  // Toggle tool call expansion
  const toggleToolCalls = (msgId: string) => {
    setExpandedToolCalls(prev => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId);
      else next.add(msgId);
      return next;
    });
  };

  // ─── Send Handler ───
  const handleSend = async (textToSend?: string) => {
    const query = textToSend || inputText;
    if (!query.trim() || activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;

    const userMsgId = `usr-${Date.now()}`;
    const botMsgId = `bot-${Date.now()}`;

    // Add user message
    const userMsg: ChatMessage = {
      id: userMsgId,
      sender: 'user',
      text: query,
    };

    // Add loading bot message
    const loadingMsg: ChatMessage = {
      id: botMsgId,
      sender: 'bot',
      text: '',
      isLoading: true,
      loadingStage: 'Querying the graph…',
    };

    setMessages(prev => [...prev, userMsg, loadingMsg]);
    if (!textToSend) setInputText('');
    setIsProcessing(true);

    try {
      // Build conversation history for context
      const history = messages
        .filter(m => !m.isLoading && m.text)
        .map(m => ({
          role: m.sender === 'user' ? 'user' as const : 'bot' as const,
          text: m.text,
        }));

      const turn = { query, history: history.slice(-6) };
      // A saved index is resolved server-side, including shared-index access.
      // Only legacy browser-cached graphs travel in the request.
      const body = indexId ? JSON.stringify({ ...turn, mode: 'indexed', indexId })
        : isDemoGraphActive() ? JSON.stringify({ ...turn, mode: 'demo' })
        : `{"query":${JSON.stringify(query)},"history":${JSON.stringify(turn.history)},"mode":"indexed","graph":${getActiveGraphPayloadJson()}}`;

      const res = await fetch('/api/chat', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({ error: 'Unknown error' }));
        throw new Error(errData.error || `HTTP ${res.status}`);
      }

      const data: unknown = await res.json();
      if (controller.signal.aborted) return;
      if (!isChatReply(data)) throw new Error('Invalid chat response');
      const blastRadii = getBlastRadii(data);

      // Replace loading message with real answer
      setMessages(prev => prev.map(m => m.id === botMsgId ? {
        ...m,
        text: data.answer || 'I couldn\'t generate an answer. Please try again.',
        isLoading: false,
        loadingStage: undefined,
        toolCalls: data.toolCalls?.map((tc: ToolCallInfo) => ({ name: tc.name, args: tc.args })) || [],
        resolvedNodes: data.resolvedNodes || [],
        predictedChangelog: data.predictedChangelog || undefined,
        blastRadii,
      } : m));

      if (blastRadii.length > 1) {
        onHighlightBlastRadius?.(null);
      } else if (blastRadii[0] && onHighlightBlastRadius) {
        onHighlightBlastRadius(blastRadii[0]);
      } else if (data.highlightedNodeId && onSelectNode) {
        onSelectNode(data.highlightedNodeId);
      }

    } catch (error) {
      if (controller.signal.aborted) return;
      const errorMessage = error instanceof Error ? error.message : 'An unexpected error occurred';
      
      setMessages(prev => prev.map(m => m.id === botMsgId ? {
        ...m,
        text: `⚠️ ${errorMessage}`,
        isLoading: false,
        loadingStage: undefined,
      } : m));
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
      if (!controller.signal.aborted) setIsProcessing(false);
    }
  };

  // ─── Render ───
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div 
          id="chatbot-drawer"
          initial={{ x: '100%' }}
          animate={{ x: 0 }}
          exit={{ x: '100%' }}
          transition={{ type: 'spring', stiffness: 350, damping: 32 }}
          style={{ width: `${width}px` }}
          className="fixed top-0 right-0 bottom-0 bg-[#E5E9F0] dark:bg-[#3B4252] border-l-2 border-black shadow-neo-lg z-40 flex flex-col font-mono text-[#2E3440] dark:text-[#ECEFF4] rounded-none max-w-full sm:max-w-[85vw]"
          onWheel={(e) => e.stopPropagation()}
        >
          
          {/* Left Border Drag Handle */}
          <div 
            onMouseDown={() => setIsResizing(true)}
            className="absolute top-0 bottom-0 -left-0.5 w-1 cursor-col-resize hover:bg-[#9B308F] group flex items-center justify-center transition-colors z-50"
            title="Drag to resize panel width"
          >
            <GripVertical className="w-2 h-2 text-[#4C566A] dark:text-[#D8DEE9] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>

          {/* Header */}
          <div className="p-4 border-b-2 border-black bg-[#ECEFF4] dark:bg-[#2E3440] flex items-center justify-between shrink-0 rounded-none">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#EBCB8B]" />
              <span className="font-extrabold text-xs uppercase tracking-wider font-mono text-black dark:text-[#ECEFF4]">DevAtlas Assistant</span>
            </div>
            <button
              onClick={onToggle}
              className="p-1.5 bg-[#EBCB8B] text-black border-2 border-black shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer rounded-xl flex items-center justify-center"
              title="Collapse Assistant"
            >
              <ChevronRight className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>

          {/* Message Stream */}
          <div className="flex-1 p-4 overflow-y-auto space-y-4 custom-chatbar-scrollbar">
            {messages.map(msg => (
              <div 
                key={msg.id}
                className={`flex flex-col gap-1 ${msg.sender === 'user' ? 'items-end my-1' : 'items-start'}`}
              >
                {/* User Message */}
                {msg.sender === 'user' && (
                  <div className="p-3 border-2 border-black max-w-[85%] text-xs shadow-neo-sm rounded-2xl bg-[#88C0D0] text-black font-extrabold mb-1">
                    {msg.text}
                  </div>
                )}

                {/* Bot Loading State */}
                {msg.sender === 'bot' && msg.isLoading && (
                  <div className="w-full pt-2 pb-1 px-1">
                    <div className="flex items-center gap-2 text-xs text-[#7C3AED] dark:text-[#B48EAD] font-extrabold">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span className="uppercase tracking-wider text-[10px]">{msg.loadingStage}</span>
                    </div>
                  </div>
                )}

                {/* Bot Answer */}
                {msg.sender === 'bot' && !msg.isLoading && msg.text && (
                  <div className="w-full space-y-2.5 pt-1.5 pb-1 px-0.5">
                    {/* Answer Text - Direct in panel (no bubble box) */}
                    <div className="text-xs text-black dark:text-[#ECEFF4] font-medium leading-relaxed break-words">
                      <MarkdownRenderer content={msg.text} />
                    </div>

                    {/* Resolved Nodes Badge */}
                    {msg.resolvedNodes && msg.resolvedNodes.length > 0 && (
                      <div className="flex flex-wrap gap-1 px-1">
                        {msg.resolvedNodes.map(n => (
                          <span 
                            key={n.id}
                            className="text-[9px] px-1.5 py-0.5 bg-[#ECEFF4] dark:bg-[#2E3440] border border-black font-extrabold text-[#7C3AED] dark:text-[#B48EAD] rounded-md"
                          >
                            {n.name} ({n.type})
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Tool Call Transparency (Collapsible) */}
                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="px-1">
                        <button
                          onClick={() => toggleToolCalls(msg.id)}
                          className="flex items-center gap-1 text-[10px] font-extrabold text-black dark:text-[#D8DEE9] uppercase tracking-wider hover:text-[#7C3AED] transition-colors cursor-pointer"
                        >
                          <Wrench className="w-3 h-3" />
                          <span>{msg.toolCalls.length} tool call{msg.toolCalls.length !== 1 ? 's' : ''}</span>
                          {expandedToolCalls.has(msg.id) ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>

                        <AnimatePresence>
                          {expandedToolCalls.has(msg.id) && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2 }}
                              className="overflow-hidden"
                            >
                              <div className="mt-1.5 space-y-1">
                                {msg.toolCalls.map((tc, i) => (
                                  <div 
                                    key={i}
                                    className="bg-[#ECEFF4] dark:bg-[#2E3440] border-2 border-black p-2.5 text-xs font-mono rounded-xl shadow-sm"
                                  >
                                    <span className="text-[#15803D] dark:text-[#00FF9D] font-black">{tc.name}</span>
                                    <span className="text-black dark:text-[#D8DEE9] font-bold">(</span>
                                    <span className="text-[#B45309] dark:text-[#FDE047] font-bold">{JSON.stringify(tc.args)}</span>
                                    <span className="text-black dark:text-[#D8DEE9] font-bold">)</span>
                                  </div>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}

                    {onHighlightBlastRadius && !!msg.blastRadii?.length && (
                      <div className="mt-2.5 px-1 space-y-2">
                        {msg.blastRadii.map((blast) => {
                          const node = nodeStore[blast.target_id];
                          const source = node?.file_path
                            ? `${node.file_path}${node.line_range ? `:${node.line_range.start}` : ''}`
                            : blast.target_id;
                          return (
                            <button
                              key={blast.target_id}
                              type="button"
                              onClick={() => onHighlightBlastRadius(blast)}
                              className="w-full bg-[#D08770] text-black border-2 border-black px-3.5 py-2 text-xs font-mono font-black shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer rounded-xl flex flex-col items-center justify-center gap-0.5"
                            >
                              <span className="uppercase tracking-tight">
                                Blast radius · {blast.severity} ({blast.total_impacted} impacted)
                              </span>
                              <span className="text-[10px]">Highlight {blast.target_name} impact rings</span>
                              <span className="break-all text-[10px]">{source}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Predicted Graph Changelog Action Pill Button */}
                    {msg.predictedChangelog && onOpenChangelogDiff && (
                      <div className="mt-2.5 px-1">
                        <button
                          onClick={() => onOpenChangelogDiff(msg.predictedChangelog!)}
                          className="w-full bg-[#FFE600] text-black border-2 border-black px-3.5 py-2.5 text-xs font-mono font-black shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer rounded-xl flex flex-col items-center justify-center gap-0.5"
                        >
                          <span className="uppercase tracking-tight">PREDICTED GRAPH CHANGELOG</span>
                          <span className="uppercase tracking-tight text-[11px] opacity-90">[View Before & After Diff]</span>
                        </button>
                      </div>
                    )}

                    {/* Faint Separator Line Below Answer */}
                    <div className="pt-3 pb-1">
                      <div className="h-[1px] w-full bg-black/15 dark:bg-white/15" />
                    </div>
                  </div>
                )}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Box */}
          <form 
            onSubmit={(e) => { e.preventDefault(); handleSend(); }}
            className="p-3 border-t-2 border-black bg-[#ECEFF4] dark:bg-[#2E3440] flex gap-2 shrink-0"
          >
            <div className="flex-1 bg-[#E5E9F0] dark:bg-[#3B4252] border-2 border-black flex items-center px-3 py-1 shadow-neo-sm rounded-xl">
              <Terminal className="w-4 h-4 text-black dark:text-[#D8DEE9] mr-2 shrink-0" />
              <input 
                ref={inputRef}
                type="text"
                placeholder="Ask about the codebase..."
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                disabled={isProcessing}
                className="bg-transparent border-none text-xs text-black dark:text-[#ECEFF4] placeholder:text-black/50 dark:placeholder-[#D8DEE9]/50 font-bold focus:outline-none w-full py-1"
              />
            </div>
            
            <button
              type="submit"
              disabled={isProcessing || !inputText.trim()}
              className={`bg-[#EBCB8B] text-black border-2 border-black p-2.5 font-extrabold shadow-neo-sm transition-all shrink-0 rounded-xl ${
                isProcessing || !inputText.trim()
                  ? 'opacity-50 cursor-not-allowed'
                  : 'hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_#000000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none cursor-pointer'
              }`}
            >
              {isProcessing ? (
                <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
              ) : (
                <Send className="w-4 h-4 stroke-[2.5]" />
              )}
            </button>
          </form>

        </motion.div>
      )}
    </AnimatePresence>
  );
}
