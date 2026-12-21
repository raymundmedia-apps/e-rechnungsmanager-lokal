/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { createArchiveAdapter } from '../addon/vfs-archive.mjs';

const stableId = 'erechnungsmanager-lokal@local.invalid';
const absoluteLegacyPath = /^(?:\/|[A-Za-z]:[\\/]|\\\\)/;
const validHash = /^[a-f0-9]{64}$/;

function references(state) {
  const roots = new Set();
  const files = new Map();

  function addRoot(path) {
    if (typeof path !== 'string' || !absoluteLegacyPath.test(path)) {
      throw new Error('Ungültiger bisheriger Archivpfad.');
    }
    roots.add(path);
  }

  function addFile(path, parts, hash) {
    addRoot(path);
    if (!Array.isArray(parts) || !parts.length || !validHash.test(hash)) {
      throw new Error('Unvollständiger Dateiverweis im bisherigen Index oder in der Warteschlange.');
    }
    const key = JSON.stringify([path, parts]);
    if (files.has(key) && files.get(key).hash !== hash) {
      throw new Error('Widersprüchliche Prüfsummen für eine bisherige Archivdatei.');
    }
    files.set(key, { path, parts, hash });
  }

  for (const setting of Object.values(state.config?.accounts || {})) {
    addRoot(typeof setting === 'string' ? state.config.root : setting.path);
  }
  for (const row of state.index || []) {
    addFile(row.root, row.parts, row.hash);
    for (const eml of row.emails || []) addFile(row.root, eml.parts, eml.hash);
  }
  for (const queue of [state.pending, state.dismissed]) {
    for (const job of Object.values(queue || {})) {
      const bundle = job.bundle;
      if (!bundle) continue;
      addRoot(bundle.target.path);
      addFile(bundle.root, bundle.emlParts, bundle.mh);
      for (const file of bundle.records || []) addFile(bundle.root, file.localParts, file.hash);
    }
  }
  return { roots, files };
}

function identity(entry) {
  return JSON.stringify([entry.storageRef?.providerId, entry.storageRef?.storageId, entry.path.replace(/\/+$/, '') || '/']);
}

/**
 * Read-only rehearsal bridge for an isolated profile snapshot.
 * Each old path must have a user-selected VFS entry; paths are never guessed.
 * The function does not open production storage, modify state or promote mappings.
 */
export async function verifyLegacyState(vfs, { version, addonId, state }, bindings) {
  if (version !== '1.0.4' || addonId !== stableId) {
    throw new Error('Vorprüfung erwartet einen isolierten Snapshot von 1.0.4 mit der Produktiv-ID.');
  }
  if (state.processingState?.paused !== true || state.processingState?.interrupted) {
    throw new Error('Vorprüfung benötigt einen pausierten Stand ohne unterbrochenen aktiven Vorgang.');
  }

  const { roots, files } = references(state);
  const used = new Set();
  for (const path of roots) {
    const entry = bindings.get(path);
    if (!entry || typeof entry.path !== 'string') throw new Error('Eine ausdrückliche VFS-Zuordnung fehlt.');
    const target = identity(entry);
    if (used.has(target)) throw new Error('Zwei bisherige Archive wurden demselben VFS-Ziel zugeordnet.');
    used.add(target);
  }

  const archive = createArchiveAdapter(vfs, path => {
    const entry = bindings.get(path);
    // The old archived files always use the original marker, never an alpha token.
    return entry && { path: entry.path, storageRef: entry.storageRef };
  });

  const counts = new Map();
  for (const path of roots) {
    await archive.initialize(path);
    counts.set(path, 0);
  }
  for (const { path, parts, hash } of files.values()) {
    await archive.readVerified(path, parts, hash);
    counts.set(path, counts.get(path) + 1);
  }

  return {
    archiveCount: roots.size,
    verifiedFiles: files.size,
    targetsWithoutIndexedFiles: Array.from(counts).filter(([, count]) => count === 0).length,
  };
}
