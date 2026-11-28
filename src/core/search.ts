import type { Graph } from './graph';
import { type ElementType, elementKey } from './types';

/**
 * A small JOSM-inspired query language:
 *   highway=residential        tag equality
 *   name:cafe                  tag value contains
 *   type:way                   element type
 *   id:123                     element id
 *   "phrase"                   free text in tags
 *   a & b, a | b, !a           boolean operators
 */
export interface SearchResult {
  keys: Set<string>;
  error?: string;
}

type Token = { kind: 'word' | 'and' | 'or' | 'not' | 'lparen' | 'rparen'; value: string };

function tokenize(query: string): Token[] {
  const tokens: Token[] = [];
  const re = /\s*("(?:[^"\\]|\\.)*"|\(|\)|&&|&|\|\||\||!|=:|=|:|\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(query))) {
    const raw = match[1];
    if (raw === '(') tokens.push({ kind: 'lparen', value: raw });
    else if (raw === ')') tokens.push({ kind: 'rparen', value: raw });
    else if (raw === '&&' || raw === '&') tokens.push({ kind: 'and', value: raw });
    else if (raw === '||' || raw === '|') tokens.push({ kind: 'or', value: raw });
    else if (raw === '!' || raw.startsWith('!')) tokens.push({ kind: 'not', value: raw.slice(1) });
    else tokens.push({ kind: 'word', value: raw.replace(/^"|"$/g, '').replace(/\\"/g, '"') });
  }
  return tokens;
}

function matchesWord(
  graph: Graph,
  key: string,
  word: string,
): boolean {
  const [type, id] = key.split('/');
  const element = graph.get(type as ElementType, Number(id));
  if (!element) return false;
  const parts = word.split(/(=:|=|:)/);
  const value = parts.at(-1)?.toLowerCase() ?? '';
  const operator = parts.length > 1 ? parts.at(-2) : undefined;
  if (operator === '=' && parts.length >= 3) {
    const tagKey = parts.slice(0, -2).join('').toLowerCase();
    return element.tags[tagKey]?.toLowerCase() === value;
  }
  if (operator === ':' && parts.length >= 3) {
    const qualifier = parts.slice(0, -2).join('').toLowerCase();
    if (qualifier === 'type') return element.type === value;
    if (qualifier === 'id') return String(Math.abs(element.id)) === value.replace(/^[-nwr]/, '');
    return Object.entries(element.tags).some(
      ([k, v]) => k.toLowerCase() === qualifier && v.toLowerCase().includes(value),
    );
  }
  const haystack = `${elementKey(element.type, element.id)} ${Object.entries(element.tags).flat().join(' ')}`.toLowerCase();
  return haystack.includes(word.toLowerCase());
}

/** Evaluate the query against a graph. Returns matching element keys. */
export function searchGraph(graph: Graph, query: string): SearchResult {
  const tokens = tokenize(query.trim());
  if (tokens.length === 0) return { keys: new Set() };
  const allKeys = new Set([...graph.all()].map((element) => elementKey(element.type, element.id)));

  let position = 0;
  const parseOr = (): Set<string> => {
    let left = parseAnd();
    while (tokens[position]?.kind === 'or') {
      position++;
      const right = parseAnd();
      left = new Set([...left, ...right]);
    }
    return left;
  };
  const parseAnd = (): Set<string> => {
    let left = parseUnary();
    while (tokens[position]?.kind === 'and' || (tokens[position]?.kind === 'word' && position < tokens.length)) {
      if (tokens[position]?.kind === 'and') position++;
      const right = parseUnary();
      left = new Set([...left].filter((key) => right.has(key)));
    }
    return left;
  };
  const parseUnary = (): Set<string> => {
    const token = tokens[position];
    if (!token) return new Set();
    if (token.kind === 'not') {
      position++;
      const inner = parseUnary();
      return new Set([...allKeys].filter((key) => !inner.has(key)));
    }
    if (token.kind === 'lparen') {
      position++;
      const inner = parseOr();
      if (tokens[position]?.kind === 'rparen') position++;
      return inner;
    }
    if (token.kind === 'word') {
      position++;
      return new Set([...allKeys].filter((key) => matchesWord(graph, key, token.value)));
    }
    position++;
    return new Set();
  };

  try {
    const keys = parseOr();
    if (position !== tokens.length) return { keys, error: 'Could not parse the whole query.' };
    return { keys };
  } catch (error) {
    return { keys: new Set(), error: (error as Error).message };
  }
}
