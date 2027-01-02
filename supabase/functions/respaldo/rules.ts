/** Compara sin dar pistas por el tiempo; una clave corta o vacía nunca sirve. */
export const sameSecret = async (given: string, expected: string): Promise<boolean> => {
  if (expected.length < 32) return false;
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  return a.reduce((diff, byte, index) => diff | (byte ^ b[index]), 0) === 0;
};

export const validFile = (value: unknown): { bucket: string; path: string } | null => {
  const { bucket, path } = (value ?? {}) as Record<string, unknown>;
  if (typeof bucket !== 'string' || !/^[a-z0-9-]{1,60}$/.test(bucket)) return null;
  if (typeof path !== 'string' || path.length === 0 || path.length > 500 || path.startsWith('/') || path.split('/').includes('..')) return null;
  return { bucket, path };
};

export const cleanRun = (value: unknown) => {
  const run = (value ?? {}) as Record<string, unknown>;
  const count = (key: string) => { const n = Math.floor(Number(run[key])); return Number.isFinite(n) && n > 0 ? n : 0; };
  const made = typeof run.made_at === 'string' && !Number.isNaN(Date.parse(run.made_at)) ? run.made_at : null;
  return { made_at: made, tables: count('tables'), rows: count('rows'), bytes: count('bytes'), files: count('files'), files_missing: count('files_missing'), error: typeof run.error === 'string' ? run.error.slice(0, 300) : '' };
};
