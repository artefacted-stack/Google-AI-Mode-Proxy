import { constants } from '../constants.js';

export const extract = (pageText, query) => {
  const marker = pageText.lastIndexOf(constants.answerMark);
  if (marker === -1) return '';

  const afterMarker = marker + constants.answerMark.length;
  const echo = query.trim();
  const tail = pageText.slice(afterMarker);
  const trimmed = tail.replace(/^\s+/, '');

  let start;
  if (echo !== '' && trimmed.startsWith(echo)) {
    start = afterMarker + (tail.length - trimmed.length) + echo.length;
  } else {
    const anchor = echo
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length >= constants.echoAnchorMinChars)
      .pop();
    const found = anchor === undefined ? -1 : pageText.indexOf(anchor, afterMarker);
    start = found === -1 ? afterMarker : found + anchor.length;
  }

  const lineEnd = pageText.indexOf('\n', start);
  const rest = pageText.slice(lineEnd === -1 ? start : lineEnd + 1);

  const body = constants.cutMarks.reduce((acc, mark) => {
    const at = acc.indexOf(mark);
    return at === -1 ? acc : acc.slice(0, at);
  }, rest);

  return body.trim();
};
