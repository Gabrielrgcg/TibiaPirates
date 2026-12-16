/**
 * Generic OTB node-tree codec (the container format shared by .otbm maps and items.otb).
 *
 * Layout: 4-byte identifier, then one root node. A node is
 *   0xFE <type:u8> <props...> <child nodes...> 0xFF
 * Inside props, the bytes 0xFD/0xFE/0xFF are prefixed with the escape byte 0xFD.
 * The node *type* byte follows 0xFE directly and is never escaped (TFS fileloader.cpp reads it raw).
 * `props` on an OtbNode are always stored UNESCAPED.
 */

export const NODE_ESC = 0xfd;
export const NODE_START = 0xfe;
export const NODE_END = 0xff;

export interface OtbNode {
  type: number;
  props: Uint8Array;
  children: OtbNode[];
}

export interface OtbFile {
  identifier: Uint8Array;
  root: OtbNode;
}

/** A node located in a buffer but not decoded. `start` points at 0xFE, `end` is one past 0xFF. */
export interface LazyNode {
  type: number;
  start: number;
  propsStart: number;
  /** Offset of the first unescaped 0xFE/0xFF after the props. */
  propsEnd: number;
  end: number;
}

export class OtbFormatError extends Error {}

function isMarker(b: number): boolean {
  return b === NODE_ESC || b === NODE_START || b === NODE_END;
}

export function escapeProps(props: Uint8Array): Uint8Array {
  let extra = 0;
  for (const b of props) if (isMarker(b)) extra++;
  if (extra === 0) return props;
  const out = new Uint8Array(props.length + extra);
  let j = 0;
  for (const b of props) {
    if (isMarker(b)) out[j++] = NODE_ESC;
    out[j++] = b;
  }
  return out;
}

export function unescape(buf: Uint8Array, start: number, end: number): Uint8Array {
  let hasEsc = false;
  for (let i = start; i < end; i++) {
    if (buf[i] === NODE_ESC) {
      hasEsc = true;
      break;
    }
  }
  if (!hasEsc) return buf.slice(start, end);
  const out = new Uint8Array(end - start);
  let j = 0;
  for (let i = start; i < end; i++) {
    let b = buf[i]!;
    if (b === NODE_ESC) {
      i++;
      if (i >= end) throw new OtbFormatError(`dangling escape at ${i - 1}`);
      b = buf[i]!;
    }
    out[j++] = b;
  }
  return out.slice(0, j);
}

/** Scan the props of the node starting at `start` (the 0xFE). Returns the offset where they end. */
function scanPropsEnd(buf: Uint8Array, propsStart: number): number {
  let i = propsStart;
  const n = buf.length;
  while (i < n) {
    const b = buf[i]!;
    if (b === NODE_ESC) {
      i += 2;
      continue;
    }
    if (b === NODE_START || b === NODE_END) return i;
    i++;
  }
  throw new OtbFormatError("unterminated node (props run to end of file)");
}

/** Locate the node at `start` and find its end by scanning the whole subtree. */
export function locateNode(buf: Uint8Array, start: number): LazyNode {
  if (buf[start] !== NODE_START) throw new OtbFormatError(`expected node start at ${start}`);
  if (start + 1 >= buf.length) throw new OtbFormatError("unterminated node (no type byte)");
  const type = buf[start + 1]!;
  const propsStart = start + 2;
  const propsEnd = scanPropsEnd(buf, propsStart);
  let depth = 1;
  let i = propsEnd;
  const n = buf.length;
  while (i < n) {
    const b = buf[i]!;
    if (b === NODE_START) {
      if (i + 1 >= n) throw new OtbFormatError("unterminated node (no type byte)");
      depth++;
      i += 2; // skip the raw type byte
      continue;
    }
    if (b === NODE_END) {
      depth--;
      i++;
      if (depth === 0) return { type, start, propsStart, propsEnd, end: i };
      continue;
    }
    if (b === NODE_ESC) {
      if (i + 1 >= n) throw new OtbFormatError(`dangling escape at ${i}`);
      i += 2;
      continue;
    }
    i++;
  }
  throw new OtbFormatError("unterminated / unbalanced node tree");
}

export function lazyProps(buf: Uint8Array, node: LazyNode): Uint8Array {
  return unescape(buf, node.propsStart, node.propsEnd);
}

export function* lazyChildren(buf: Uint8Array, node: LazyNode): Generator<LazyNode> {
  let i = node.propsEnd;
  while (i < node.end - 1) {
    if (buf[i] !== NODE_START) throw new OtbFormatError(`expected child node at ${i}`);
    const child = locateNode(buf, i);
    yield child;
    i = child.end;
  }
  if (buf[node.end - 1] !== NODE_END) throw new OtbFormatError(`expected node end at ${node.end - 1}`);
}

export function materialize(buf: Uint8Array, node: LazyNode): OtbNode {
  const children: OtbNode[] = [];
  for (const c of lazyChildren(buf, node)) children.push(materialize(buf, c));
  return { type: node.type, props: lazyProps(buf, node), children };
}

export function openOtb(buf: Uint8Array): { identifier: Uint8Array; root: LazyNode } {
  if (buf.length < 4 + 3) throw new OtbFormatError("file too small for an OTB tree");
  if (buf[4] !== NODE_START) throw new OtbFormatError("expected root node start after identifier");
  const root = locateNode(buf, 4);
  if (root.end !== buf.length) throw new OtbFormatError(`trailing bytes after root node (${buf.length - root.end})`);
  return { identifier: buf.slice(0, 4), root };
}

export function parseOtb(buf: Uint8Array): OtbFile {
  const { identifier, root } = openOtb(buf);
  return { identifier, root: materialize(buf, root) };
}

/** Growable byte sink used by every writer. */
export class ByteSink {
  private chunks: Uint8Array[] = [];
  private cur = new Uint8Array(1 << 16);
  private pos = 0;
  private flushed = 0;

  get length(): number {
    return this.flushed + this.pos;
  }

  byte(b: number): void {
    if (this.pos === this.cur.length) this.flush();
    this.cur[this.pos++] = b;
  }

  bytes(bs: Uint8Array): void {
    if (bs.length > this.cur.length - this.pos) {
      this.flush();
      if (bs.length > this.cur.length) {
        this.chunks.push(bs.slice());
        this.flushed += bs.length;
        return;
      }
    }
    this.cur.set(bs, this.pos);
    this.pos += bs.length;
  }

  private flush(): void {
    if (this.pos > 0) {
      this.chunks.push(this.cur.slice(0, this.pos));
      this.flushed += this.pos;
    }
    this.cur = new Uint8Array(1 << 16);
    this.pos = 0;
  }

  toBytes(): Uint8Array {
    this.flush();
    const out = new Uint8Array(this.flushed);
    let o = 0;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    this.chunks = [out];
    return out;
  }
}

export function writeNode(sink: ByteSink, node: OtbNode): void {
  sink.byte(NODE_START);
  sink.byte(node.type);
  sink.bytes(escapeProps(node.props));
  for (const c of node.children) writeNode(sink, c);
  sink.byte(NODE_END);
}

export function serializeOtb(file: OtbFile): Uint8Array {
  if (file.identifier.length !== 4) throw new OtbFormatError("identifier must be 4 bytes");
  const sink = new ByteSink();
  sink.bytes(file.identifier);
  writeNode(sink, file.root);
  return sink.toBytes();
}
