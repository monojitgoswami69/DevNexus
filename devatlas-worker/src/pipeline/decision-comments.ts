import type { Node } from "web-tree-sitter";
import { walk } from "./ast-engine";
import type { DecisionComment } from "./types";

const anchor = /^(NOTE|WHY|HACK|FIXME)\s*[:-]\s*(.{10,180})/i;

export function collectDecisionComments(root: Node): DecisionComment[] {
  const comments: DecisionComment[] = [];
  walk(root, node => {
    if (node.type !== "comment") return;
    const lines = node.text.split(/\r?\n/);
    for (const [offset, line] of lines.entries()) {
      const content = line.trim().replace(/^(?:\/\/|\/\*+|#|\*)\s*/, "").replace(/\*\/$/, "").trim();
      const match = anchor.exec(content);
      if (match?.[1] && match[2]) {
        comments.push({ line: node.startPosition.row + offset + 1, kind: match[1].toUpperCase(), text: match[2].trim() });
      }
    }
  });
  return comments;
}
