import { stdin, stdout } from 'node:process';
import { createInterface, emitKeypressEvents, type Key } from 'node:readline';
import type { GraphData, GraphEdge, GraphNode } from '../../../shared/graph-types';
import { answerGraphQuestion } from './chat';

type View = 'browse' | 'node' | 'upstream' | 'downstream' | 'chat';
type Prompt = 'search' | 'filter' | 'chat';
type NodeEntry = { node: GraphNode; relationship?: GraphEdge['label'] };
type History = Parameters<typeof answerGraphQuestion>[1];

const controls = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu;

function clean(value: string): string {
  return value.replace(controls, ' ');
}

function location(node: GraphNode): string {
  return node.file_path ? `${node.file_path}${node.line_range ? `:${node.line_range.start}` : ''}` : '';
}

function describe(node: GraphNode): string {
  return [`[${node.type}] ${node.name}`, location(node)].filter(Boolean).join('  ');
}

class GraphBrowser {
  view: View = 'browse';
  selection = 0;
  scroll = 0;
  node?: GraphNode;
  search = '';
  filter = '';
  message = '';
  history: History = [];
  highlightedNodeId: string | null = null;
  chatPending = false;
  readonly kinds: string[];

  private readonly byId: Map<string, GraphNode>;
  private readonly browseEntries: NodeEntry[];
  private readonly incoming = new Map<string, NodeEntry[]>();
  private readonly outgoing = new Map<string, NodeEntry[]>();
  private matches: NodeEntry[];
  private browseSelection = 0;

  constructor(readonly graph: GraphData) {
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
  }

  private addRelationship(
    index: Map<string, NodeEntry[]>, id: string, node: GraphNode, relationship: GraphEdge['label'],
  ): void {
    const entries = index.get(id) ?? [];
    entries.push({ node, relationship });
    index.set(id, entries);
  }

  go(view: View): void {
    if (this.view === 'browse') this.browseSelection = this.selection;
    this.view = view;
    this.selection = view === 'browse' ? this.browseSelection : 0;
    this.scroll = 0;
    this.message = '';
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
    this.go('browse');
    this.selection = 0;
  }

  entries(): NodeEntry[] {
    if (this.view === 'browse') return this.matches;
    if (this.view === 'upstream') return this.incoming.get(this.node?.id ?? '') ?? [];
    if (this.view === 'downstream') return this.outgoing.get(this.node?.id ?? '') ?? [];
    return [];
  }

  open(node: GraphNode | undefined): void {
    if (!node) return;
    this.node = node;
    this.go('node');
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
    const node = this.view === 'browse' ? this.entries()[this.selection]?.node : this.node;
    if (!node) return;
    this.node = node;
    this.go(view);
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
      ...(ai_analysis ? ['', ...ai_analysis.split(/\r?\n/u)] : []),
    ];
  }

  openHighlight(): void {
    const node = this.byId.get(this.highlightedNodeId ?? '');
    if (node) this.open(node);
    else this.message = 'The latest answer has no referenced node.';
  }

  async ask(question: string, signal?: AbortSignal): Promise<void> {
    if (!question.trim() || this.chatPending) return;
    this.go('chat');
    this.chatPending = true;
    this.highlightedNodeId = null;
    try {
      const result = await answerGraphQuestion(question.trim(), this.history, this.graph, signal);
      this.history.push(
        { role: 'user', text: question.trim() },
        { role: 'bot', text: result.answer },
      );
      this.history = this.history.slice(-12);
      this.highlightedNodeId = result.highlightedNodeId;
    } catch (error) {
      this.message = error instanceof Error ? error.message : 'Could not answer the question.';
    } finally {
      this.chatPending = false;
      this.scroll = 0;
    }
  }

  chatLines(): string[] {
    return [
      ...this.history.flatMap(({ role, text }) => [
        role === 'user' ? 'You' : 'DevAtlas',
        ...text.split(/\r?\n/u),
        '',
      ]),
      ...(this.chatPending ? ['Looking through the graph…'] : []),
    ];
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

async function runKeyboard(browser: GraphBrowser): Promise<void> {
  const escape = '\u001b[';
  const controlsHint = '↑↓ Move · Enter Open · / Search · f Filter · u Upstream · d Downstream · c Chat · Esc Back · q Quit';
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
    const header = [
      `DevAtlas · ${browser.graph.nodes.length} nodes · ${browser.graph.edges.length} edges`,
      viewTitle(browser),
      '',
    ];
    const promptLabel = prompt ? `${prompt} ${prompt === 'chat' ? '' : '(blank clears) '}> ` : '';
    const visibleInput = [...input].slice(-Math.max(1, width - promptLabel.length)).join('');
    const footer = [
      '',
      browser.message || (prompt === 'filter' ? `Types: ${browser.kinds.join(', ')}` : ''),
      prompt
        ? `${promptLabel}${visibleInput}`
        : browser.view === 'chat'
          ? 'c Ask · ↑↓ Scroll · Enter Open referenced node · Esc Back · q Quit'
          : controlsHint,
    ];
    pageSize = Math.max(1, height - header.length - footer.length);
    const entries = browser.entries();
    let body: string[];
    if (browser.view === 'node' || browser.view === 'chat') {
      const lines = wrap(browser.view === 'node' ? browser.details() : browser.chatLines(), width);
      maxScroll = Math.max(0, lines.length - pageSize);
      browser.scroll = Math.min(maxScroll, browser.scroll);
      const offset = browser.view === 'chat'
        ? maxScroll - browser.scroll
        : browser.scroll;
      body = lines.slice(offset, offset + pageSize);
    } else {
      const start = Math.max(0, browser.selection - pageSize + 1);
      body = entries.slice(start, start + pageSize).map((entry, index) =>
        `${start + index === browser.selection ? '›' : ' '} ${entryLabel(entry)}`);
      if (!body.length) body = ['No nodes found.'];
      if (entries.length) footer[0] = `${browser.selection + 1} of ${entries.length}`;
    }
    while (body.length < pageSize) body.push('');
    stdout.write(`${escape}H${escape}2J${[...header, ...body, ...footer].slice(0, height).map(clip).join('\r\n')}`);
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

      const delta = { up: -1, down: 1, pageup: -pageSize, pagedown: pageSize }[key.name ?? ''];
      if (delta !== undefined) {
        if (browser.view === 'node') browser.scroll = Math.max(0, browser.scroll + delta);
        else if (browser.view === 'chat') browser.scroll = Math.max(0, browser.scroll - delta);
        else browser.selection = Math.max(0, Math.min(browser.entries().length - 1, browser.selection + delta));
      } else if (key.name === 'home' || key.name === 'end') {
        const end = key.name === 'end';
        if (browser.view === 'node') browser.scroll = end ? maxScroll : 0;
        else if (browser.view === 'chat') browser.scroll = end ? 0 : maxScroll;
        else browser.selection = end ? Math.max(0, browser.entries().length - 1) : 0;
      } else if (key.name === 'return') {
        if (browser.view === 'chat') browser.openHighlight();
        else browser.open(browser.entries()[browser.selection]?.node);
      } else if (key.name === 'escape' || key.name === 'backspace') {
        browser.go(browser.view === 'upstream' || browser.view === 'downstream' ? 'node' : 'browse');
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

const commandHelp = 'Commands: browse, search <text>, filter <type>, open <number|id>, upstream, downstream, more, chat <question>, highlight, help, quit';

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

export async function runTui(graph: GraphData): Promise<void> {
  const browser = new GraphBrowser(graph);
  if (stdin.isTTY && stdout.isTTY) await runKeyboard(browser);
  else await runCommands(browser);
}
