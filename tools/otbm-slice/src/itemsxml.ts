/** Minimal items.xml reader: names, type, floorchange, container size. No dependencies. */

export interface XmlItem {
  id: number;
  name: string;
  article?: string;
  plural?: string;
  type?: string;
  floorchange?: string;
  containerSize?: number;
  attributes: Record<string, string>;
}

function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) out[m[1]!] = m[2]!;
  return out;
}

export function parseItemsXml(xml: string): Map<number, XmlItem> {
  const src = xml.replace(/<!--[\s\S]*?-->/g, "");
  const out = new Map<number, XmlItem>();
  const re = /<item\b([^>]*?)(\/>|>([\s\S]*?)<\/item>)/g;
  for (const m of src.matchAll(re)) {
    const a = attrsOf(m[1]!);
    const body = m[3] ?? "";
    const attributes: Record<string, string> = {};
    for (const am of body.matchAll(/<attribute\b([^>]*?)\/?>/g)) {
      const aa = attrsOf(am[1]!);
      if (aa.key !== undefined && aa.value !== undefined) attributes[aa.key.toLowerCase()] = aa.value;
    }
    let ids: number[] = [];
    if (a.id !== undefined) ids = [Number(a.id)];
    else if (a.fromid !== undefined && a.toid !== undefined) {
      for (let i = Number(a.fromid); i <= Number(a.toid); i++) ids.push(i);
    }
    for (const id of ids) {
      const it: XmlItem = { id, name: a.name ?? "", attributes };
      if (a.plural) it.plural = a.plural;
      if (a.article) it.article = a.article;
      if (attributes.type) it.type = attributes.type.toLowerCase();
      if (attributes.floorchange) it.floorchange = attributes.floorchange.toLowerCase();
      if (attributes.containersize) it.containerSize = Number(attributes.containersize);
      out.set(id, it);
    }
  }
  return out;
}
