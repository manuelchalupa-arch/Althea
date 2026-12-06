const fs = require('fs'); const path = require('path');
const dir = '.specify/specs/006-proteccion-datos-modalidades';
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.md')) continue;
  const p = path.join(dir, f);
  let c = fs.readFileSync(p, 'utf8');
  c = c.replace(/[ \t]+(\r?\n)/g, '$1').replace(/[ \t]+$/, '');
  fs.writeFileSync(p, c);
}
console.log('ok');
