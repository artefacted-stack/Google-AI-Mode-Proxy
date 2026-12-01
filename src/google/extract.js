import { constants } from '../constants.js';

export const extract = (pageText, query) => {
  const marker = pageText.lastIndexOf(constants.answerMark);
  if (marker === -1) return '';

  const afterMarker = marker + constants.answerMark.length;
  const anchor = query
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .pop();

  const anchorAt = anchor === undefined ? -1 : pageText.indexOf(anchor, afterMarker);
  const start = anchorAt === -1 ? afterMarker : anchorAt + anchor.length;
  const lineEnd = pageText.indexOf('\n', start);
  const rest = pageText.slice(lineEnd === -1 ? start : lineEnd + 1);

  const body = constants.cutMarks.reduce((acc, mark) => {
    const at = acc.indexOf(mark);
    return at === -1 ? acc : acc.slice(0, at);
  }, rest);

  return body.trim();
};
