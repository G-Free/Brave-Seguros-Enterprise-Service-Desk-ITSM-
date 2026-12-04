import { createApp } from './app.ts';

// Vercel Node.js launcher invokes the default export as (req, res).
const app = createApp();
export default app;
