import type { GraphNode } from '@/lib/graphStore';
import { getTypeStyle } from '@/lib/graphStore';
import { FileCode, Server, Code2, Globe, Database, Box, Package, Type as TypeIcon, Component as ComponentIcon, Milestone, User, Network, Timer, HardDrive, Package2 } from 'lucide-react';

// ─── Module-scope render helpers (pure, so memoized children can use them) ───

// Render 100% Solid Opaque Backdrop Mask (Never Transparent — Blocks Lines Underneath)
export function renderNodeBackdropMask(node: Pick<GraphNode, 'id' | 'name' | 'type'>, theme: string) {
  const bgMaskColor = theme === 'dark' ? '#2E3440' : '#ECEFF4';
  const { shape } = getTypeStyle(node.type);

  switch (shape) {
    case 'hexagon':
      return <polygon points="0,-28 24,-14 24,14 0,28 -24,14 -24,-14" fill={bgMaskColor} />;
    case 'rounded-rect':
      return <rect x="-26" y="-18" width="52" height="36" rx="8" fill={bgMaskColor} />;
    case 'diamond':
      return <polygon points="0,-24 24,0 0,24 -24,0" fill={bgMaskColor} />;
    case 'cylinder':
      return (
        <g>
          <path d="M -20,-14 L -20,14 A 20 8 0 0 0 20,14 L 20,-14 Z" fill={bgMaskColor} />
          <ellipse cx="0" cy="-14" rx="20" ry="8" fill={bgMaskColor} />
        </g>
      );
    case 'rounded-square':
      return <rect x="-22" y="-22" width="44" height="44" rx="10" fill={bgMaskColor} />;
    case 'file':
      return <path d="M -24,-18 L 12,-18 L 24,-6 L 24,18 L -24,18 Z" fill={bgMaskColor} />;
    case 'pentagon':
      return <polygon points="0,-24 23,-7 14,20 -14,20 -23,-7" fill={bgMaskColor} />;
    case 'trapezoid':
      return <polygon points="-16,-18 16,-18 24,18 -24,18" fill={bgMaskColor} />;
    case 'cube':
      return (
        <g>
          <path d="M -20,-8 L 0,-20 L 20,-8 L 20,12 L 0,24 L -20,12 Z" fill={bgMaskColor} />
        </g>
      );
    case 'banner':
      return <path d="M -22,-18 L 22,-18 L 22,10 L 0,22 L -22,10 Z" fill={bgMaskColor} />;
    case 'document':
      return <rect x="-20" y="-24" width="40" height="48" rx="4" fill={bgMaskColor} />;
    case 'media':
      return <rect x="-26" y="-19" width="52" height="38" rx="6" fill={bgMaskColor} />;
    case 'person':
      return (
        <g>
          <circle cx="0" cy="-12" r="12" fill={bgMaskColor} />
          <path d="M -20,24 C -20,4 20,4 20,24 Z" fill={bgMaskColor} />
        </g>
      );
    case 'cluster':
      return <ellipse cx="0" cy="0" rx="30" ry="24" fill={bgMaskColor} />;
    case 'chevron':
      return <path d="M -22,-16 L 2,-16 L 22,0 L 2,16 L -22,16 L -6,0 Z" fill={bgMaskColor} />;
    case 'stack':
      return <rect x="-24" y="-20" width="48" height="40" rx="6" fill={bgMaskColor} />;
    case 'octagon':
    default:
      return <polygon points="-8,-20 8,-20 20,-8 20,8 8,20 -8,20 -20,8 -20,-8" fill={bgMaskColor} />;
  }
}

// Render Professional SVG Node Shapes (Derived from node.type via getTypeStyle)
export function renderNodeShape(node: Pick<GraphNode, 'id' | 'name' | 'type'>, isSelected: boolean) {
  const strokeColor = '#000000';
  const strokeWidth = isSelected ? '3.5' : '2.5';
  const strokeDash = ('visibility' in node && node.visibility === 'private') ? '3 3' : 'none';

  const { shape, color } = getTypeStyle(node.type);

  switch (shape) {
    // 1. Service -> Large Hexagon (Top Anchor)
    case 'hexagon':
      return (
        <g>
          <polygon points="0,-28 24,-14 24,14 0,28 -24,14 -24,-14" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-white">
              <Server className="w-5 h-5 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 2. Function -> Wide Rounded Rectangle
    case 'rounded-rect':
      return (
        <g>
          <rect x="-26" y="-18" width="52" height="36" rx="8" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-[#2E3440]">
              <Code2 className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 3. APIEndpoint -> Diamond
    case 'diamond':
      return (
        <g>
          <polygon points="0,-24 24,0 0,24 -24,0" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-[#2E3440]">
              <Globe className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 4. DBTable -> Clean 3D Cylinder (Exposed Outer Edges Only)
    case 'cylinder':
      return (
        <g className="transition-all duration-200 hover:brightness-115 cursor-pointer">
          {/* Solid Cylinder Body Path */}
          <path
            d="M -20,-14 L -20,14 A 20 8 0 0 0 20,14 L 20,-14 Z"
            fill={color}
            stroke="none"
          />
          {/* Outer Exposed Bottom Arc */}
          <path
            d="M -20,14 A 20 8 0 0 0 20,14"
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
          />
          {/* Straight Side Wall Edges */}
          <line x1="-20" y1="-14" x2="-20" y2="14" stroke={strokeColor} strokeWidth={strokeWidth} />
          <line x1="20" y1="-14" x2="20" y2="14" stroke={strokeColor} strokeWidth={strokeWidth} />
          {/* Top Rim Ellipse Cap */}
          <ellipse cx="0" cy="-14" rx="20" ry="8" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} />
          {/* Database Icon Positioned at y=-1 */}
          <foreignObject x="-8" y="-1" width="16" height="16" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-[#2E3440]">
              <Database className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 5. Class -> Rounded Square (Dusty-Rose #D087A0)
    case 'rounded-square':
      return (
        <g>
          <rect x="-22" y="-22" width="44" height="44" rx="10" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-[#2E3440]">
              <Box className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 7. Module -> File shape (Folded Corner, Frost Blue #81A1C1)
    case 'file':
      return (
        <g>
          <path d="M -24,-18 L 12,-18 L 24,-6 L 24,18 L -24,18 Z" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <path d="M 12,-18 L 12,-6 L 24,-6" fill="none" stroke={strokeColor} strokeWidth={strokeWidth} />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-white">
              <FileCode className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 8. Type -> Pentagon (Frost Teal #8FBCBB)
    case 'pentagon':
      return (
        <g>
          <polygon points="0,-24 23,-7 14,20 -14,20 -23,-7" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-[#2E3440]">
              <TypeIcon className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 9. Component -> Trapezoid (Orange #D08770)
    case 'trapezoid':
      return (
        <g>
          <polygon points="-16,-18 16,-18 24,18 -24,18" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-[#2E3440]">
              <ComponentIcon className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 10. Package (workspace) -> Isometric Cube (Muted Blue #5E81AC)
    case 'cube':
      return (
        <g>
          <path d="M -20,-8 L 0,-20 L 20,-8 L 20,12 L 0,24 L -20,12 Z" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <path d="M -20,-8 L 0,4 L 20,-8 M 0,4 L 0,24" fill="none" stroke={strokeColor} strokeWidth={strokeWidth} />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-white">
              <Package2 className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 11. Decision -> Banner (Red #BF616A)
    case 'banner':
      return (
        <g>
          <path d="M -22,-18 L 22,-18 L 22,10 L 0,22 L -22,10 Z" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-10" y="-14" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-white">
              <Milestone className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 12. Document -> Page (Light #ECEFF4)
    case 'document':
      return (
        <g>
          <rect x="-20" y="-24" width="40" height="48" rx="4" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <line x1="-12" y1="-12" x2="12" y2="-12" stroke="#4C566A" strokeWidth="2.5" />
          <line x1="-12" y1="-4" x2="12" y2="-4" stroke="#4C566A" strokeWidth="2.5" />
          <line x1="-12" y1="4" x2="12" y2="4" stroke="#4C566A" strokeWidth="2.5" />
          <line x1="-12" y1="12" x2="4" y2="12" stroke="#4C566A" strokeWidth="2.5" />
        </g>
      );

    // 13. Asset -> Media Frame (Purple #B48EAD)
    case 'media':
      return (
        <g>
          <rect x="-26" y="-19" width="52" height="38" rx="6" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <path d="M -6,-8 L 8,0 L -6,8 Z" fill="#2E3440" />
        </g>
      );

    // 14. Author -> Person (Rose #D087A0)
    case 'person':
      return (
        <g>
          <circle cx="0" cy="-12" r="12" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <path d="M -20,24 C -20,4 20,4 20,24 Z" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-10" y="-20" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-white">
              <User className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 15. Subsystem -> Cluster Ellipse (Dark Slate #4C566A)
    case 'cluster':
      return (
        <g>
          <ellipse cx="0" cy="0" rx="30" ry="24" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-white">
              <Network className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 16. Job -> Chevron (Gold #EBCB8B)
    case 'chevron':
      return (
        <g>
          <path d="M -22,-16 L 2,-16 L 22,0 L 2,16 L -22,16 L -6,0 Z" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <foreignObject x="-12" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-[#2E3440]">
              <Timer className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 17. Infra -> Stacked Server (Frost Teal #8FBCBB)
    case 'stack':
      return (
        <g>
          <rect x="-24" y="-20" width="48" height="40" rx="6" fill={color} stroke={strokeColor} strokeWidth={strokeWidth} className="transition-all duration-200 hover:brightness-115 cursor-pointer" />
          <line x1="-24" y1="-7" x2="24" y2="-7" stroke={strokeColor} strokeWidth={strokeWidth} />
          <line x1="-24" y1="6" x2="24" y2="6" stroke={strokeColor} strokeWidth={strokeWidth} />
          <circle cx="-16" cy="-13.5" r="2.5" fill="#2E3440" />
          <circle cx="-16" cy="-0.5" r="2.5" fill="#2E3440" />
          <foreignObject x="0" y="8" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-[#2E3440]">
              <HardDrive className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );

    // 6. ExternalPackage -> Octagon (Teal-Gray #5E81AC)
    case 'octagon':
    default:
      return (
        <g>
          <polygon
            points="-8,-20 8,-20 20,-8 20,8 8,20 -8,20 -20,8 -20,-8"
            fill={color}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={strokeDash}
            className="transition-all duration-200 hover:brightness-115 cursor-pointer"
          />
          <foreignObject x="-10" y="-10" width="20" height="20" className="pointer-events-none">
            <div className="w-full h-full flex items-center justify-center text-white">
              <Package className="w-4 h-4 stroke-[2.5]" />
            </div>
          </foreignObject>
        </g>
      );
  }
}
