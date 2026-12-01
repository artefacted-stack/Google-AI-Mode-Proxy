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

  const stop = constants.cutMarks
    .map((mark) => rest.indexOf(mark))
    .filter((at) => at !== -1)
    .reduce((min, at) => (min === -1 || at < min ? at : min), -1);

  return (stop === -1 ? rest : rest.slice(0, stop)).trim();
};
