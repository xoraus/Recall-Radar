import { RichTextInterface, RNPlugin } from '@remnote/plugin-sdk';

/**
 * Safely converts RemNote RichText into clean plain text, truncated to maxLen.
 * Never throws on malformed or empty rich text arrays.
 */
export async function richTextToPlain(
  plugin: RNPlugin,
  richText: RichTextInterface | undefined,
  maxLen = 200
): Promise<string> {
  if (!richText || (Array.isArray(richText) && richText.length === 0)) return '';
  let plain = '';
  try {
    plain = await plugin.richText.toString(richText);
  } catch {
    if (Array.isArray(richText)) {
      plain = richText
        .map((item: any) => {
          if (typeof item === 'string') return item;
          if (item && typeof item.text === 'string') return item.text;
          return '';
        })
        .join('');
    }
  }
  const cleaned = plain.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen - 1).trimEnd() + '…';
}

/** Converts a RemNote document title into a studyOS-compatible kebab-case slug. */
export function toSlug(text: string | undefined): string {
  if (!text) return 'untitled';
  return text
    .toLowerCase()
    .replace(/^(?:l\d+\s*[-:]\s*|\d+[a-z]?(?:-\s*|\s+))/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'untitled';
}
