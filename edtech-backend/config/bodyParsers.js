import express from 'express';

/*
 * JSON body parsing for the whole API, in one place so a test can exercise the
 * real configuration instead of a copy of it.
 *
 * `express.json()` defaults to a 100 KB limit, which is ample for the forms this
 * API was built around and far too small for two of them. Order matters: a path
 * that needs a larger limit is registered first, and the global parser below it
 * then finds `req.body` already populated and skips the request.
 */
export const mountBodyParsers = (app) => {
  // Razorpay webhook signature verification requires the exact raw JSON bytes.
  app.use('/api/subscriptions/webhook', express.raw({ type: 'application/json' }));
  // AI chat accepts a photo or voice recording as base64.
  app.use('/api/ai', express.json({ limit: '10mb' }));
  // A whole-subject PDF import posts the detected structure and the builder's whole
  // chapters array: `preview-merge` sends the analysis plus the form's chapters, and
  // the Save after it sends the merged array, where every chapter and topic carries
  // a `source` block and every chapter a resource with the shared PDF's URL. A
  // 60-chapter textbook is 100–150 KB, which the default would reject with an opaque
  // PayloadTooLargeError after the upload and parse had already succeeded.
  app.use(['/api/syllabus', '/api/syllabus-import'], express.json({ limit: '5mb' }));
  app.use(express.json());
};
