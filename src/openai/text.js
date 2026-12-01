export const text = {
  flatten: (content) => {
    if (content === null || content === undefined) return '';
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map((part) => part?.text ?? part ?? '').join('\n');
    return JSON.stringify(content);
  }
};
