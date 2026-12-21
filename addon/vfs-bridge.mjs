/* This Source Code Form is subject to the Mozilla Public License, v. 2.0. */
import { createArchiveAdapter } from './vfs-archive.mjs';
import { withProviderDeadlines } from './vfs-deadline.mjs';
import { isLegacyPath, legacyReferences } from './vfs-migration.mjs';
import * as journal from './vfs-journal.mjs';

const LOCAL = 'vfs:local';
const LOCAL_ENTRY = { path: '/.erechnungsmanager-safety', storageRef: null };
const MARKER = '.erechnungsmanager-vfs-v1';
const MAGIC = 'E-Rechnungsmanager VFS v1\n';
const ROOTS = 'erVfsRoots';
const PENDING = 'erVfsPendingRoots';
const SAFETY = 'erVfsLegacySafety';
const HISTORY = 'erVfsLegacyJournal';
const MAX_HISTORY_BYTES = 100 * 1024 * 1024;

function normalizeSelection(entry) {
  const path = entry?.path;
  if (typeof path !== 'string' || path === '/' || !path.startsWith('/') ||
      path.includes('\\') || path.includes('//') ||
      path.split('/').some(part => part === '.' || part === '..') || /[\x00-\x1f]/.test(path)) {
    throw new Error('Einen eigenen Archiv-Unterordner auswählen.');
  }

  const ref = entry.storageRef ?? null;
  if (ref && (typeof ref.providerId !== 'string' || !ref.providerId ||
              typeof ref.storageId !== 'string' || !ref.storageId)) {
    throw new Error('Ungültiger VFS-Anbieter.');
  }
  return {
    path: path.replace(/\/+$/, ''),
    storageRef: ref ? { providerId: ref.providerId, storageId: ref.storageId } : null,
  };
}

function sameStorage(a, b) {
  return a.storageRef?.providerId === b.storageRef?.providerId &&
    a.storageRef?.storageId === b.storageRef?.storageId;
}

function sameTarget(a, b) {
  return sameStorage(a, b) && a.path === b.path;
}

function overlaps(a, b) {
  return sameStorage(a, b) && (a.path === b.path ||
    a.path.startsWith(b.path + '/') || b.path.startsWith(a.path + '/'));
}

function child(entry, name) {
  return { ...entry, path: entry.path + '/' + name };
}

export function createBridge(vfs, storage, { timeoutMs } = {}) {
  const fs = withProviderDeadlines(vfs, timeoutMs);
  let lane = Promise.resolve();

  async function resolveRoot(id) {
    if (id === LOCAL) return LOCAL_ENTRY;
    const state = await storage.get([ROOTS, SAFETY]);
    if (state[SAFETY]?.includes(id)) return LOCAL_ENTRY;
    return Object.hasOwn(state[ROOTS] || {}, id) ? state[ROOTS][id] : undefined;
  }

  const archive = createArchiveAdapter(fs, resolveRoot, { marker: MARKER, magic: MAGIC });
  const legacyArchive = entry => createArchiveAdapter(fs, () => entry);

  async function localRoot() {
    const entries = await fs.list({ path: '/', storageRef: null });
    if (!entries.some(entry => entry.name === LOCAL_ENTRY.path.slice(1))) {
      await fs.addFolder(LOCAL_ENTRY);
    }
    await archive.initialize(LOCAL, { allowCreate: true });
    return LOCAL;
  }

  async function migrationState() {
    return storage.get(['config', 'index', 'pending', 'dismissed', 'processingState', ROOTS, PENDING, SAFETY, HISTORY]);
  }

  async function migrationInfo() {
    const state = await migrationState();
    const { archives, safety } = legacyReferences(state);
    return {
      archives: Array.from(archives, ([path, files]) => ({ path, files: files.size, bound: !!state[ROOTS]?.[path] })),
      safety: Array.from(safety, ([path, files]) => ({ path, files: files.size, bound: !!state[SAFETY]?.includes(path) })),
      journal: !!state[HISTORY]?.length,
    };
  }

  async function requireMigration() {
    const { archives, safety } = await migrationInfo();
    if (archives.some(item => !item.bound) || safety.some(item => !item.bound)) {
      throw new Error('Zuerst die bisherigen Archive und offenen Sicherheitskopien unter „Übernahme aus 1.0.4“ zuordnen.');
    }
    return true;
  }

  async function verifyLegacyFiles(entry, files) {
    const old = legacyArchive(entry);
    await old.initialize('legacy');
    for (const { parts, hash } of files.values()) await old.readVerified('legacy', parts, hash);
  }

  async function register(rawEntry, legacyId = '') {
    const entry = normalizeSelection(rawEntry);
    if (overlaps(entry, LOCAL_ENTRY)) {
      throw new Error('Interne Sicherheitsablage darf nicht als Ziel gewählt werden.');
    }

    const state = await migrationState();
    const roots = state[ROOTS] || {};
    const pending = state[PENDING] || {};
    if (legacyId && (!isLegacyPath(legacyId) || !state.processingState?.paused)) {
      throw new Error('Für die Übernahme muss die Verarbeitung pausiert sein.');
    }
    if (legacyId && state[SAFETY]?.includes(legacyId)) throw new Error('Dies ist ein Pfad der alten Sicherheitsablage.');

    for (const [id, root] of Object.entries(roots)) {
      if (sameTarget(entry, root) && (!legacyId || id === legacyId)) {
        await archive.health(id);
        return id;
      }
      if (id === legacyId || overlaps(entry, root)) throw new Error('Der Archivpfad ist bereits anderweitig zugeordnet.');
    }

    const files = legacyId ? legacyReferences(state).archives.get(legacyId) : null;
    if (legacyId && !files) throw new Error('Der bisherige Archivpfad ist nicht im Profil verzeichnet.');
    let id;
    let binding;
    for (const [candidateId, candidate] of Object.entries(pending)) {
      if (sameTarget(entry, candidate) && (legacyId ? candidateId === legacyId : !isLegacyPath(candidateId))) {
        id = candidateId;
        binding = candidate;
      } else if (candidateId === legacyId || overlaps(entry, candidate)) {
        throw new Error('Für diesen Archivpfad ist bereits eine andere Registrierung ausstehend.');
      }
    }
    await archive.checkCapabilities(entry.storageRef);
    if (files) await verifyLegacyFiles(entry, files);
    if (!binding) {
      if (!files && (await fs.list(entry)).length) {
        throw new Error('Für ein neues Archiv einen leeren Ordner auswählen.');
      }
      const token = crypto.randomUUID();
      id = legacyId || 'vfs:' + token + ' | ' + (entry.storageRef?.providerId || 'OPFS') + ':' + entry.path;
      binding = { ...entry, markerContent: MAGIC + token + '\n' };
      await storage.set({ [PENDING]: { ...pending, [id]: binding } });
    }

    // Persist the intent before adding the marker, so a failed final commit can be retried.
    if (files) {
      const children = await fs.list(entry);
      if (!children.some(file => file.name === MARKER)) {
        await fs.writeFile(child(entry, MARKER), new Blob([binding.markerContent]), { overwrite: false });
      }
    }
    await archive.initializeEntry(binding, { allowCreate: !files });
    const remaining = { ...pending };
    delete remaining[id];
    await storage.set({ [ROOTS]: { ...roots, [id]: binding }, [PENDING]: remaining });
    return id;
  }

  async function importSafety(rawEntry, legacyId = '') {
    const state = await migrationState();
    if (!state.processingState?.paused) throw new Error('Verarbeitung zuerst pausieren.');
    const entry = normalizeSelection(rawEntry);
    if (entry.path.split('/').at(-1) !== 'erechnungsmanager-local' || !entry.storageRef) {
      throw new Error('Den bisherigen Profilordner „erechnungsmanager-local“ über einen lokalen Anbieter auswählen.');
    }
    const files = legacyId ? legacyReferences(state).safety.get(legacyId) : new Map();
    if (!files) throw new Error('Die bisherige Sicherheitsablage wurde nicht gefunden.');
    const old = legacyArchive(entry);
    await old.initialize('legacy');
    await localRoot();
    for (const { parts, hash } of files.values()) {
      const data = await old.readVerified('legacy', parts, hash);
      await archive.save(LOCAL, parts, data);
      await archive.readVerified(LOCAL, parts, hash);
    }

    // The historical journal is kept separately from the active, rotating journal.
    const entries = await fs.list(entry);
    const history = [];
    for (const name of ['journal.previous.jsonl', 'journal.jsonl']) {
      if (!entries.some(item => item.name === name && item.kind === 'file')) continue;
      if (state[HISTORY]?.includes(name)) {
        history.push(name);
        continue;
      }
      const file = await fs.readFile(child(entry, name));
      if (file.size > MAX_HISTORY_BYTES) throw new Error('Bisheriges Journal über 100 MiB. Alte Datei bleibt im Profil erhalten.');
      const destination = child(LOCAL_ENTRY, name);
      if (!(await fs.list(LOCAL_ENTRY)).some(item => item.name === name)) {
        await fs.writeFile(destination, file, { overwrite: false });
      }
      const copy = await fs.readFile(destination);
      const sourceHash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const copyHash = await crypto.subtle.digest('SHA-256', await copy.arrayBuffer());
      if (String(new Uint8Array(sourceHash)) !== String(new Uint8Array(copyHash))) {
        throw new Error('Prüfsumme des übernommenen Journals stimmt nicht.');
      }
      history.push(name);
    }
    const safety = new Set(state[SAFETY] || []);
    if (legacyId) safety.add(legacyId);
    await storage.set({ [SAFETY]: [...safety], [HISTORY]: [...new Set([...(state[HISTORY] || []), ...history])] });
    return { files: files.size, journal: history.length };
  }

  async function readLog() {
    const current = await journal.readLog();
    const state = await storage.get(HISTORY);
    const history = [];
    for (const name of state[HISTORY] || []) history.push(await (await fs.readFile(child(LOCAL_ENTRY, name))).text());
    return history.join('') + current;
  }

  async function clearLog() {
    await journal.clearLog();
    const state = await storage.get(HISTORY);
    // These are private copies; the 1.0.4 files remain intact.
    for (const name of state[HISTORY] || []) await fs.deleteFile(child(LOCAL_ENTRY, name));
    await storage.set({ [HISTORY]: [] });
    return true;
  }

  async function providers() {
    const entries = await vfs.fetchProviderConnections();
    return { opfs: true, external: entries.map(provider => ({ name: provider.name, connections: provider.connections?.length || 0 })) };
  }

  async function diagnose(id) {
    const out = [];
    async function step(name, fn) {
      try {
        const value = await fn();
        out.push({ name, ok: true, value: value ?? null });
        return value;
      } catch (error) {
        out.push({ name, ok: false, error: error.message, code: error.code ?? null });
        return null;
      }
    }
    await step('Verfügbare VFS-Anbieter', providers);
    const local = await step('Lokale VFS-Sicherheitsablage', localRoot);
    if (local) {
      const result = await step('Lokale Schreib-/Dublettenprobe', () => archive.probe(local));
      if (result) out.push(...result.steps);
    }
    if (id && id !== LOCAL) {
      const result = await step('VFS-Ziel-Schreibprobe', () => archive.probe(id));
      if (result) out.push(...result.steps);
    }
    return JSON.stringify(out);
  }

  const methods = {
    initialize: archive.initialize, health: archive.health, save: archive.save,
    readVerified: archive.readVerified, copyVerified: archive.copyVerified, auditDirectory: archive.auditDirectory,
    localRoot, register, importSafety, diagnostics: diagnose, clearLog,
    writeProbe: async id => JSON.stringify(await archive.probe(id)),
  };

  const independent = {
    appendLog: journal.appendLog, readLog, providers, migrationInfo, requireMigration,
    bridgeInfo: () => ({ backend: 'Thunderbird VFS Toolkit 1.3, Beispielclient 1.3.4' }),
  };

  return {
    async call(operation, ...args) {
      if (Object.hasOwn(independent, operation)) return independent[operation](...args);
      if (!Object.hasOwn(methods, operation)) throw new Error('Unbekannte VFS-Operation: ' + operation);
      const result = lane.then(async () => {
        try {
          return await methods[operation](...args);
        } catch (error) {
          const message = String(error.message || error);
          const code = error.code ? ' [' + error.code + ']' : '';
          const prefix = ['save', 'readVerified', 'copyVerified', 'auditDirectory', 'health', 'initialize', 'writeProbe'].includes(operation) &&
            !/Prüfsumme|Dateikonflikt|Ungültig|Archivmarker|Speicherplatz/i.test(message) ? 'Archivordner nicht erreichbar / ' : '';
          throw new Error(prefix + 'Dateisystem VFS / ' + operation + ': ' + message + code, { cause: error });
        }
      });
      lane = result.catch(() => {});
      return result;
    },
  };
}
