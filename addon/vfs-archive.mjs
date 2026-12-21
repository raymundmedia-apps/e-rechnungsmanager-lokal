/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */

const DEFAULT_MARKER = '.erechnungsmanager-v1';
const DEFAULT_MAGIC = 'E-Rechnungsmanager Lokal v1\n';
const MAX_BYTES = 64 * 1024 * 1024;

async function sha256(data) {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function encode(data) {
  let binary = '';
  for (let offset = 0; offset < data.length; offset += 16384) {
    binary += String.fromCharCode(...data.subarray(offset, offset + 16384));
  }
  return btoa(binary);
}

function decode(value) {
  if (typeof value !== 'string' || value.length > Math.ceil(MAX_BYTES / 3) * 4) {
    throw new Error('Datei zu groß oder ungültig');
  }
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

function checkParts(parts, allowEmpty = false) {
  const invalid = part => typeof part !== 'string' || !part || part.length > 220 ||
    part === '.' || part === '..' || /[\\/:*?"<>|\x00-\x1f]/.test(part) || /[. ]$/.test(part);
  if (!Array.isArray(parts) || (!allowEmpty && !parts.length) || parts.length > 8 || parts.some(invalid)) {
    throw new Error('Ungültiger Dateipfad');
  }
}

function normalize(entry) {
  if (typeof entry?.path !== 'string' || !entry.path.startsWith('/') ||
      entry.path.includes('\\') || entry.path.includes('//') ||
      entry.path.split('/').some(part => part === '.' || part === '..')) {
    throw new Error('Ungültiger VFS-Zielpfad');
  }
  const ref = entry.storageRef;
  if (ref !== null && (typeof ref?.providerId !== 'string' || !ref.providerId ||
                       typeof ref.storageId !== 'string' || !ref.storageId)) {
    throw new Error('Ungültige VFS-Speicherverbindung');
  }
  return { ...entry, path: entry.path.replace(/\/+$/, '') || '/' };
}

function join(root, parts) {
  checkParts(parts, true);
  const base = root.path === '/' ? '' : root.path;
  return { path: (base + (parts.length ? '/' + parts.join('/') : '')) || '/', storageRef: root.storageRef };
}

function notFound(error) {
  return error?.name === 'NotFoundError' || ['E:NOENT', 'E:NOT_FOUND', 'E:NOTFOUND'].includes(error?.code) ||
    /^E:(?:NOENT|NOT_FOUND)\b/.test(String(error?.message || error));
}

function sameStorage(a, b) {
  return a?.providerId === b?.providerId && a?.storageId === b?.storageId;
}

export function createArchiveAdapter(vfs, resolveRoot, { marker = DEFAULT_MARKER, magic = DEFAULT_MAGIC } = {}) {
  async function root(id) {
    const entry = await resolveRoot(id);
    if (!entry) throw new Error('Archivordner nicht erreichbar: Keine ausdrücklich geprüfte VFS-Zuordnung für ' + id);
    return normalize(entry);
  }

  async function check(entry) {
    let file;
    try {
      file = await vfs.readFile(join(entry, [marker]));
    } catch (error) {
      if (notFound(error)) throw new Error('Archivmarker fehlt; Ziel und Verbindung prüfen.', { cause: error });
      throw error;
    }
    const expected = entry.markerContent ?? magic;
    if (file.size !== new TextEncoder().encode(expected).length || await file.text() !== expected) {
      throw new Error('Archivmarker ungültig; falsches Archiv.');
    }
  }

  async function existing(entry, parts) {
    try {
      const siblings = await vfs.list(join(entry, parts.slice(0, -1)));
      return siblings.find(file => file.name === parts.at(-1)) || null;
    } catch (error) {
      if (notFound(error)) return null;
      throw error;
    }
  }

  async function verify(entry, parts, hash) {
    const file = await vfs.readFile(join(entry, parts));
    if (file.size > MAX_BYTES) throw new Error('Datei über 64 MiB');
    const data = new Uint8Array(await file.arrayBuffer());
    if (await sha256(data) !== hash) throw new Error('Prüfsumme stimmt nicht: Datei verändert');
    return data;
  }

  async function saveRaw(entry, parts, data) {
    checkParts(parts);
    if (data.length > MAX_BYTES) throw new Error('Datei über 64 MiB');
    await check(entry);
    const hash = await sha256(data);
    const dest = join(entry, parts);
    const old = await existing(entry, parts);
    if (old) {
      if (old.kind !== 'file') throw new Error('Dateikonflikt: Ziel ist kein Dateieintrag');
      await verify(entry, parts, hash);
      return 'duplicate';
    }

    const tempParts = [...parts.slice(0, -1), '.tmp-er-' + crypto.randomUUID()];
    const temp = join(entry, tempParts);
    let cleanup = false;
    try {
      await vfs.writeFile(temp, new Blob([data]), { overwrite: false });
      cleanup = true;
      await verify(entry, tempParts, hash);
      await check(entry);
      await vfs.moveFile(temp, dest, { overwrite: false });
      cleanup = false;
      await verify(entry, parts, hash);
      return 'saved';
    } catch (error) {
      if (error.code === 'VFS_PROVIDER_TIMEOUT') {
        // A remote write or move can complete after a local timeout. A later
        // retry checks the final file, and this attempt issues no more writes.
        cleanup = false;
        throw error;
      }
      let found;
      try {
        found = await existing(entry, parts);
      } catch {
        throw error;
      }
      if (found?.kind !== 'file') throw error;
      await check(entry);
      await verify(entry, parts, hash);
      return 'duplicate';
    } finally {
      if (cleanup) {
        try {
          await check(entry);
          await vfs.deleteFile(temp);
        } catch (error) {
          console.warn('Eigene temporäre Datei konnte nicht entfernt werden', String(error));
        }
      }
    }
  }

  async function initializeEntry(rawEntry, { allowCreate = false } = {}) {
    const entry = normalize(rawEntry);
    if (allowCreate) {
      const children = await vfs.list(entry);
      if (!children.some(file => file.name === marker)) {
        if (children.length) throw new Error('Archivmarker fehlt; vorhandenes Verzeichnis wird nicht initialisiert.');
        await vfs.writeFile(join(entry, [marker]), new Blob([entry.markerContent ?? magic]), { overwrite: false });
      }
    }
    await check(entry);
    return true;
  }

  async function checkCapabilities(storageRef) {
    const caps = await vfs.getCapabilities(storageRef);
    if (!caps?.file?.read || !caps.file.add || !caps.file.modify || !caps.file.delete ||
        !caps?.folder?.read || !caps.folder.add) {
      throw new Error('VFS-Anbieter ohne benötigte Lese-/Schreibrechte');
    }
  }

  const api = {
    initializeEntry,
    checkCapabilities,
    async initialize(id, options) {
      return initializeEntry(await root(id), options);
    },
    async health(id) {
      const entry = await root(id);
      await checkCapabilities(entry.storageRef);
      await check(entry);
      let free = null;
      try {
        const { usage, quota } = await vfs.getStorageUsage(entry.storageRef);
        if (Number.isFinite(quota) && Number.isFinite(usage)) free = Math.max(0, quota - usage);
      } catch (error) {
        if (error.code === 'VFS_PROVIDER_TIMEOUT') throw error;
        // Some providers cannot report their storage capacity.
      }
      return { free };
    },
    async save(id, parts, base64) {
      return saveRaw(await root(id), parts, decode(base64));
    },
    async readVerified(id, parts, hash) {
      checkParts(parts);
      const entry = await root(id);
      await check(entry);
      return encode(await verify(entry, parts, hash));
    },
    async copyVerified(id, parts, dest, destParts, hash) {
      const data = decode(await api.readVerified(id, parts, hash));
      return saveRaw(await root(dest), destParts, data);
    },
    async auditDirectory(id, parts, offset = 0) {
      checkParts(parts, true);
      if (!Number.isInteger(offset) || offset < 0) throw new Error('Ungültiger Prüfindex');
      const entry = await root(id);
      await check(entry);
      const children = (await vfs.list(join(entry, parts))).sort((a, b) => a.name.localeCompare(b.name));
      const files = [], dirs = [], issues = [];
      for (const child of children.slice(offset, offset + 25)) {
        const name = child.name;
        if (typeof name !== 'string' || name.startsWith('.') ||
            ['_Funktionstest', 'Lesekopien', 'Sicherheitsablage'].includes(name)) continue;
        try {
          const sub = [...parts, name];
          const expected = join(entry, sub);
          if (child.path !== expected.path || !sameStorage(child.storageRef, entry.storageRef)) {
            throw new Error('Provider meldet fremden Pfad');
          }
          if (child.kind === 'directory') {
            if (parts.length < 7) dirs.push(sub);
            else issues.push(expected.path + ': Verzeichnistiefe überschritten');
            continue;
          }
          if (child.kind !== 'file' || !/\.(xml|pdf|eml)$/i.test(name)) continue;
          if (!Number.isFinite(child.size) || child.size > MAX_BYTES) {
            throw new Error('Dateigröße nicht sicher prüfbar');
          }
          const file = await vfs.readFile(expected);
          if (file.size !== child.size || file.size > MAX_BYTES) throw new Error('Dateigröße geändert');
          files.push({ path: id + '/' + sub.join('/'), hash: await sha256(await file.arrayBuffer()) });
        } catch (error) {
          if (error.code === 'VFS_PROVIDER_TIMEOUT') throw error;
          issues.push(name + ': ' + error.message);
        }
      }
      return JSON.stringify({ files, dirs, issues, next: offset + 25 < children.length ? offset + 25 : null });
    },
    async probe(id) {
      const steps = [];
      async function step(name, fn) {
        try {
          const value = await fn();
          steps.push({ name, ok: true, value: value ?? null });
          return true;
        } catch (error) {
          steps.push({ name, ok: false, error: error.message });
          return false;
        }
      }

      const data = new TextEncoder().encode('E-Rechnungsmanager VFS Test ' + crypto.randomUUID());
      const date = new Date();
      const parts = ['_Funktionstest', String(date.getFullYear()), String(date.getMonth() + 1).padStart(2, '0'),
        crypto.randomUUID() + '.txt'];
      const hash = await sha256(data);
      const base64 = encode(data);
      await step('Archivmarker und Anbieter', () => api.health(id)) &&
        await step('Datei in Jahres- und Monatsordner schreiben', () => api.save(id, parts, base64)) &&
        await step('SHA-256 Rücklesen', () => api.readVerified(id, parts, hash)) &&
        await step('Dublettenprüfung', async () => {
          if (await api.save(id, parts, base64) !== 'duplicate') throw new Error('Dublettenprüfung fehlgeschlagen');
          return true;
        }) &&
        await step('Bestehende Datei vor abweichendem Inhalt schützen', async () => {
          try {
            await api.save(id, parts, encode(new Uint8Array([0])));
          } catch (error) {
            if (!/Prüfsumme stimmt nicht/.test(error.message)) throw error;
            await api.readVerified(id, parts, hash);
            return true;
          }
          throw new Error('Dateikonflikt wurde nicht erkannt');
        });
      return { root: id, path: parts.join('/'), sha256: hash, success: steps.length === 5 && steps.every(step => step.ok), steps };
    },
  };
  return api;
}
