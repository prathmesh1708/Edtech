import api from './api';

/** File types the backend accepts, per resource kind. Used for the file picker. */
export const UPLOAD_ACCEPT = {
  pdf: 'application/pdf,.pdf',
  video: 'video/mp4,video/webm,video/ogg,video/quicktime,video/x-matroska,.mp4,.webm,.mov,.mkv'
};

export const MAX_UPLOAD_MB = 200;

/**
 * Upload a study file and get back a public URL to store on the resource.
 *
 * @param {File} file
 * @param {'pdf'|'video'} kind
 * @param {(percent:number) => void} [onProgress]
 * @returns {Promise<{url:string, type:string, filename:string, size:number}>}
 */
export const uploadResourceFile = async (file, kind, onProgress) => {
  const form = new FormData();
  // `kind` first: multer reads fields in order, so the filter sees it.
  form.append('kind', kind);
  form.append('file', file);

  const { data } = await api.post('/uploads', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 0, // large media files can take far longer than the default timeout
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
    }
  });
  return data;
};

export default { uploadResourceFile, UPLOAD_ACCEPT, MAX_UPLOAD_MB };
