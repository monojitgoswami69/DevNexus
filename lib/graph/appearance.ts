import type { NodeType } from './types';

// --- DECOUPLED RENDER-TIME STYLING & POSITIONING ---
export type NodeShape =
  | 'hexagon'
  | 'rounded-rect'
  | 'diamond'
  | 'cylinder'
  | 'square'
  | 'rounded-square'
  | 'octagon'
  | 'file'
  | 'pentagon'
  | 'trapezoid'
  | 'cube'
  | 'banner'
  | 'document'
  | 'media'
  | 'person'
  | 'cluster'
  | 'chevron'
  | 'stack';

export interface NodeTypeStyle {
  shape: NodeShape;
  color: string;
  label: string;
}

export function getTypeStyle(type: NodeType): NodeTypeStyle {
  switch (type) {
    case 'Service':
      return { shape: 'hexagon', color: '#B48EAD', label: 'Service' };
    case 'Function':
      return { shape: 'rounded-rect', color: '#88C0D0', label: 'Function' };
    case 'APIEndpoint':
      return { shape: 'diamond', color: '#EBCB8B', label: 'APIEndpoint' };
    case 'DBTable':
      return { shape: 'cylinder', color: '#A3BE8C', label: 'DBTable' };
    case 'Class':
      return { shape: 'rounded-square', color: '#D087A0', label: 'Class' };
    case 'ExternalPackage':
      return { shape: 'octagon', color: '#5E81AC', label: 'ExternalPackage' };
    case 'Module':
      return { shape: 'file', color: '#81A1C1', label: 'Module' };
    case 'Type':
      return { shape: 'pentagon', color: '#8FBCBB', label: 'Type' };
    case 'Component':
      return { shape: 'trapezoid', color: '#D08770', label: 'Component' };
    case 'Document':
      return { shape: 'document', color: '#ECEFF4', label: 'Document' };
    case 'Decision':
      return { shape: 'banner', color: '#BF616A', label: 'Decision' };
    case 'Asset':
      return { shape: 'media', color: '#B48EAD', label: 'Asset' };
    case 'Author':
      return { shape: 'person', color: '#D087A0', label: 'Author' };
    case 'Subsystem':
      return { shape: 'cluster', color: '#4C566A', label: 'Subsystem' };
    case 'Job':
      return { shape: 'chevron', color: '#EBCB8B', label: 'Job' };
    case 'Infra':
      return { shape: 'stack', color: '#8FBCBB', label: 'Infra' };
    case 'Package':
      return { shape: 'cube', color: '#5E81AC', label: 'Package' };
  }
}
export type LabelPosition = 'bottom' | 'top' | 'left' | 'right';

// Uniform Bottom Placement for Un-Overlapped Grid Cells
export const nodeLabelPositions: Record<string, LabelPosition> = new Proxy({} as Record<string, LabelPosition>, {
  get() {
    return 'bottom';
  },
});
