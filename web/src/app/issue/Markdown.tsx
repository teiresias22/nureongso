import type { Block, Inline } from "@/lib/issue-md";

/** issue-md 가 읽은 본문을 그린다. 글자는 전부 React 가 이스케이프한다(HTML 을 넣지 않는다). */
export function Markdown({ blocks }: { blocks: Block[] }) {
  return <div className="space-y-4 leading-7">{blocks.map((b, i) => <BlockView key={i} b={b} />)}</div>;
}

function BlockView({ b }: { b: Block }) {
  switch (b.t) {
    case "h":
      return b.level === 2 ? (
        <h2 className="pt-4 text-lg font-bold"><Text parts={b.text} /></h2>
      ) : (
        <h3 className="pt-2 font-semibold"><Text parts={b.text} /></h3>
      );
    case "p":
      return <p><Text parts={b.text} /></p>;
    case "quote":
      return (
        <blockquote className="rounded-md border-l-4 border-line bg-card px-4 py-3 text-sm text-muted">
          <Text parts={b.text} />
        </blockquote>
      );
    case "list":
      return <List b={b} />;
  }
}

function List({ b }: { b: Extract<Block, { t: "list" }> }) {
  const Tag = b.ordered ? "ol" : "ul";
  return (
    <Tag className={`${b.ordered ? "list-decimal" : "list-disc"} space-y-1.5 pl-6`}>
      {b.items.map((it, i) => (
        <li key={i}>
          <Text parts={it.text} />
          {it.children.length > 0 && (
            <div className="mt-1.5">
              {it.children.map((c, j) => <BlockView key={j} b={c} />)}
            </div>
          )}
        </li>
      ))}
    </Tag>
  );
}

function Text({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.t === "b" ? (
          <b key={i}>{p.text}</b>
        ) : p.t === "a" ? (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            {p.text}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
