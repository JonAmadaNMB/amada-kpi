// Produce an offline, self-contained sample-data demo, separate from production.
import { readFile, writeFile, access } from 'node:fs/promises';
const domain = await readFile('public/domain.js', 'utf8');
const exports = [...domain.matchAll(/export (?:const|function) (\w+)/g)].map(m => m[1]);
let app = await readFile('public/app.js', 'utf8');
app = app.replace(/^import .*;\n/gm, '');
app = app.replace("demo: new URLSearchParams(location.search).get('demo') === '1'", 'demo: true');
app = app.replace('<button data-action="live">Open shared workspace ${icon(\'arrow\')}</button>', '<span>Offline browser demo</span>');
let logo = 'public/amada-logo-placeholder.svg', mime = 'image/svg+xml';
for (const [name, type] of [['amada-logo.png', 'image/png'], ['amada-logo.webp', 'image/webp']]) {
  try { await access('public/' + name); logo = 'public/' + name; mime = type; break; } catch {}
}
const logoUrl = `data:${mime};base64,${(await readFile(logo)).toString('base64')}`;
const js = `const D = (() => {\n${domain.replaceAll('export ', '')}\nreturn { ${exports.join(', ')} };\n})();\nconst BRAND_LOGO = ${JSON.stringify(logoUrl)};\n${app}`;
const css = await readFile('public/styles.css', 'utf8') + '\n' + await readFile('public/retention.css', 'utf8');
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Amada · Sample Dashboard</title><style>${css}</style></head><body><div id="app"></div><div id="toast" role="status" aria-live="polite"></div><script type="module">${js.replaceAll('</script>', '<\\/script>')}</script></body></html>`;
await writeFile('../outputs/Amada_KPI_Demo.html', html);
console.log('Created ../outputs/Amada_KPI_Demo.html — sample data only.');
