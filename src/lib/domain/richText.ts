/**
 * Textarea-kind fields (see FieldConfig.kind in itemTypes.ts) store rich HTML
 * now, not plain text — produced by components/rich-text-editor.tsx, which
 * constrains output to a fixed schema (paragraphs, bold/italic, lists,
 * tables — no script/style/event-handler content is reachable through its
 * toolbar or its paste handling, which is schema-constrained by ProseMirror).
 *
 * Every record created before this feature stored plain text in these same
 * columns, so both representations have to coexist without a migration:
 * these helpers are the single place that decides which is which and
 * converts between them, used identically by the editor (to load existing
 * content) and the detail page (to display it).
 */

const HTML_START_PATTERN = /^\s*<(p|table|ul|ol|h[1-6]|blockquote|pre|hr|div)[\s/>]/i;

/** Heuristic: does this look like HTML our own editor produced, as opposed
 * to a plain-text value saved before this feature existed? Legitimate plain
 * text essentially never starts with one of these exact tag openings. */
export function looksLikeHtml(value: string): boolean {
  return HTML_START_PATTERN.test(value);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const ALLOWED_TAGS = new Set(
  "p br strong em s u code pre blockquote ul ol li h1 h2 h3 h4 h5 h6 hr table thead tbody tr th td a colgroup col".split(" ")
);
const TAG = /(<\/?[a-zA-Z][a-zA-Z0-9]*(?:[\s/]+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`]+))?)*[\s/]*>)/;

function rebuildTag(tag: string): string {
  const [, slash, name] = tag.match(/^<(\/?)([a-zA-Z0-9]+)/)!;
  const lower = name!.toLowerCase();
  if (!ALLOWED_TAGS.has(lower)) return "";
  if (slash) return `</${lower}>`;
  const kept: string[] = [];
  for (const [, key, double, single, bare] of tag
    .slice(name!.length + 1)
    .matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/g)) {
    const attr = key!.toLowerCase();
    const value = double ?? single ?? bare ?? "";
    if (["colspan", "rowspan", "start"].includes(attr) && /^\d{1,3}$/.test(value)) kept.push(`${attr}="${value}"`);
    if (attr === "href" && lower === "a" && /^(https?:|mailto:)/i.test(value)) {
      kept.push(`href="${value.replace(/"/g, "&quot;")}" target="_blank" rel="noopener noreferrer"`);
    }
  }
  return `<${[lower, ...kept].join(" ")}>`;
}

/**
 * Field values arrive from the browser, so they are never trusted as markup:
 * the output is rebuilt from known tags and attributes, and everything else
 * is dropped or escaped.
 */
export function sanitizeHtml(html: string): string {
  return html
    .split(TAG)
    .map((part, i) => (i % 2 ? rebuildTag(part) : part.replace(/</g, "&lt;").replace(/>/g, "&gt;")))
    .join("");
}

/** Plain-text legacy value -> safe HTML paragraphs (one per blank-line-
 * separated block, preserving single line breaks within a block). */
function plainTextToHtml(text: string): string {
  const blocks = text.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  if (blocks.length === 0) return "";
  return blocks
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** Normalizes a stored field value into HTML safe to feed into the editor's
 * `content` prop or to render via dangerouslySetInnerHTML. Already-HTML
 * values are sanitized; legacy plain text gets escaped and wrapped. */
export function toEditableHtml(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const text = typeof raw === "string" ? raw : String(raw);
  if (!text.trim()) return "";
  return looksLikeHtml(text) ? sanitizeHtml(text) : plainTextToHtml(text);
}

/** Strips tags down to plain text — for contexts that were built for plain
 * strings and shouldn't suddenly show raw markup: list/link-picker previews,
 * history, exports, and deriving a TraceItem's title from a textarea field. */
export function stripHtmlToText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const text = typeof raw === "string" ? raw : String(raw);
  if (!text.trim() || !looksLikeHtml(text)) return text;

  return text
    .replace(/<(p|div|h[1-6]|tr|li)[^>]*>/gi, "")
    .replace(/<\/(p|div|h[1-6]|tr)>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<(td|th)[^>]*>/gi, "")
    .replace(/<\/(td|th)>/gi, "\t")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
