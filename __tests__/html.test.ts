import {
  htmlHasBrParagraphBreaks,
  safelyParseFormattedHtml,
} from '@/utility/html';

describe('HTML', () => {
  it('safely parses', () => {
    expect(safelyParseFormattedHtml('<p>TEXT</p>')).toBe('TEXT');
    expect(safelyParseFormattedHtml('<b>TEXT</b>')).toBe('<b>TEXT</b>');
  });
  it('detects br-style paragraph breaks', () => {
    expect(htmlHasBrParagraphBreaks('TEXT<br><br>')).toBeTruthy();
    expect(htmlHasBrParagraphBreaks('TEXT<br /><br />')).toBeTruthy();
    expect(htmlHasBrParagraphBreaks('TEXT<br><br />')).toBeTruthy();
    expect(htmlHasBrParagraphBreaks('TEXT')).toBeFalsy();
    expect(htmlHasBrParagraphBreaks('TEXT<br/>')).toBeFalsy();
    expect(htmlHasBrParagraphBreaks('TEXT<br />')).toBeFalsy();
  });
  it('removes executable scripts and handler attributes from formatted content', () => {
    const result = safelyParseFormattedHtml('<script>alert(1)</script><b onclick="alert(2)">Safe text</b><a href="javascript:alert(3)">Link</a>');
    expect(result).toContain('<b>Safe text</b>');
    expect(result).not.toMatch(/<script|onclick|javascript:|alert\(/i);
  });
});
