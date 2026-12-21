/* This Source Code Form is subject to the Mozilla Public License, v. 2.0. */
const nativePath = /^(?:[A-Za-z]:[\\/]|\\\\|\/)/;
export const isLegacyPath = path => typeof path === 'string' && nativePath.test(path);

export function legacyReferences(state) {
  const archives = new Map();
  const safety = new Map();

  function root(map, path) {
    if (!isLegacyPath(path)) return null;
    if (!map.has(path)) map.set(path, new Map());
    return map.get(path);
  }

  function add(map, path, parts, hash) {
    const files = root(map, path);
    if (!files) return;
    if (!Array.isArray(parts) || !parts.length || !/^[a-f0-9]{64}$/.test(hash)) {
      throw new Error('Bisheriger Dateiverweis ohne gültige Prüfsumme oder Pfad.');
    }
    const key = JSON.stringify(parts);
    if (files.has(key) && files.get(key).hash !== hash) {
      throw new Error('Widersprüchliche Prüfsummen im bisherigen Archivindex.');
    }
    files.set(key, { parts, hash });
  }

  for (const account of Object.values(state.config?.accounts || {})) {
    root(archives, typeof account === 'string' ? state.config.root : account?.path);
  }
  for (const row of state.index || []) {
    add(archives, row.root, row.parts, row.hash);
    for (const eml of row.emails || []) add(archives, row.root, eml.parts, eml.hash);
  }
  for (const queue of [state.pending, state.dismissed]) {
    for (const job of Object.values(queue || {})) {
      const bundle = job.bundle;
      if (!bundle) continue;
      root(archives, bundle.target?.path);
      add(safety, bundle.root, bundle.emlParts, bundle.mh);
      for (const file of bundle.records || []) add(safety, bundle.root, file.localParts, file.hash);
    }
  }
  return { archives, safety };
}
