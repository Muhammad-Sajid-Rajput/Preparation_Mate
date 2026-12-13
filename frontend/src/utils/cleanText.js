// Older quizzes were titled with an em dash; show a colon instead.
export const cleanTitle = (title) => (title || '').replace(/\s*\u2014\s*/g, ': ');
