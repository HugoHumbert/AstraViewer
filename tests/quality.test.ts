import { describe, expect, it } from 'vitest';
import { detectLevel, DynamicResolution, exportProfile, gpuLabel, gpuNameRecognized, planetLodWidth, resolveLevel } from '../src/render/quality.ts';

const desktop = (gpu: string, extra = {}) => ({ gpu, maxTextureSize: 16384, mobile: false, ...extra });
const phone = (gpu: string) => ({ gpu, maxTextureSize: 16384, mobile: true });

describe('détection du niveau', () => {
  it.each([
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'high'],
    ['ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11)', 'high'],
    ['ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11)', 'high'],
    ['Apple M2 Max', 'high'],
    ['Apple M1', 'medium'],
    ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)', 'medium'],
    ['ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)', 'low'],
    ['ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)', 'low'],
    ['Google SwiftShader', 'low'],
    // Noms génériques donnés par Firefox à la place du vrai modèle.
    ['NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0, D3D11', 'high'],
    ['ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar', 'high'],
    ['Radeon R9 200 Series, or similar', 'high'],
    ['NVIDIA GeForce MX450', 'medium'],
    ['NVIDIA GeForce GT 1030', 'medium'],
    ['', 'medium'],
  ])('ordinateur : %s → %s', (gpu, level) => {
    expect(detectLevel(desktop(gpu))).toBe(level);
  });

  it.each([
    ['Apple GPU', 'medium'],
    ['Adreno (TM) 740', 'medium'],
    ['Mali-G57', 'low'],
    ['Adreno (TM) 610', 'low'],
  ])('mobile : %s → %s', (gpu, level) => {
    expect(detectLevel(phone(gpu))).toBe(level);
  });

  it('peu de mémoire ou de petites textures imposent le niveau bas', () => {
    expect(detectLevel(desktop('NVIDIA GeForce RTX 4090', { deviceMemory: 2 }))).toBe('low');
    expect(detectLevel(desktop('NVIDIA GeForce RTX 4090', { maxTextureSize: 4096 }))).toBe('low');
  });

  it('les exports restent dans les limites du GPU', () => {
    expect(exportProfile(desktop('RTX 3070')).planetTextures).toBe(8192);
    expect(exportProfile(desktop('Intel(R) UHD Graphics 620')).planetTextures).toBe(4096);
    expect(exportProfile(desktop('Intel(R) UHD Graphics 620')).skyPanorama).toBe(8192);
    expect(exportProfile(desktop('RTX 3070', { maxTextureSize: 4096 })).skyPanorama).toBe(4096);
  });
});

describe('carte masquée par le navigateur', () => {
  it('les noms génériques ne permettent pas de conclure', () => {
    for (const gpu of ['', 'WebKit WebGL', 'ANGLE (Unknown, Unknown, Unknown)', 'Mozilla']) expect(gpuNameRecognized(gpu), gpu).toBe(false);
    expect(gpuNameRecognized('ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11)')).toBe(true);
  });

  it('la mesure décide alors du niveau, sous les plafonds mémoire et mobile', () => {
    expect(resolveLevel(desktop('WebKit WebGL'), 0.2)).toBe('high');
    expect(resolveLevel(desktop('WebKit WebGL'), 5)).toBe('medium');
    expect(resolveLevel(desktop('WebKit WebGL'), 26)).toBe('low');
    expect(resolveLevel(desktop('WebKit WebGL', { deviceMemory: 2 }), 0.2)).toBe('low');
    // Nom reconnu : la mesure est ignorée.
    expect(resolveLevel(desktop('NVIDIA GeForce RTX 5080'), 26)).toBe('high');
  });

  it('nom lisible de la carte', () => {
    expect(gpuLabel('ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('NVIDIA GeForce RTX 5080');
    expect(gpuLabel('Apple M2 Max')).toBe('Apple M2 Max');
  });
});

describe('résolution dynamique', () => {
  const run = (dr: DynamicResolution, ms: number, durationMs: number) => {
    let changes = 0;
    for (let t = 0; t < durationMs; t += ms) if (dr.frame(ms)) changes++;
    return changes;
  };

  it('ne bouge pas à 60 images/s', () => {
    const dr = new DynamicResolution();
    expect(run(dr, 16.7, 10000)).toBe(0);
    expect(dr.scale).toBe(1);
  });

  it('baisse la résolution quand ça rame, sans descendre sous le minimum', () => {
    const dr = new DynamicResolution();
    run(dr, 50, 3000);
    expect(dr.scale).toBeLessThan(1);
    run(dr, 50, 60000);
    expect(dr.scale).toBe(0.5);
  });

  it('remonte quand la marge revient', () => {
    const dr = new DynamicResolution();
    run(dr, 50, 10000);
    const low = dr.scale;
    run(dr, 10, 30000);
    expect(dr.scale).toBeGreaterThan(low);
    expect(dr.scale).toBe(1);
  });

  it('ignore les longues pauses (onglet en arrière-plan)', () => {
    const dr = new DynamicResolution();
    for (let i = 0; i < 50; i++) dr.frame(1000);
    expect(dr.scale).toBe(1);
  });

  it('n’oscille pas autour du seuil', () => {
    const dr = new DynamicResolution();
    // Alternance d'images rapides et lentes, en moyenne juste sous le seuil de lenteur.
    let changes = 0;
    for (let i = 0; i < 3000; i++) if (dr.frame(i % 2 ? 16 : 30)) changes++;
    expect(changes).toBeLessThanOrEqual(1);
  });
});

describe('niveau de détail des textures de planète', () => {
  it('suit la taille à l’écran : environ un texel par pixel au centre du disque', () => {
    expect(planetLodWidth(400, 1024, 1024, 8192)).toBe(1024);
    expect(planetLodWidth(1500, 1024, 1024, 8192)).toBe(4096);
    expect(planetLodWidth(2600, 4096, 1024, 8192)).toBe(8192);
  });

  it('reste dans les bornes du niveau d’affichage', () => {
    expect(planetLodWidth(5000, 2048, 1024, 2048)).toBe(2048);
    expect(planetLodWidth(10, 2048, 1024, 8192)).toBe(1024);
    // Bornes changées (niveau de qualité) : le palier actuel y est ramené.
    expect(planetLodWidth(1500, 8192, 1024, 4096)).toBe(4096);
  });

  it('hystérésis : monte dès que nécessaire, ne redescend que bien en deçà', () => {
    // 4096 en cours : besoin de 3000 (diamètre 1500) ou même de 2000 → on garde 4096.
    expect(planetLodWidth(1500, 4096, 1024, 8192)).toBe(4096);
    expect(planetLodWidth(1000, 4096, 1024, 8192)).toBe(4096);
    // Besoin de moins de 40 % du palier : on redescend au palier utile.
    expect(planetLodWidth(700, 4096, 1024, 8192)).toBe(2048);
    // Besoin de 4200 avec 4096 en cours : on monte.
    expect(planetLodWidth(2100, 4096, 1024, 8192)).toBe(8192);
  });
});
