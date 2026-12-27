import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({
  breaks: true,
  gfm: true,
});

export function renderSafeMarkdown(text = '') {
  const rawHtml = marked.parse(String(text || ''));
  return DOMPurify.sanitize(rawHtml);
}
