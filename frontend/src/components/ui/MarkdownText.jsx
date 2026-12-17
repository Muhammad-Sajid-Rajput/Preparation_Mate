import React from 'react';

// Safe markdown renderer for AI-generated text. Builds React elements
// only, never injects raw HTML, so model output cannot smuggle markup.
// Handles headings, bold, italic, inline code, links, bullet and
// numbered lists, tables, blockquotes, and fenced code blocks. It also
// repairs common model habits: a heading and its first list item on
// one line, numbered items run together in one paragraph, and an
// inline "* " bullet after a colon.

const INLINE_PATTERN = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;

const parseInline = (text) =>
  String(text)
    .split(INLINE_PATTERN)
    .map((part, index) => {
      if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
        return (
          <strong key={index} className="font-bold text-on-surface">
            {parseInline(part.slice(2, -2))}
          </strong>
        );
      }
      if ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) {
        if (part.length > 2) return <em key={index}>{part.slice(1, -1)}</em>;
      }
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        return (
          <code key={index} className="px-1 py-0.5 rounded bg-surface-container font-mono text-[12px]">
            {part.slice(1, -1)}
          </code>
        );
      }
      const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (link) {
        return (
          <a key={index} href={link[2]} target="_blank" rel="noopener noreferrer" className="text-primary font-bold underline">
            {link[1]}
          </a>
        );
      }
      return part;
    });

const normalize = (text) =>
  String(text || '')
    .replace(/\r\n?/g, '\n')
    // Heading marker stranded mid-line starts its own line.
    .replace(/([^\n#])\s+(#{1,6}\s)/g, '$1\n$2')
    // "### Key Topics 1. First item" on one line: split before item 1.
    .replace(/^(#{1,6}\s+.*?)\s+(?=\d+[.)]\s)/gm, '$1\n')
    // Numbered items run together: "... done. 2. **Next:** ..." splits.
    .replace(/([.:])\s+(?=\d+[.)]\s+\*\*)/g, '$1\n')
    // Inline bullet after a colon: "**Topic:** * detail" becomes a list.
    .replace(/:\s+\*\s+/g, ':\n- ');

const HEADING_CLASSES = {
  1: 'text-base font-bold text-on-surface mt-4 mb-2 first:mt-0',
  2: 'text-sm font-bold text-on-surface mt-4 mb-2 first:mt-0',
  3: 'text-[13px] font-bold text-on-surface mt-3.5 mb-1.5 first:mt-0',
  4: 'text-[13px] font-bold text-on-surface mt-3 mb-1.5 first:mt-0',
  5: 'text-[13px] font-bold text-on-surface mt-3 mb-1.5 first:mt-0',
  6: 'text-[13px] font-bold text-on-surface mt-3 mb-1.5 first:mt-0',
};

const renderLines = (text, keyPrefix) => {
  const lines = normalize(text).split('\n');
  const blocks = [];
  let paragraph = [];
  let list = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(
        <p key={`${keyPrefix}-p${blocks.length}`} className="mb-2 last:mb-0 leading-relaxed">
          {parseInline(paragraph.join(' '))}
        </p>
      );
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      const Tag = list.type === 'ol' ? 'ol' : 'ul';
      blocks.push(
        <Tag
          key={`${keyPrefix}-l${blocks.length}`}
          start={list.type === 'ol' && list.start > 1 ? list.start : undefined}
          className={`${list.type === 'ol' ? 'list-decimal' : 'list-disc'} pl-5 space-y-1.5 my-2.5`}
        >
          {list.items.map((item, i) => (
            <li key={i} className="leading-relaxed">{parseInline(item)}</li>
          ))}
        </Tag>
      );
      list = null;
    }
  };
  const flushAll = () => { flushParagraph(); flushList(); };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();

    if (!line) {
      flushParagraph();
      // Keep a list open across blank lines when the next content line
      // continues it, otherwise each numbered item restarts at 1.
      if (list) {
        const next = lines.slice(i + 1).find((l) => l.trim());
        const continues = next && (list.type === 'ol'
          ? /^\d+[.)]\s+/.test(next.trim())
          : /^[-*+]\s+/.test(next.trim()));
        if (!continues) flushList();
      }
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushAll();
      const level = heading[1].length;
      const Tag = `h${Math.min(level + 1, 6)}`;
      blocks.push(
        <Tag key={`${keyPrefix}-h${blocks.length}`} className={HEADING_CLASSES[level]}>
          {parseInline(heading[2].replace(/\s+#+\s*$/, ''))}
        </Tag>
      );
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flushAll();
      blocks.push(<hr key={`${keyPrefix}-hr${blocks.length}`} className="my-3 border-outline-variant" />);
      continue;
    }

    // Table: header row, separator row, body rows.
    if (line.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
      flushAll();
      const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(cells(lines[i]));
        i += 1;
      }
      i -= 1;
      blocks.push(
        <div key={`${keyPrefix}-t${blocks.length}`} className="overflow-x-auto my-2.5">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr>{head.map((h, j) => <th key={j} className="border border-outline px-2 py-1 bg-surface-container font-bold">{parseInline(h)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>{row.map((c, j) => <td key={j} className="border border-outline px-2 py-1">{parseInline(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const bullet = line.match(/^[-*+]\s+(.*)$/);
    const numbered = line.match(/^(\d+)[.)]\s+(.*)$/);
    if (bullet || numbered) {
      flushParagraph();
      const type = numbered ? 'ol' : 'ul';
      if (!list || list.type !== type) {
        flushList();
        // Preserve the source numbering when a list was split by blank
        // lines or intervening text, so items never all render as 1.
        list = { type, items: [], start: numbered ? parseInt(numbered[1], 10) : 1 };
      }
      list.items.push(bullet ? bullet[1] : numbered[2]);
      continue;
    }

    if (line.startsWith('> ')) {
      flushAll();
      blocks.push(
        <blockquote key={`${keyPrefix}-q${blocks.length}`} className="border-l-2 border-on-surface pl-3 my-2.5 italic">
          {parseInline(line.slice(2))}
        </blockquote>
      );
      continue;
    }

    // Plain line: continuation of the last list item when indented,
    // otherwise part of the current paragraph.
    if (list && /^\s{2,}/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line}`;
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushAll();
  return blocks;
};

const MarkdownText = ({ text, className = '' }) => {
  if (!text) return null;
  const parts = String(text).split(/(```[\s\S]*?```)/g);
  return (
    <div className={className}>
      {parts.map((part, index) => {
        if (part.startsWith('```') && part.endsWith('```') && part.length > 6) {
          const content = part.slice(3, -3);
          const match = content.match(/^([a-zA-Z0-9+#-]+)\n/);
          const language = match ? match[1] : '';
          const code = match ? content.slice(match[0].length) : content;
          return (
            <div key={index} className="my-3 rounded-lg overflow-hidden border border-outline bg-[#242321] shadow-inner font-mono text-[12px] text-[#f0eee8]">
              {language && (
                <div className="bg-[#2e2d2a] px-4 py-1.5 text-[12px] text-[#b8b5ac] font-sans border-b border-[#42403b] select-none">
                  {language}
                </div>
              )}
              <pre className="p-4 overflow-x-auto whitespace-pre leading-relaxed select-text">
                <code>{code}</code>
              </pre>
            </div>
          );
        }
        return <React.Fragment key={index}>{renderLines(part, `md${index}`)}</React.Fragment>;
      })}
    </div>
  );
};

export default MarkdownText;
