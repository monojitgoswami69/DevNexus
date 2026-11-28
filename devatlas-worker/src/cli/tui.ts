import { stdin, stdout } from 'node:process';
import { createInterface, emitKeypressEvents, type Key } from 'node:readline';
import type { GraphData, GraphEdge, GraphNode } from '../../../shared/graph-types';
import { answerGraphQuestion } from './chat';

type View = 'browse' | 'node' | 'upstream' | 'downstream' | 'chat';
type Prompt = 'search' | 'filter' | 'chat';
type NodeEntry = { node: GraphNode; relationship?: GraphEdge['label'] };
type History = Parameters<typeof answerGraphQuestion>[1];
type NavSnapshot = { view: View; node: GraphNode | undefined; selection: number; scroll: number };

const controls = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu;
const supportsColor = () => Boolean(stdout.isTTY && !process.env.NO_COLOR);

function ansi(code: string, text: string): string {
  return supportsColor() ? `\u001b[${code}m${text}\u001b[0m` : text;
}

const style = {
  bold: (text: string) => ansi('1', text),
  dim: (text: string) => ansi('2', text),
  cyan: (text: string) => ansi('36', text),
  green: (text: string) => ansi('32', text),
  yellow: (text: string) => ansi('33', text),
  magenta: (text: string) => ansi('35', text),
  selected: (text: string) => ansi('1;36', text),
};

function clean(value: string): string {
  return value.replace(controls, ' ');
}

function location(node: GraphNode): string {
  return node.file_path ? `${node.file_path}${node.line_range ? `:${node.line_range.start}` : ''}` : '';
}

function describe(node: GraphNode): string {
  return [`[${node.type}] ${node.name}`, location(node)].filter(Boolean).join('  ');
}

function padRight(text: string, width: number): string {
  const len = [...text].length;
  return len >= width ? text : `${text}${' '.repeat(width - len)}`;
}

export class GraphBrowser {
  view: View = 'browse';
  selection = 0;
  scroll = 0;
  node?: GraphNode | undefined;
  search = '';
  filter = '';
  message = '';
  history: History = [];
  highlightedNodeId: string | null = null;
  chatPending = false;
  pendingQuestion = '';
  readonly kinds: string[];

  private readonly byId: Map<string, GraphNode>;
  private readonly browseEntries: NodeEntry[];
  private readonly incoming = new Map<string, NodeEntry[]>();
  private readonly outgoing = new Map<string, NodeEntry[]>();
  private matches: NodeEntry[];
  private navStack: NavSnapshot[] = [];

  constructor(readonly graph: GraphData, readonly workspaceName?: string) {
    this.byId = new Map(graph.nodes.map((node) => [node.id, node]));
    this.kinds = [...new Set(graph.nodes.map((node) => node.type))].sort();
    this.browseEntries = [...graph.nodes]
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      .map((node) => ({ node }));
    this.matches = this.browseEntries;
    for (const edge of graph.edges) {
      const source = this.byId.get(edge.source);
      const target = this.byId.get(edge.target);
      if (!source || !target) continue;
      this.addRelationship(this.incoming, target.id, source, edge.label);
      this.addRelationship(this.outgoing, source.id, target, edge.label);
    }
    const byLabelAndName = (a: NodeEntry, b: NodeEntry) =>
      (a.relationship ?? '').localeCompare(b.relationship ?? '') ||
      a.node.name.localeCompare(b.node.name) ||
      a.node.id.localeCompare(b.node.id);
    for (const list of this.incoming.values()) list.sort(byLabelAndName);
    for (const list of this.outgoing.values()) list.sort(byLabelAndName);
  }

  private addRelationship(
    index: Map<string, NodeEntry[]>, id: string, node: GraphNode, relationship: GraphEdge['label'],
  ): void {
    const entries = index.get(id) ?? [];
    entries.push({ node, relationship });
    index.set(id, entries);
  }

  go(view: View, pushHistory = true): void {
    if (pushHistory && this.view !== view) {
      this.navStack.push({ view: this.view, node: this.node, selection: this.selection, scroll: this.scroll });
      if (this.navStack.length > 25) this.navStack.shift();
    }
    this.view = view;
    this.selection = 0;
    this.scroll = 0;
    this.message = '';
  }

  back(): void {
    const previous = this.navStack.pop();
    if (!previous) {
      if (this.view !== 'browse') {
        this.view = 'browse';
        this.selection = 0;
        this.scroll = 0;
      }
      this.message = '';
      return;
    }
    this.view = previous.view;
    this.node = previous.node;
    this.selection = Math.max(0, Math.min(Math.max(0, this.entries().length - 1), previous.selection));
    this.scroll = Math.max(0, previous.scroll);
    this.message = '';
  }

  clearFilters(): void {
    if (!this.search && !this.filter) return;
    this.search = '';
    this.filter = '';
    this.matches = this.browseEntries;
    this.selection = 0;
    this.scroll = 0;
    this.message = 'Cleared search and type filters.';
  }

  filterBy(prompt: 'search' | 'filter', value: string): void {
    const query = value.trim().toLowerCase();
    if (prompt === 'filter' && query && !this.kinds.some((kind) => kind.toLowerCase() === query)) {
      this.message = `Available types: ${this.kinds.join(', ') || 'none'}`;
      return;
    }
    this[prompt] = query;
    const terms = this.search.split(/\s+/u).filter(Boolean);
    this.matches = this.browseEntries.filter(({ node }) => {
      if (this.filter && node.type.toLowerCase() !== this.filter) return false;
      const haystack = `${node.name} ${node.id} ${node.file_path ?? ''}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
    this.navStack = [];
    this.go('browse', false);
  }

  entries(): NodeEntry[] {
    if (this.view === 'browse') return this.matches;
    if (this.view === 'upstream') return this.incoming.get(this.node?.id ?? '') ?? [];
    if (this.view === 'downstream') return this.outgoing.get(this.node?.id ?? '') ?? [];
    return [];
  }

  open(node: GraphNode | undefined): void {
    if (!node) return;
    if (this.view === 'node' && this.node?.id === node.id) return;
    this.go('node');
    this.node = node;
  }

  openEntry(input: string): void {
    const entry = /^\d+$/u.test(input) ? this.entries()[Number(input) - 1] : undefined;
    const node = entry?.node ?? this.byId.get(input);
    if (!node) {
      this.message = 'Use a listed node number or an exact node ID.';
      return;
    }
    this.open(node);
  }

  neighborhood(view: 'upstream' | 'downstream'): void {
    const node = this.view === 'node' ? this.node : this.entries()[this.selection]?.node ?? this.node;
    if (!node) return;
    if (this.view === view && this.node?.id === node.id) return;
    this.go(view);
    this.node = node;
  }

  highlightedNode(): GraphNode | undefined {
    return this.highlightedNodeId ? this.byId.get(this.highlightedNodeId) : undefined;
  }

  details(): string[] {
    if (!this.node) return [];
    const { id, ai_analysis, line_range, file_path } = this.node;
    const upstream = this.incoming.get(id)?.length ?? 0;
    const downstream = this.outgoing.get(id)?.length ?? 0;
    return [
      describe(this.node),
      `ID: ${id}`,
      ...(file_path && line_range ? [`Lines ${line_range.start}–${line_range.end}`] : []),
      `${upstream} incoming · ${downstream} outgoing relationships`,
      ...(ai_analysis ? ['', ...ai_analysis.split(/\r?\n/u)] : ['', 'No AI summary recorded for this node.']),
    ];
  }

  openHighlight(): void {
    const node = this.highlightedNode();
    if (node) this.open(node);
    else this.message = 'The latest answer has no referenced node.';
  }

  async ask(question: string, signal?: AbortSignal): Promise<void> {
    const trimmed = question.trim();
    if (!trimmed || this.chatPending) return;
    if (this.view !== 'chat') this.go('chat');
    else this.message = '';
    this.chatPending = true;
    this.pendingQuestion = trimmed;
    this.highlightedNodeId = null;
    this.scroll = 0;
    try {
      const result = await answerGraphQuestion(trimmed, this.history, this.graph, signal);
      this.history.push(
        { role: 'user', text: trimmed },
        { role: 'bot', text: result.answer },
      );
      this.history = this.history.slice(-12);
      this.highlightedNodeId = result.highlightedNodeId;
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        this.message = error instanceof Error ? error.message : 'Could not answer the question.';
      }
    } finally {
      this.chatPending = false;
      this.pendingQuestion = '';
      this.scroll = 0;
    }
  }

  chatLines(): string[] {
    const lines = this.history.flatMap(({ role, text }) => [
      role === 'user' ? 'You' : 'DevAtlas',
      ...text.split(/\r?\n/u),
      '',
    ]);
    if (this.pendingQuestion) {
      lines.push('You', this.pendingQuestion, '', 'Looking through the graph…');
    } else if (!lines.length) {
      lines.push('No chat messages yet. Press c to ask about this repository.');
    }
    return lines;
  }
}

function wrap(lines: string[], width: number): string[] {
  return lines.flatMap((line) => {
    const words = clean(line).split(/\s+/u);
    const result = [''];
    for (const word of words) {
      const last = result.length - 1;
      const current = result[last] ?? '';
      const characters = [...word];
      if ([...current].length + characters.length + Number(Boolean(current)) <= width) {
        result[last] = current ? `${current} ${word}` : word;
        continue;
      }
      if (!current) result.pop();
      for (let index = 0; index < characters.length; index += width) {
        result.push(characters.slice(index, index + width).join(''));
      }
    }
    return result;
  });
}

function viewTitle(browser: GraphBrowser): string {
  switch (browser.view) {
    case 'browse':
      return [
        'Browse', browser.search && `Search: ${browser.search}`, browser.filter && `Type: ${browser.filter}`,
      ].filter(Boolean).join('  ·  ');
    case 'upstream':
      return `Upstream · ${browser.node?.name} (incoming edges)`;
    case 'downstream':
      return `Downstream · ${browser.node?.name} (outgoing edges)`;
    case 'node':
      return 'Node details';
    case 'chat':
      return 'Graph chat';
  }
}

function entryLabel(entry: NodeEntry): string {
  return [entry.relationship, describe(entry.node)].filter(Boolean).join('  ');
}

function styledEntryLine(entry: NodeEntry, selected: boolean, width: number): string {
  const plain = [...clean(`${selected ? '›' : ' '} ${entryLabel(entry)}`)].slice(0, width).join('');
  if (!supportsColor()) return plain;
  return selected ? style.selected(padRight(plain, width)) : plain;
}

async function runKeyboard(browser: GraphBrowser): Promise<void> {
  const escape = '\u001b[';
  const controlsHint = '↑↓/jk Move · Enter Open · / Search · f Filter · x Clear · u Up · d Down · c Chat · Esc Back · q Quit';
  const wasRaw = stdin.isRaw;
  const requests = new AbortController();
  let prompt: Prompt | undefined;
  let input = '';
  let closed = false;
  let pageSize = 1;
  let maxScroll = 0;

  const paint = () => {
    if (closed) return;
    const width = Math.max(1, (stdout.columns || 80) - 1);
    const height = Math.max(1, stdout.rows || 24);
    const clip = (line: string) => [...clean(line)].slice(0, width).join('');
    const divider = '─'.repeat(Math.min(width, 80));
    const headerPlain = [
      [
        'DevAtlas',
        browser.workspaceName,
        `${browser.graph.nodes.length} nodes`,
        `${browser.graph.edges.length} edges`,
      ].filter(Boolean).join(' · '),
      viewTitle(browser),
      divider,
    ].map(clip);
    const promptLabel = prompt ? `${prompt} ${prompt === 'chat' ? '' : '(blank clears) '}> ` : '';
    const visibleInput = [...input].slice(-Math.max(1, width - promptLabel.length)).join('');
    const highlighted = browser.highlightedNode();
    const chatHint = highlighted
      ? `c Ask · ↑↓/jk Scroll · Enter Open ${highlighted.name} · Esc Back · q Quit`
      : 'c Ask · ↑↓/jk Scroll · Esc Back · q Quit';
    const footerPlain = [
      divider,
      browser.message || (prompt === 'filter' ? `Types: ${browser.kinds.join(', ')}` : ''),
      prompt
        ? `${promptLabel}${visibleInput}`
        : browser.view === 'chat'
          ? chatHint
          : controlsHint,
    ];
    pageSize = Math.max(1, height - headerPlain.length - footerPlain.length);
    const entries = browser.entries();
    let body: string[];
    if (browser.view === 'node' || browser.view === 'chat') {
      const lines = wrap(browser.view === 'node' ? browser.details() : browser.chatLines(), width);
      maxScroll = Math.max(0, lines.length - pageSize);
      browser.scroll = Math.min(maxScroll, browser.scroll);
      const offset = browser.view === 'chat'
        ? maxScroll - browser.scroll
        : browser.scroll;
      body = lines.slice(offset, offset + pageSize).map((line) => {
        const clipped = clip(line);
        if (!supportsColor()) return clipped;
        if (browser.view === 'chat' && clipped === 'You') return style.green(clipped);
        if (browser.view === 'chat' && clipped === 'DevAtlas') return style.cyan(clipped);
        if (browser.view === 'chat' && clipped === 'Looking through the graph…') return style.magenta(clipped);
        if (browser.view === 'node' && clipped.startsWith('ID: ')) return style.dim(clipped);
        return clipped;
      });
      if (maxScroll > 0) {
        const pos = browser.view === 'chat'
          ? `Lines ${offset + 1}–${Math.min(lines.length, offset + pageSize)} of ${lines.length}`
          : `Line ${offset + 1} of ${lines.length}`;
        footerPlain[0] = `${pos} ${divider}`.slice(0, width);
      }
    } else {
      if (browser.selection < browser.scroll) browser.scroll = browser.selection;
      else if (browser.selection >= browser.scroll + pageSize) browser.scroll = browser.selection - pageSize + 1;
      const maxListScroll = Math.max(0, entries.length - pageSize);
      browser.scroll = Math.max(0, Math.min(maxListScroll, browser.scroll));
      body = entries
        .slice(browser.scroll, browser.scroll + pageSize)
        .map((entry, index) => styledEntryLine(entry, browser.scroll + index === browser.selection, width));
      if (!body.length) body = [supportsColor() ? style.dim('No nodes found.') : 'No nodes found.'];
      if (entries.length) {
        const range = `${browser.selection + 1} of ${entries.length}`;
        footerPlain[0] = `${range}  ${divider}`.slice(0, width);
      }
    }
    while (body.length < pageSize) body.push('');
    const header = supportsColor()
      ? [style.bold(style.cyan(headerPlain[0]!)), style.bold(headerPlain[1]!), style.dim(headerPlain[2]!)]
      : headerPlain;
    const footerClipped = footerPlain.map(clip);
    const footer = supportsColor()
      ? [
          style.dim(footerClipped[0]!),
          browser.message ? style.yellow(footerClipped[1]!) : style.dim(footerClipped[1]!),
          prompt ? style.bold(footerClipped[2]!) : style.dim(footerClipped[2]!),
        ]
      : footerClipped;
    stdout.write(`${escape}H${escape}2J${[...header, ...body, ...footer].slice(0, height).join('\r\n')}`);
  };

  await new Promise<void>((resolve) => {
    const close = () => {
      if (closed) return;
      closed = true;
      requests.abort();
      stdin.off('keypress', onKey);
      stdin.off('end', close);
      stdout.off('resize', paint);
      process.off('SIGINT', close);
      process.off('SIGTERM', close);
      stdin.setRawMode(wasRaw);
      stdin.pause();
      stdout.write(`${escape}?25h${escape}?1049l`);
      resolve();
    };
    const onKey = (value: string | undefined, key: Key) => {
      if (key.ctrl && key.name === 'c') return close();
      if (prompt) {
        switch (key.name) {
          case 'escape':
            prompt = undefined;
            break;
          case 'return': {
            const field = prompt;
            prompt = undefined;
            if (field === 'chat') void browser.ask(input, requests.signal).then(paint);
            else browser.filterBy(field, input);
            break;
          }
          case 'backspace':
            input = [...input].slice(0, -1).join('');
            break;
          default:
            if (value && !key.ctrl && !key.meta) input += clean(value);
        }
        paint();
        return;
      }

      const moveKey = key.name ?? (value === 'j' ? 'down' : value === 'k' ? 'up' : '');
      const delta = { up: -1, down: 1, pageup: -pageSize, pagedown: pageSize }[moveKey];
      if (delta !== undefined) {
        if (browser.view === 'node') browser.scroll = Math.max(0, browser.scroll + delta);
        else if (browser.view === 'chat') browser.scroll = Math.max(0, browser.scroll - delta);
        else browser.selection = Math.max(0, Math.min(browser.entries().length - 1, browser.selection + delta));
      } else if (key.name === 'home' || key.name === 'end' || value === 'g' || value === 'G') {
        const end = key.name === 'end' || value === 'G';
        if (browser.view === 'node') browser.scroll = end ? maxScroll : 0;
        else if (browser.view === 'chat') browser.scroll = end ? 0 : maxScroll;
        else browser.selection = end ? Math.max(0, browser.entries().length - 1) : 0;
      } else if (key.name === 'return') {
        if (browser.view === 'chat') browser.openHighlight();
        else browser.open(browser.entries()[browser.selection]?.node);
      } else if (key.name === 'escape' || key.name === 'backspace' || value === 'b') {
        if (browser.view === 'browse' && (browser.search || browser.filter)) browser.clearFilters();
        else browser.back();
      } else if (value === 'x') {
        browser.clearFilters();
      } else if (value === 'u' || value === 'd') {
        browser.neighborhood(value === 'u' ? 'upstream' : 'downstream');
      } else if (value === '/' || value === 'f' || value === 'c') {
        prompt = value === '/' ? 'search' : value === 'f' ? 'filter' : 'chat';
        if (prompt === 'chat') {
          if (browser.view !== 'chat') browser.go('chat');
          if (browser.chatPending) prompt = undefined;
        }
        input = '';
        browser.message = '';
      } else if (value === 'q' || (key.ctrl && key.name === 'd')) {
        return close();
      }
      paint();
    };
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.on('keypress', onKey);
    stdin.once('end', close);
    stdout.on('resize', paint);
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
    stdout.write(`${escape}?1049h${escape}?25l`);
    stdin.resume();
    paint();
  });
}

const commandHelp = 'Commands: browse, search <text>, filter <type>, clear, open <number|id>, back, upstream, downstream, more, chat <question>, highlight, help, quit';

async function runCommands(browser: GraphBrowser): Promise<void> {
  stdout.write(`DevAtlas · ${browser.graph.nodes.length} nodes · ${browser.graph.edges.length} edges\n${commandHelp}\n`);
  const lines = createInterface({ input: stdin, crlfDelay: Infinity });
  const pageSize = 20;
  let offset = 0;
  try {
    for await (const line of lines) {
      const [command, ...words] = line.trim().split(/\s+/u);
      const argument = words.join(' ');
      if (command === 'quit' || command === 'q') return;
      if (!command) continue;
      offset = command === 'more' ? offset + pageSize : 0;
      switch (command) {
        case 'browse': browser.go('browse'); break;
        case 'back': browser.back(); break;
        case 'clear': browser.clearFilters(); break;
        case 'search': browser.filterBy('search', argument); break;
        case 'filter': browser.filterBy('filter', argument); break;
        case 'open': browser.openEntry(argument); break;
        case 'upstream': browser.neighborhood('upstream'); break;
        case 'downstream': browser.neighborhood('downstream'); break;
        case 'highlight': browser.openHighlight(); break;
        case 'chat':
          if (argument) await browser.ask(argument);
          else browser.message = 'Enter a question after chat.';
          break;
        case 'more': break;
        case 'help':
          stdout.write(`${commandHelp}\n`);
          continue;
        default:
          stdout.write(`Unknown command. ${commandHelp}\n`);
          continue;
      }
      let output: string[];
      if (browser.message) {
        output = [browser.message];
        browser.message = '';
      } else if (browser.view === 'node') {
        output = browser.details();
      } else if (browser.view === 'chat') {
        output = (browser.history.at(-1)?.text ?? '').split(/\r?\n/u);
        if (browser.highlightedNodeId) output.push('Use highlight to open the referenced node.');
      } else {
        const entries = browser.entries();
        offset = Math.min(offset, Math.max(0, Math.floor((entries.length - 1) / pageSize) * pageSize));
        output = entries.slice(offset, offset + pageSize).map((entry, index) =>
          `${offset + index + 1}. ${entryLabel(entry)}`);
        output.unshift(viewTitle(browser));
        if (!entries.length) output.push('No nodes found.');
        if (offset + pageSize < entries.length) output.push('Use more to see the next page.');
      }
      stdout.write(`${output.map(clean).join('\n')}\n`);
    }
  } finally {
    lines.close();
  }
}

export async function runTui(graph: GraphData, workspaceName?: string): Promise<void> {
  const browser = new GraphBrowser(graph, workspaceName);
  if (stdin.isTTY && stdout.isTTY) await runKeyboard(browser);
  else await runCommands(browser);
}
