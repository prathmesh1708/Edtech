/**
 * Helpers for chapter/topic study resources (videos and PDFs).
 *
 * A resource is `{ title, type: 'video' | 'pdf', category, url, provider, duration }`.
 * `category` says which of the chapter's two PDF fields a file belongs to.
 * Both chapters and topics store them in the same `resources[]` array, so one
 * set of helpers serves the admin builder and the student chapter view.
 */

export const RESOURCE_TYPES = ['video', 'pdf'];

/** Older rows were written with `type: 'PDF'`; fold everything to lowercase. */
export const normalizeType = (type) => {
  const t = String(type || '').toLowerCase();
  return RESOURCE_TYPES.includes(t) ? t : 'pdf';
};

/**
 * 'chapter' (what the student reads) or 'question' (question banks, PYQs). The server
 * fills it in for older rows, so nothing is guessed from a title here.
 */
export const normalizeCategory = (category) => (category === 'question' ? 'question' : 'chapter');

/** 'youtube' | 'vimeo' | 'external' — used to pick an embed strategy. */
export const detectProvider = (url) => {
  const u = String(url || '');
  if (/(?:youtube\.com|youtu\.be)/i.test(u)) return 'youtube';
  if (/vimeo\.com/i.test(u)) return 'vimeo';
  return u ? 'external' : '';
};

/**
 * Turn a watch/share link into an embeddable player URL.
 * Returns '' when the link cannot be embedded, so callers can fall back to
 * opening it in a new tab instead of rendering a dead iframe.
 */
export const toEmbedUrl = (url) => {
  const u = String(url || '').trim();
  if (!u) return '';

  // youtu.be/<id> and youtube.com/watch?v=<id> and /shorts/<id> and /embed/<id>
  const yt = u.match(
    /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{6,})/i
  );
  if (yt) {
    const start = u.match(/[?&](?:t|start)=(\d+)/);
    return `https://www.youtube.com/embed/${yt[1]}${start ? `?start=${start[1]}` : ''}`;
  }

  const vimeo = u.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`;

  return '';
};

/** True for a link we are willing to open/embed. Blocks javascript: and friends. */
export const isSafeUrl = (url) => {
  const u = String(url || '').trim();
  if (!u) return false;
  return /^https?:\/\//i.test(u) || u.startsWith('/');
};

/** The random name the server gives every stored upload: '<timestamp>-<16 hex>.<ext>'. */
const UPLOAD_PATH = /^(?:https?:\/\/[^/?#]+)?(?:\/api)?\/uploads\/(\d{13}-[0-9a-f]{16}\.\w+)([?#].*)?$/i;

const defaultApiBase = () => import.meta.env?.VITE_API_URL || '';

/**
 * The address a file uploaded through the admin panel is really reachable at.
 *
 * The stored URL holds whatever host the server saw at upload time (http behind a
 * proxy, localhost) and, for older rows, a /uploads path the production proxy does
 * not forward to the API. Only the file name is dependable, so the rest is rebuilt
 * from this app's own API address. Any other link is returned untouched.
 */
export const resolveUploadUrl = (url, apiBase = defaultApiBase()) => {
  const u = String(url || '').trim();
  const match = u.match(UPLOAD_PATH);
  if (!match || !apiBase) return u;
  return `${apiBase.replace(/\/+$/, '')}/uploads/${match[1]}${match[2] || ''}`;
};

/** True for a file held by our own server, which can be asked to send it as a download. */
export const isUploadedFile = (url) => UPLOAD_PATH.test(String(url || '').trim());

/**
 * A page number is a positive whole number (1-based, inclusive) or null.
 * Anything else — 0, negatives, fractions, strings — means "no page", so a
 * bad value can never become a broken `#page=` link.
 */
const toPageNumber = (value) => (Number.isInteger(value) && value > 0 ? value : null);

/**
 * `source.kind` is '' for a resource an admin attached by hand and
 * 'pdf-import' for one a PDF import created. Re-imports rely on it to know
 * what they may overwrite, so it must survive every rebuild.
 */
const toSource = (raw) => ({
  kind: raw?.source?.kind || '',
  importKey: raw?.source?.importKey || ''
});

/** Shape a raw stored/entered resource into the canonical form. */
export const normalizeResource = (raw, index = 0) => {
  const type = normalizeType(raw?.type);
  const url = String(raw?.url || '').trim();
  return {
    id: raw?._id || raw?.id || `res-${index}`,
    title: String(raw?.title || '').trim() || (type === 'video' ? 'Lecture video' : 'Study PDF'),
    type,
    category: normalizeCategory(raw?.category),
    url,
    provider: raw?.provider || (type === 'video' ? detectProvider(url) : ''),
    duration: String(raw?.duration || '').trim(),
    pageStart: toPageNumber(raw?.pageStart),
    pageEnd: toPageNumber(raw?.pageEnd),
    source: toSource(raw)
  };
};

export const normalizeResources = (list) =>
  (Array.isArray(list) ? list : []).map(normalizeResource);

/**
 * Admin-side clean-up before saving. Drops rows with no url, since an
 * attachment without a link is only noise for the student. Page range and
 * `source` are carried through explicitly: this rebuilds each row field by
 * field, so anything not listed here would be silently erased on save.
 */
export const cleanResourcesForSave = (list) =>
  (Array.isArray(list) ? list : [])
    .map((r) => {
      const type = normalizeType(r?.type);
      const url = String(r?.url || '').trim();
      return {
        title: String(r?.title || '').trim() || (type === 'video' ? 'Lecture video' : 'Study PDF'),
        type,
        category: normalizeCategory(r?.category),
        url,
        provider: type === 'video' ? detectProvider(url) : '',
        duration: String(r?.duration || '').trim(),
        pageStart: toPageNumber(r?.pageStart),
        pageEnd: toPageNumber(r?.pageEnd),
        source: toSource(r)
      };
    })
    .filter((r) => r.url.length > 0);
