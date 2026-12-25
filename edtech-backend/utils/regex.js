/** Escapes text for use inside a RegExp, so user input is matched literally. */
export const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Case-insensitive exact match for a stored string. */
export const exactText = (text) => new RegExp(`^${escapeRegex(String(text).trim())}$`, 'i');
