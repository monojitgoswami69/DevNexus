import { nodeStore } from '@/lib/graphStore';
import ChatBotPanel from '@/components/ChatBotPanel';
import type { ExplorerModel } from '@/app/explorer/_hooks/useExplorerModel';

export function ExplorerChat({ indexId, graphVersion, hideGraph, isChatOpen, setIsChatOpen, chatWidth, setChatWidth, setSelectedNodeId, setActiveChangelogDiff, setActiveBlastRadius, centerOnNode }: Pick<ExplorerModel, 'indexId' | 'graphVersion' | 'hideGraph' | 'isChatOpen' | 'setIsChatOpen' | 'chatWidth' | 'setChatWidth' | 'setSelectedNodeId' | 'setActiveChangelogDiff' | 'setActiveBlastRadius' | 'centerOnNode'>) {
  if (hideGraph) return null;
  return (<>
      {/* INDEPENDENT PERSISTENT RESIZABLE AI CHATBOT PANEL */}
      <ChatBotPanel
        key={`${indexId ?? 'local'}:${graphVersion}`}
        indexId={indexId}
        isOpen={isChatOpen}
        onToggle={() => setIsChatOpen(!isChatOpen)}
        width={chatWidth}
        onWidthChange={setChatWidth}
        onSelectNode={(nodeId) => {
          const targetNode = nodeStore[nodeId];
          if (targetNode) {
            centerOnNode(targetNode);
          } else {
            setSelectedNodeId(nodeId);
          }
        }}
        onOpenChangelogDiff={setActiveChangelogDiff}
        onHighlightBlastRadius={(blast) => {
          setActiveBlastRadius(blast);
          if (blast) {
            const targetNode = nodeStore[blast.target_id];
            if (targetNode) centerOnNode(targetNode);
            else setSelectedNodeId(blast.target_id);
          }
        }}
      />
</>);
}
