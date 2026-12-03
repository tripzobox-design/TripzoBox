import React from 'react';

export interface TextEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Wraps or unwraps the selected range with symmetric markdown markers (e.g. ** or *).
 */
export const applyInlineFormat = (
  text: string,
  start: number,
  end: number,
  marker: '**' | '*',
  placeholder: string
): TextEditResult => {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  const selected = text.slice(safeStart, safeEnd);
  const mLen = marker.length;

  // Toggle off if selection itself is wrapped by marker on outside
  if (
    safeStart >= mLen &&
    text.slice(safeStart - mLen, safeStart) === marker &&
    text.slice(safeEnd, safeEnd + mLen) === marker
  ) {
    const nextValue =
      text.slice(0, safeStart - mLen) + selected + text.slice(safeEnd + mLen);
    return {
      value: nextValue,
      selectionStart: safeStart - mLen,
      selectionEnd: safeEnd - mLen,
    };
  }

  // Toggle off if user selected text including outer markers
  if (
    selected.length > mLen * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker)
  ) {
    const unwrapped = selected.slice(mLen, selected.length - mLen);
    const nextValue = text.slice(0, safeStart) + unwrapped + text.slice(safeEnd);
    return {
      value: nextValue,
      selectionStart: safeStart,
      selectionEnd: safeStart + unwrapped.length,
    };
  }

  const content = selected || placeholder;
  const inserted = `${marker}${content}${marker}`;
  const nextValue = text.slice(0, safeStart) + inserted + text.slice(safeEnd);
  return {
    value: nextValue,
    selectionStart: safeStart + mLen,
    selectionEnd: safeStart + mLen + content.length,
  };
};

/**
 * Toggles line-level prefixes (bullets, ordered lists, blockquotes) across touched lines.
 */
export const applyLinePrefix = (
  text: string,
  start: number,
  end: number,
  kind: 'bullet' | 'ordered' | 'quote'
): TextEditResult => {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));

  const lineStart = text.lastIndexOf('\n', Math.max(0, safeStart - 1)) + 1;
  const rawLineEnd = text.indexOf('\n', safeEnd);
  const lineEnd = rawLineEnd === -1 ? text.length : rawLineEnd;

  const block = text.slice(lineStart, lineEnd);
  const lines = block.split('\n');

  const regex =
    kind === 'bullet'
      ? /^-\s+/
      : kind === 'ordered'
      ? /^\d+\.\s+/
      : /^>\s?/;

  const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
  const allHavePrefix =
    nonEmptyLines.length > 0 && nonEmptyLines.every((l) => regex.test(l));

  let orderCounter = 1;
  const nextLines = lines.map((line) => {
    if (allHavePrefix) {
      return line.replace(regex, '');
    }
    const cleaned = line
      .replace(/^-\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/^>\s?/, '');

    if (kind === 'bullet') {
      return `- ${cleaned || 'List item'}`;
    }
    if (kind === 'ordered') {
      const num = orderCounter++;
      return `${num}. ${cleaned || 'Step description'}`;
    }
    return `> ${cleaned || 'Pro tip or memorable quote...'}`;
  });

  const replacement = nextLines.join('\n');
  const nextValue = text.slice(0, lineStart) + replacement + text.slice(lineEnd);
  return {
    value: nextValue,
    selectionStart: lineStart,
    selectionEnd: lineStart + replacement.length,
  };
};

/**
 * Sanitizes a user-supplied URL to allow only safe web protocols.
 */
export const sanitizeStoryHref = (rawUrl: string): string | null => {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const withScheme =
    /^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)
      ? trimmed
      : trimmed.startsWith('/')
      ? trimmed
      : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme, 'https://tripzobox.com');
    if (['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
      return withScheme;
    }
  } catch {
    return null;
  }
  return null;
};

/**
 * Inserts a markdown link cleanly around the selected text or at cursor position.
 */
export const insertMarkdownLink = (
  text: string,
  start: number,
  end: number,
  label: string,
  url: string
): TextEditResult => {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  const safeHref = sanitizeStoryHref(url) || 'https://';
  const cleanLabel = (label || text.slice(safeStart, safeEnd) || 'link text').trim();
  const markdown = `[${cleanLabel}](${safeHref})`;
  const nextValue = text.slice(0, safeStart) + markdown + text.slice(safeEnd);
  return {
    value: nextValue,
    selectionStart: safeStart + markdown.length,
    selectionEnd: safeStart + markdown.length,
  };
};

/**
 * Inserts a cleanly padded markdown block (e.g. a table) at the cursor position.
 */
export const insertMarkdownBlock = (
  text: string,
  start: number,
  end: number,
  block: string
): TextEditResult => {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  const before = text.slice(0, safeStart);
  const after = text.slice(safeEnd);
  const leading = before.length === 0 ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const trailing = after.length === 0 ? '' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const inserted = `${leading}${block}${trailing}`;
  const cursor = safeStart + inserted.length;
  return {
    value: before + inserted + after,
    selectionStart: cursor,
    selectionEnd: cursor,
  };
};

/**
 * Renders inline markdown spans (**bold**, *italic*, [text](url), `code`) safely as React nodes.
 */
const renderInlineTokens = (line: string, keyPrefix: string): React.ReactNode[] => {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|`[^`\n]+?`|\[[^\]\n]+?\]\([^)\s\n]+?\))/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(line.slice(lastIdx, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${tokenIdx++}`;

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-bold text-gray-900">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic text-gray-800">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={key} className="px-1.5 py-0.5 rounded bg-gray-100 text-emerald-800 font-mono text-[0.9em]">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]\n]+?)\]\(([^)\s\n]+?)\)$/);
      const href = linkMatch ? sanitizeStoryHref(linkMatch[2]) : null;
      if (linkMatch && href) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary font-semibold underline decoration-primary/40 hover:decoration-primary transition-colors break-words"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < line.length) {
    nodes.push(line.slice(lastIdx));
  }
  return nodes.length > 0 ? nodes : [line];
};

const parseTableRow = (line: string): string[] => {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
};

const isTableDividerLine = (line: string): boolean => {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = parseTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
};

export interface StoryRichContentProps {
  content: string | string[];
  className?: string;
}

/**
 * Safe lightweight renderer for TripzoBox story narratives supporting bold, italic, links,
 * bullet/numbered lists, quote callouts, and responsive markdown tables.
 */
export const StoryRichContent: React.FC<StoryRichContentProps> = ({ content, className = '' }) => {
  const rawText = Array.isArray(content) ? content.join('\n\n') : content || '';
  if (!rawText.trim()) return null;

  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Markdown table block
    if (trimmed.includes('|') && i + 1 < lines.length && isTableDividerLine(lines[i + 1])) {
      const headers = parseTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim().length > 0) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto rounded-xl border border-gray-200 my-2">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead className="bg-emerald-50/80 text-emerald-950 font-semibold border-b border-gray-200">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-3.5 py-2.5 whitespace-nowrap">
                    {renderInlineTokens(h, `th-${i}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-gray-50/50">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3.5 py-2 text-gray-700">
                      {renderInlineTokens(row[cIdx] || '', `td-${i}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote block
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={`q-${i}`}
          className="border-l-4 border-emerald-500 bg-emerald-50/50 pl-4 pr-3 py-2.5 rounded-r-xl text-xs sm:text-sm text-emerald-950 italic space-y-1"
        >
          {quoteLines.map((qLine, qIdx) => (
            <p key={qIdx}>{renderInlineTokens(qLine, `ql-${i}-${qIdx}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered bullet list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-text-muted leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineTokens(item, `uli-${i}-${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered numbered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal pl-5 space-y-1.5 text-sm sm:text-base text-text-muted leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineTokens(item, `oli-${i}-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Regular paragraph (stop before blank line, list, quote, or table)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim().length > 0 &&
      !/^>\s?/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableDividerLine(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={`p-${i}`} className="text-sm sm:text-base text-text-muted leading-relaxed">
        {paraLines.map((pLine, pIdx) => (
          <React.Fragment key={pIdx}>
            {pIdx > 0 && <br />}
            {renderInlineTokens(pLine, `pl-${i}-${pIdx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className={`space-y-3 ${className}`}>{blocks}</div>;
};
