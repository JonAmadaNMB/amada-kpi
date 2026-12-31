import { getStore } from '@netlify/blobs';
import { createHandler } from '../../server/api-core.mjs';
export default createHandler({ getStore });
export const config = {
  path: '/api/*',
  rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
