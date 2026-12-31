import { cp, mkdir, rm, access, writeFile } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true });
let logo;
for (const name of ['amada-logo.png', 'amada-logo.webp']) {
  try { await access('public/' + name); logo = name; break; } catch {}
}
if (logo) {
  await writeFile('dist/brand.js', `export const BRAND_LOGO = '/${logo}';\n`);
  console.log('Using your supplied transparent Amada logo.');
} else console.log('Using the text placeholder; add public/amada-logo.png or public/amada-logo.webp to use the supplied logo.');
console.log('Built dist/ — static frontend ready; Netlify deploys the API separately.');
