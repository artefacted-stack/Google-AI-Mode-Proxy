import { constants } from '../constants.js';

export const extract = (pageText) => {
  const start = pageText.lastIndexOf(constants.answerMark);
  if (start === -1) return '';
  const rest = pageText.slice(start + constants.answerMark.length);
  const lineEnd = rest.indexOf('\n');
  if (lineEnd === -1) return '';
  const body = constants.cutMarks.reduce((acc, mark) => {
    const at = acc.indexOf(mark);
    return at === -1 ? acc : acc.slice(0, at);
  }, rest.slice(lineEnd + 1));
  return body.trim();
};
