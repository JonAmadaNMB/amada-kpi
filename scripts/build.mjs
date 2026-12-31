import { cp, mkdir, rm, access, writeFile } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true });
try {
  await access('public/amada-logo.webp');
  await writeFile('dist/brand.js', "export const BRAND_LOGO = '/amada-logo.webp';\n");
  console.log('Using your supplied Amada logo.');
} catch { console.log('Using the text placeholder; add public/amada-logo.webp to use the supplied logo.'); }
console.log('Built dist/ — static frontend ready; Netlify deploys the API separately.');
