import mongoose from 'mongoose';

const isLocal = (hostname) =>
  ['localhost', '127.0.0.1', '::1', '[::1]'].includes(String(hostname || '').toLowerCase());

const hostnameOf = (origin) => {
  try {
    return new URL(origin).hostname;
  } catch {
    return '';
  }
};

/**
 * Refuses an upload that students could never open.
 *
 * Uploads live on the disk of the machine that received them, while the link to them
 * is saved in the database. A backend on a developer's computer connected to the online
 * database would therefore publish a link to a file the live server does not have, and
 * every student gets a 404 for it.
 *
 * Both the browser's Origin and the Host must be local before anything is refused: a
 * reverse proxy may pass Host on as 127.0.0.1, but the live site's Origin never is.
 * Set ALLOW_LOCAL_UPLOADS=true to upload anyway.
 */
export const refuseUnreachableUpload = (req, res, next) => {
  if (process.env.ALLOW_LOCAL_UPLOADS === 'true') return next();

  const dbHost = mongoose.connection.host;
  const fromThisComputer = isLocal(hostnameOf(req.get('origin'))) && isLocal(req.hostname);
  if (!fromThisComputer || !dbHost || isLocal(dbHost)) return next();

  res.status(409).json({
    message:
      'This backend runs on your computer but saves to the online database, so students ' +
      "could not open a file uploaded here. Upload it from the live site's admin panel instead."
  });
};
