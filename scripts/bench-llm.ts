import { specs } from '../shared/registry.ts';
import { defaults } from '../shared/spec.ts';

// Banc d'essai des modèles d'IA : npm run bench:llm -- qwen3:8b qwen3:14b (serveur lancé avec npm run dev).
// IA hébergées (payantes) : préfixer par le fournisseur, npm run bench:llm -- claude/claude-haiku-5-5 openai/gpt-5-mini.
// Chaque cas a un critère vérifiable ; joué deux fois par modèle.
const API = process.env.ASTRA_API ?? 'http://localhost:5174';
const models = process.argv.slice(2);
const RUNS = Number(process.env.BENCH_RUNS) || 2;

const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return -1;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const purple = (c: string) => { const h = hue(c); return h >= 250 && h <= 335; };
const red = (c: string) => { const h = hue(c); return h >= 330 || (h >= 0 && h <= 25); };
const green = (c: string) => { const h = hue(c); return h >= 75 && h <= 170; };
const blue = (c: string) => { const h = hue(c); return h >= 180 && h <= 250; };

type P = any;
const dp = defaults(specs.planet) as P;
const ds = defaults(specs.star) as P;
const gen = (type: string, prompt: string, check: (p: P) => boolean, current?: P) => ({ kind: 'gen', type, prompt, check, current });

const A = { type: 'planet', name: 'A', x: 0.4, y: 0, size: 0.6 };
const B = { type: 'blackhole', name: 'B', x: -0.5, y: 0.1, size: 0.3 };
const SUN = { type: 'star', name: 'Soleil', x: -0.6, y: 0.4, size: 0.1 };
const cur = (elements: object[]) => ({ name: 'Essai', skybox: 'Fond', elements, lightFrom: -1, fov: 45 });
const comp = (prompt: string, check: (r: P) => boolean, current?: object) => ({ kind: 'compose', prompt, check, current });
const el = (r: P, label: string) => r.elements.find((e: P) => e.label === label);

const cases = [
  gen('planet', 'une planète de lave désolée, sans eau', (p) => p.lava.amount >= 0.3 && p.ocean.level <= 0.3),
  gen('planet', 'une géante gazeuse violette avec des anneaux', (p) => p.kind === 'gas' && p.rings.enabled && [p.gas.color1, p.gas.color2, p.gas.color3].filter(purple).length >= 2),
  gen('planet', 'une planète océan couverte de nuages', (p) => p.ocean.level >= 0.7 && p.clouds.coverage >= 0.6),
  gen('planet', 'une planète habitée, avec des villes illuminées la nuit', (p) => p.cities.amount >= 0.2),
  gen('planet', 'planète désertique avec une atmosphère très fine', (p) => p.ocean.level <= 0.25 && p.atmosphere.density <= 0.6),
  gen('planet', 'ajoute des anneaux', (p) => p.rings.enabled && p.seed === dp.seed && p.kind === dp.kind && Math.abs(p.ocean.level - dp.ocean.level) < 0.05 && p.clouds.coverage === dp.clouds.coverage, dp),
  gen('planet', 'un peu plus de nuages', (p) => p.clouds.coverage > dp.clouds.coverage && p.clouds.coverage <= 0.8 && Math.abs(p.ocean.level - dp.ocean.level) < 0.05 && !p.rings.enabled, dp),
  // Demande d'Hugo (2026-12-03) : plusieurs couleurs à changer à la fois sur la planète par défaut (avant la
  // correction du contexte d'Ollama, prompt tronqué : presque rien ne changeait).
  gen('planet', 'une planète avec une atmosphère verte, des océans verts, et des prairies bleues', (p) => green(p.atmosphere.color) && green(p.ocean.shallow) && green(p.ocean.deep) && blue(p.land.lowland), dp),
  gen('star', 'une naine rouge', (p) => p.temperature <= 4000),
  gen('star', 'une géante bleue', (p) => p.temperature >= 10000),
  gen('star', 'plus de taches solaires', (p) => p.surface.spots > ds.surface.spots && p.temperature === ds.temperature, ds),
  gen('blackhole', 'un trou noir avec des jets', (p) => p.jets.enabled),
  gen('skybox', 'une nébuleuse rouge dense', (p) => p.nebula.amount >= 0.5 && [p.nebula.color1, p.nebula.color2, p.nebula.color3].some(red)),
  comp('ajoute des anneaux à la planète A pour que ce soit plus joli', (r) => el(r, 'A')?.keep === 0 && !!el(r, 'A')?.edit && el(r, 'B')?.keep === 1 && !el(r, 'B')?.edit, cur([A, B])),
  comp('déplace la planète A à gauche', (r) => el(r, 'A')?.keep === 0 && el(r, 'A').x < 0 && !el(r, 'A').edit && el(r, 'B')?.keep === 1, cur([A, B])),
  comp('rends le trou noir B plus lumineux', (r) => !!el(r, 'B')?.edit && el(r, 'B')?.keep === 1 && !el(r, 'A')?.edit && el(r, 'A')?.keep === 0, cur([A, B])),
  comp('supprime le soleil', (r) => r.elements.length === 1 && r.elements[0].keep === 0, cur([A, SUN])),
  // Demandes d'Hugo (2026-10-29) : une NOUVELLE planète (pas la planète A retouchée), derrière le trou noir
  // (plus petite, en partie cachée), nouveau fond ; puis, sur la vue obtenue, « la planète derrière » sans la retoucher.
  comp("une planète rouge derrière un trou noir avec un disque d'accrétion bleu. Sur un fond presque sans étoile, mais avec une nebuleuse rouge", (r) => {
    const p = r.elements.find((e: P) => e.type === 'planet');
    const bh = r.elements.find((e: P) => e.type === 'blackhole');
    return !!p && !!bh && p.keep === -1 && !p.edit && p.size < bh.size && Math.hypot((p.x - bh.x) * 16 / 9, p.y - bh.y) <= bh.size * 0.61 && !r.skybox.keep;
  }, cur([A])),
  comp('la planète A doit être placée derrière le trou noir B', (r) => el(r, 'A')?.keep === 0 && !el(r, 'A')?.edit && el(r, 'A').size < el(r, 'B').size && el(r, 'B')?.keep === 1, cur([A, B])),
  comp("une géante gazeuse à droite qui occupe la moitié de l'écran, et une petite lune en haut à gauche", (r) => {
    const ps = r.elements.filter((e: P) => e.type === 'planet');
    return ps.length === 2 && ps.some((e: P) => e.x > 0.1 && e.size >= 0.35) && ps.some((e: P) => e.x < -0.1 && e.y > 0.1 && e.size < 0.3);
  }),
];

async function run(name: string, c: (typeof cases)[number]) {
  const [provider, model] = /^(claude|openai)\//.test(name) ? name.split('/') : ['ollama', name];
  const t0 = Date.now();
  const body = c.kind === 'gen'
    ? { type: (c as any).type, prompt: c.prompt, provider, model, current: (c as any).current ? { name: 'Objet', params: (c as any).current } : undefined }
    : { prompt: c.prompt, provider, model, current: c.current };
  const res = await fetch(`${API}/api/llm/${c.kind === 'gen' ? 'generate' : 'compose'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  const secs = (Date.now() - t0) / 1000;
  if (!res.ok) return { ok: false, secs, err: data.error };
  let ok = false;
  try { ok = !!c.check(c.kind === 'gen' ? data.params : data); } catch { ok = false; }
  return { ok, secs };
}

const summary: string[] = [];
for (const model of models) {
  // Chargement du modèle hors mesure.
  await run(model, cases[7]);
  let pass = 0, total = 0, time = 0, errs = 0;
  const fails: string[] = [];
  for (const c of cases.filter((k) => !process.env.BENCH_ONLY || k.prompt.includes(process.env.BENCH_ONLY))) {
    let n = 0;
    for (let i = 0; i < RUNS; i++) {
      const r = await run(model, c);
      total++; time += r.secs;
      if (r.ok) { pass++; n++; }
      if ((r as any).err) { errs++; console.log(model, 'ERREUR', c.prompt, (r as any).err.slice(0, 120)); }
    }
    if (n < RUNS) fails.push(`${c.prompt} (${n}/${RUNS})`);
  }
  const line = `${model}: ${pass}/${total} réussis, ${(time / total).toFixed(1)} s en moyenne, ${errs} erreurs\n   échecs : ${fails.join(' · ')}`;
  console.log(line);
  summary.push(line);
}
console.log('\n' + summary.join('\n'));
