import { join } from 'node:path';
import { createApp, ROOT } from './app.ts';

const LIBRARY = process.env.ASTRA_LIBRARY ?? join(ROOT, 'library');
const PORT = Number(process.env.PORT ?? 5174);

createApp(LIBRARY).listen(PORT, () => console.log(`API AstraViewer sur http://localhost:${PORT} (bibliothèque : ${LIBRARY})`));
