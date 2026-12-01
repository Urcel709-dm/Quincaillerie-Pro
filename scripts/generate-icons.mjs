// Fabrique toutes les icônes à partir d'un seul dessin : un écrou (quincaillerie)
// dont la queue forme un « Q ». Pour changer de logo, modifier le dessin
// ci-dessous puis lancer : npm run icons
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const STEEL = '#1f3a52';
const ORANGE = '#ff8c1a';

// Repère de 512 × 512, centre (256, 256).
const MARK = `
  <path fill="${ORANGE}" fill-rule="evenodd" d="M416 250 336 388.6H176L96 250l80-138.6h160Z M256 176a74 74 0 1 0 0 148 74 74 0 1 0 0-148Z"/>
  <path stroke="${STEEL}" stroke-width="86" stroke-linecap="round" d="M300 294 396 390"/>
  <path stroke="#ffffff" stroke-width="52" stroke-linecap="round" d="M300 294 396 390"/>`;

/** @param radius arrondi du fond ; @param scale taille du dessin dans le fond */
function svg({ radius, scale }) {
  const offset = 256 * (1 - scale);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${radius}" fill="${STEEL}"/>
  <g transform="translate(${offset} ${offset}) scale(${scale})">${MARK}
  </g>
</svg>
`;
}

const rounded = svg({ radius: 112, scale: 1 });
// « maskable » : Android découpe l'icône (cercle, goutte…) ; le dessin reste
// dans la zone sûre centrale. Apple arrondit lui-même un carré plein.
const maskable = svg({ radius: 0, scale: 0.78 });
const apple = svg({ radius: 0, scale: 0.9 });

const root = new URL('../', import.meta.url);
const at = (path) => new URL(path, root);
mkdirSync(at('public/icons/'), { recursive: true });
writeFileSync(at('public/logo.svg'), rounded);
writeFileSync(at('src/app/icon.svg'), rounded);

const png = async (source, size, path) => {
  const data = await sharp(Buffer.from(source), { density: 300 }).resize(size, size).png().toBuffer();
  writeFileSync(at(path), data);
  console.log(path, `${size} × ${size}`);
};

await png(rounded, 192, 'public/icons/icon-192.png');
await png(rounded, 512, 'public/icons/icon-512.png');
await png(maskable, 512, 'public/icons/maskable-512.png');
await png(apple, 180, 'src/app/apple-icon.png');
