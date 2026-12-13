// Older quizzes were titled with an em dash; show a colon instead.
export const cleanTitle = (title) => (title || '').replace(/\s*\u2014\s*/g, ': ');

// Plain-text version of markdown for previews and snippets, where
// headings, bold markers, and list symbols would show as raw symbols.
export const stripMarkdown = (text) =>
  String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
