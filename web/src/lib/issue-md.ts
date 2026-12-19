/** 주간 이슈 원고(issues/*.md, DB 에는 weekly_issue.body)의 머리말과 본문을 읽는다. 마크다운 라이브러리를 들이지 않으려고
 *  쓰는 모양만 읽는다 — 제목(##·###), 문단, 목록(- · 1.), 인용(>), **굵게**, [링크](https://…).
 *  HTML 은 읽지 않고 글자로 둔다(React 가 그대로 이스케이프한다). 링크는 http(s) 만 링크가 된다.
 *  import 가 없어야 issue-md.check.mjs 가 node 로 바로 읽는다. */

export type Inline = { t: "text"; text: string } | { t: "b"; text: string } | { t: "a"; text: string; href: string };
export type Item = { text: Inline[]; children: Block[] };
export type Block =
  | { t: "h"; level: 2 | 3; text: Inline[] }
  | { t: "p"; text: Inline[] }
  | { t: "quote"; text: Inline[] }
  | { t: "list"; ordered: boolean; items: Item[] };

export type Meta = { title: string; date: string; period: string; summary: string; draft: boolean };

/** 파일 이름(확장자 뺀 것)이 곧 주소다. 이 모양이 아니면 목록에 올리지 않는다. */
export const isSlug = (s: string) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(s);

/** `---` 사이 머리말을 떼어 낸다. 값은 한 줄짜리 글자만. 날짜가 YYYY-MM-DD 가 아니면 null(그 파일은 빠진다). */
export function splitFront(src: string): { meta: Meta; body: string } | null {
  const m = src.replace(/^﻿/, "").replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  const kv: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) kv[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  if (!kv.title || !/^\d{4}-\d{2}-\d{2}$/.test(kv.date ?? "")) return null;
  return {
    meta: {
      title: kv.title, date: kv.date, period: kv.period ?? "", summary: kv.summary ?? "",
      draft: kv.draft === "true",
    },
    body: m[2],
  };
}

export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let last = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > last) out.push({ t: "text", text: s.slice(last, m.index) });
    out.push(m[1] !== undefined ? { t: "b", text: m[1] } : { t: "a", text: m[2], href: m[3] });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ t: "text", text: s.slice(last) });
  return out;
}

const LIST = /^( *)(-|\d+\.) +(.*)$/;

export function parseBody(body: string): Block[] {
  const blocks: Block[] = [];
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  let quote: string[] = [];
  // 목록: 들여쓰기 단계마다 지금 열린 목록. 공백 2칸이 한 단계.
  let stack: { depth: number; list: Extract<Block, { t: "list" }> }[] = [];
  const flush = () => {
    if (para.length) blocks.push({ t: "p", text: inline(para.join(" ")) });
    if (quote.length) blocks.push({ t: "quote", text: inline(quote.join(" ")) });
    para = [];
    quote = [];
    stack = [];
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const li = line.match(LIST);
    if (li) {
      if (para.length || quote.length) {
        const keep = stack;
        flush();
        stack = keep;
      }
      const depth = Math.floor(li[1].length / 2);
      const ordered = li[2] !== "-";
      while (stack.length && stack[stack.length - 1].depth > depth) stack.pop();
      const top = stack[stack.length - 1];
      const item: Item = { text: inline(li[3]), children: [] };
      if (top && top.depth === depth) {
        top.list.items.push(item);
      } else {
        const list: Extract<Block, { t: "list" }> = { t: "list", ordered, items: [item] };
        const parent = top?.list.items[top.list.items.length - 1];
        if (parent) parent.children.push(list);
        else blocks.push(list);
        stack.push({ depth, list });
      }
      continue;
    }
    if (line === "") {
      flush();
      continue;
    }
    const h = line.match(/^(#{2,3}) +(.*)$/);
    if (h) {
      flush();
      blocks.push({ t: "h", level: h[1].length as 2 | 3, text: inline(h[2]) });
      continue;
    }
    if (line.startsWith(">")) {
      if (para.length || stack.length) flush();
      quote.push(line.replace(/^> ?/, ""));
      continue;
    }
    if (quote.length || stack.length) flush();
    para.push(line.trim());
  }
  flush();
  return blocks;
}
