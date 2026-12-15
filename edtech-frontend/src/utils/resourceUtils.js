/**
 * Helpers for chapter/topic study resources (videos and PDFs).
 *
 * A resource is `{ title, type: 'video' | 'pdf', url, provider, duration }`.
 * Both chapters and topics store them in the same `resources[]` array, so one
 * set of helpers serves the admin builder and the student chapter view.
 */

export const RESOURCE_TYPES = ['video', 'pdf'];

/** Older rows were written with `type: 'PDF'`; fold everything to lowercase. */
export const normalizeType = (type) => {
  const t = String(type || '').toLowerCase();
  return RESOURCE_TYPES.includes(t) ? t : 'pdf';
};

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

/** Shape a raw stored/entered resource into the canonical form. */
export const normalizeResource = (raw, index = 0) => {
  const type = normalizeType(raw?.type);
  const url = String(raw?.url || '').trim();
  return {
    id: raw?._id || raw?.id || `res-${index}`,
    title: String(raw?.title || '').trim() || (type === 'video' ? 'Lecture video' : 'Study PDF'),
    type,
    url,
    provider: raw?.provider || (type === 'video' ? detectProvider(url) : ''),
    duration: String(raw?.duration || '').trim()
  };
};

export const normalizeResources = (list) =>
  (Array.isArray(list) ? list : []).map(normalizeResource);

/**
 * Admin-side clean-up before saving. Drops rows with no url, since an
 * attachment without a link is only noise for the student.
 */
export const cleanResourcesForSave = (list) =>
  (Array.isArray(list) ? list : [])
    .map((r) => {
      const type = normalizeType(r?.type);
      const url = String(r?.url || '').trim();
      return {
        title: String(r?.title || '').trim() || (type === 'video' ? 'Lecture video' : 'Study PDF'),
        type,
        url,
        provider: type === 'video' ? detectProvider(url) : '',
        duration: String(r?.duration || '').trim()
      };
    })
    .filter((r) => r.url.length > 0);
