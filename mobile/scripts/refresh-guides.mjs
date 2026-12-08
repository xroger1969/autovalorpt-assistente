import { writeFile } from 'node:fs/promises';
import { mobileEdition } from '../../lib/mobile-editorial.js';
await writeFile(new URL('../assets/guias.json', import.meta.url), JSON.stringify(mobileEdition, null, 2) + '\n');
