/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Blob, File } from 'node:buffer';
import { DecompressionStream } from 'node:stream/web';

const tests = [];
const equalData = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(expected)));
const test = (name, execute) => tests.push({ name, execute });
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const source = fileURLToPath(new URL('../addon', import.meta.url));
const { createBridge } = await import(pathToFileURL(resolve(source, 'vfs-bridge.mjs')));
const migration = await import(new URL('../migration/verify-legacy-state.mjs', import.meta.url));
const manifest = JSON.parse(await readFile(resolve(source, 'manifest.json'), 'utf8'));
const marker = '.erechnungsmanager-vfs-v1';
const magic = 'E-Rechnungsmanager VFS v1\n';
const provider = { providerId: 'synthetic@invalid', storageId: 'archive-test' };
const raw = Buffer.from('only synthetic bytes');
const value = raw.toString('base64');
const other = Buffer.from('different').toString('base64');
const hash = Buffer.from(await crypto.subtle.digest('SHA-256', raw)).toString('hex');

function events() {
  const listeners = [];
  return {
    addListener(listener) { listeners.push(listener); },
    emit(...args) { return listeners.map(listener => listener(...args)); },
  };
}

class MemoryDirectory {
  kind = 'directory';
  children = new Map();

  entry(name, kind, create) {
    if (!this.children.has(name) && create) {
      this.children.set(name, kind === 'directory' ? new MemoryDirectory() : new MemoryFile(name));
    }
    const item = this.children.get(name);
    if (!item) throw Object.assign(new Error(name), { name: 'NotFoundError' });
    if (item.kind !== kind) throw Object.assign(new Error(name), { name: 'TypeMismatchError' });
    return item;
  }

  async getFileHandle(name, { create = false } = {}) { return this.entry(name, 'file', create); }
  async getDirectoryHandle(name, { create = false } = {}) { return this.entry(name, 'directory', create); }
  async removeEntry(name) {
    if (!this.children.delete(name)) throw Object.assign(new Error(name), { name: 'NotFoundError' });
  }
  async *[Symbol.asyncIterator]() { yield* this.children; }
}

class MemoryFile {
  kind = 'file';
  bytes = new Blob();

  constructor(name) { this.name = name; }
  async getFile() { return new File([this.bytes], this.name); }
  async createWritable() {
    let data;
    return {
      write: async input => { data = new Blob([input]); },
      abort: async () => {},
      close: async () => { this.bytes = data; },
    };
  }
}

function memoryStorage(data = {}) {
  return {
    async get(keys) {
      if (typeof keys === 'object' && !Array.isArray(keys)) {
        return structuredClone({ ...keys, ...data });
      }
      return Object.fromEntries([keys].flat().map(key => [key, structuredClone(data[key])]));
    },
    async set(update) { Object.assign(data, structuredClone(update)); },
  };
}

function entry(path, storageRef = null) {
  return { path, storageRef };
}

const localStore = new MemoryDirectory();
const onMessage = events();
const messageExternal = events();
const externalStorage = new MemoryDirectory();
let externalHook;
let aborted;
const caps = {
  file: { read: true, add: true, modify: true, delete: true },
  folder: { read: true, add: true, modify: true, delete: true },
};

globalThis.File ??= File;
globalThis.Blob ??= Blob;
globalThis.DOMException ??= class extends Error {
  constructor(message, name) { super(message); this.name = name; }
};
if (!globalThis.navigator) Object.defineProperty(globalThis, 'navigator', { value: {} });
Object.defineProperty(globalThis.navigator, 'storage', {
  value: {
    getDirectory: async () => localStore,
    estimate: async () => ({ usage: 1024, quota: 8192 }),
  },
});
globalThis.window = {};
const browserSession = memoryStorage();
globalThis.browser = {
  extension: { getBackgroundPage: () => globalThis.window },
  storage: { session: browserSession },
  management: {
    getAll: async () => [{ enabled: true, id: provider.providerId }],
    onInstalled: events(), onEnabled: events(), onDisabled: events(), onUninstalled: events(),
  },
  runtime: {
    id: 'synthetic-client@invalid',
    onMessage,
    onMessageExternal: messageExternal,
    async sendMessage(id, msg) {
      if (id === provider.providerId && msg.type === 'vfs-toolkit-discover') {
        return { API_VERSION: '1.3', name: 'Simulierter Anbieter', connections: [{
          storageId: provider.storageId, name: 'Test', capabilities: caps,
        }] };
      }
      return undefined;
    },
    connect() {
      const replies = events();
      return {
        onMessage: replies,
        onDisconnect: events(),
        postMessage(request) {
          if (request.cmd === 'cancel') {
            aborted = request.canceledRequestId;
            return;
          }
          Promise.resolve(externalHook ? externalHook(request) : handleRemote(request)).then(
            result => replies.emit({ requestId: request.requestId, ok: true, result }),
            error => replies.emit({ requestId: request.requestId, ok: false, error: error.message, errorCode: error.code }),
          );
        },
      };
    },
  },
};

async function remoteDirectory(path) {
  let current = externalStorage;
  for (const part of path.split('/').filter(Boolean)) current = await current.getDirectoryHandle(part);
  return current;
}

async function handleRemote(request) {
  if (request.cmd === 'list') {
    const result = [];
    for await (const [name, handle] of await remoteDirectory(request.path)) {
      result.push({ name, kind: handle.kind, path: request.path.replace(/\/$/, '') + '/' + name });
    }
    return result;
  }
  if (request.cmd === 'storageUsage') return { usage: null, quota: null };
  assert.fail('Unexpected provider operation ' + request.cmd);
}

const vfs = await import(pathToFileURL(resolve(source, 'vendor/vfs-client/vfs-client.mjs')));
vfs.init({ enableExternalProviders: true, configStorageKey: 'test-vfs-connections' });

test('Paket verwendet die Produktiv-ID ohne Experiment- und Hostberechtigungen', () => {
  assert.equal(manifest.version, '1.1.2');
  assert.equal(manifest.browser_specific_settings.gecko.id, 'erechnungsmanager-lokal@local.invalid');
  assert.equal(manifest.experiment_apis, undefined);
  assert.ok(manifest.permissions.includes('compose.send'));
  assert.ok(!manifest.permissions.some(permission => permission === '<all_urls>' || permission.includes('://')));
});

test('Offizielles Toolkit erkennt OPFS und einen simulierten externen Anbieter', async () => {
  await browserSession.set({});
  // Discovery tasks run independently after vfs.init().
  await new Promise(resolve => setImmediate(resolve));
  const info = await createBridge(vfs, memoryStorage()).call('providers');
  equalData(info, { opfs: true, external: [{ name: 'Simulierter Anbieter', connections: 1 }] });
});

test('OPFS mit emulierten Handles: Sicherung, Jahr/Monat, Datenintegrität, Konflikt, Kopie und Audit', async () => {
  const storage = memoryStorage();
  const bridge = createBridge(vfs, storage);
  await vfs.addFolder(entry('/Testarchiv'));
  const id = await bridge.call('register', entry('/Testarchiv'));
  const safetyId = await bridge.call('localRoot');
  const parts = ['2026', '12', 'rechnung.xml'];
  assert.equal(await bridge.call('save', safetyId, parts, value), 'saved');
  assert.equal(await bridge.call('copyVerified', safetyId, parts, id, parts, hash), 'saved');
  assert.equal(await bridge.call('save', id, parts, value), 'duplicate');
  await assert.rejects(bridge.call('save', id, parts, other), /Prüfsumme stimmt nicht/);
  assert.equal(await bridge.call('readVerified', id, parts, hash), value);

  const rootAudit = JSON.parse(await bridge.call('auditDirectory', id, []));
  equalData(rootAudit.dirs, [['2026']]);
  const audit = JSON.parse(await bridge.call('auditDirectory', id, ['2026', '12']));
  equalData(audit.files, [{ path: id + '/2026/12/rechnung.xml', hash }]);
  const probe = JSON.parse(await bridge.call('writeProbe', id));
  assert.equal(probe.success, true);
  assert.equal(probe.steps.length, 5);
  await assert.rejects(bridge.call('register', entry('/Testarchiv/2026')), /bereits anderweitig/);

  const freshBackground = createBridge(vfs, storage);
  assert.equal(await freshBackground.call('register', entry('/Testarchiv')), id);
  assert.equal(await freshBackground.call('readVerified', id, parts, hash), value);

  await vfs.writeFile(entry('/Testarchiv/2026/12/rechnung.xml'), new Blob(['changed']), { overwrite: true });
  await assert.rejects(freshBackground.call('readVerified', id, parts, hash), /Prüfsumme/);
});

test('Fremdes oder nicht verfügbares Archiv wird abgelehnt, Marker werden nicht ersetzt', async () => {
  const bridge = createBridge(vfs, memoryStorage());
  await vfs.addFolder(entry('/Andere-Daten'));
  await vfs.writeFile(entry('/Andere-Daten/vorhanden.pdf'), new Blob(['existing']));
  await assert.rejects(bridge.call('register', entry('/Andere-Daten')), /leeren Ordner/);
  equalData((await vfs.list(entry('/Andere-Daten'))).map(file => file.name), ['vorhanden.pdf']);

  await vfs.addFolder(entry('/Archiv-a'));
  await vfs.addFolder(entry('/Archiv-b'));
  const id = await bridge.call('register', entry('/Archiv-a'));
  await bridge.call('register', entry('/Archiv-b'));
  const wrong = await vfs.readFile(entry('/Archiv-b/' + marker));
  await vfs.writeFile(entry('/Archiv-a/' + marker), wrong, { overwrite: true });
  await assert.rejects(bridge.call('save', id, ['2026', '12', 'rechnung.xml'], value), /Archivmarker ungültig/);
  await assert.rejects(bridge.call('save', 'vfs:missing', ['rechnung.xml'], value), /Keine ausdrücklich geprüfte/);
  assert.equal((await vfs.list(entry('/Archiv-a'))).length, 1);
});

test('Registrierung wird nach Fehler zwischen Markerschreiben und Speichern derselben Bindung wiederaufgenommen', async () => {
  await vfs.addFolder(entry('/Unterbrochene-Registrierung'));
  const persistent = memoryStorage();
  let first = true;
  const failStorage = {
    get: persistent.get,
    async set(update) {
      if (update.erVfsRoots && first) {
        first = false;
        throw new Error('Simulierter Abbruch vor Speicherung der Bindung');
      }
      await persistent.set(update);
    },
  };
  const target = entry('/Unterbrochene-Registrierung');
  await assert.rejects(createBridge(vfs, failStorage).call('register', target), /Simulierter Abbruch/);
  const pending = (await persistent.get('erVfsPendingRoots')).erVfsPendingRoots;
  assert.equal(Object.keys(pending).length, 1);
  const restoredId = await createBridge(vfs, persistent).call('register', target);
  assert.equal(restoredId, Object.keys(pending)[0]);
  equalData((await persistent.get('erVfsPendingRoots')).erVfsPendingRoots, {});
});

test('Anbieter-Zeitüberschreitung bricht ab, lokale Metadaten bleiben verfügbar und der Anbieter ist erneut nutzbar', async () => {
  const remote = entry('/remote', provider);
  const root = await externalStorage.getDirectoryHandle('remote', { create: true });
  const file = await root.getFileHandle(marker, { create: true });
  const writer = await file.createWritable();
  await writer.write(magic);
  await writer.close();
  const storage = memoryStorage({ erVfsRoots: { 'vfs:remote': remote } });
  const bridge = createBridge(vfs, storage, { timeoutMs: 35 });
  externalHook = () => new Promise(() => {});
  const attempt = bridge.call('health', 'vfs:remote');
  assert.match((await bridge.call('bridgeInfo')).backend, /Thunderbird VFS Toolkit/);
  await assert.rejects(attempt, /VFS_PROVIDER_TIMEOUT/);
  assert.equal(typeof aborted, 'string');
  assert.equal(await bridge.call('localRoot'), 'vfs:local');

  // For provider recovery, emulate the same protocol and real VFS File conversion.
  externalHook = async request => {
    if (request.cmd === 'readFile') return await file.getFile();
    return handleRemote(request);
  };
  equalData(await bridge.call('health', 'vfs:remote'), { free: null });
  externalHook = undefined;
});

test('Exportnamen nutzen Manifest-Version und lokale Uhrzeit einschließlich Sekunden', async () => {
  const safetyJs = await readFile(resolve(source, 'safety.js'), 'utf8');
  const context = vm.createContext({ messenger: { runtime: { getManifest: () => manifest } } });
  const result = vm.runInContext(safetyJs + '\nSafety.exportName("E-Rechnungsmanager-Diagnosepaket.zip", new Date(2026, 11, 10, 3, 4, 5));', context);
  assert.equal(result, `E-Rechnungsmanager-Diagnosepaket_${manifest.version}_2026-12-10_03-04-05.zip`);
});

// Use Python's XML parser as a fixture adapter for the DOM subset used by
// invoice.js. This exercises invoice processing with mocks, outside Thunderbird.
const xmlReader = [
  'import json, sys, xml.etree.ElementTree as ET',
  'def node(n):',
  "    namespace, name = n.tag[1:].split('}', 1) if n.tag.startswith('{') else ('', n.tag)",
  "    return {'localName': name, 'namespaceURI': namespace, 'textContent': ''.join(n.itertext()), 'children': [node(c) for c in n]}",
  'print(json.dumps(node(ET.fromstring(sys.stdin.read()))))',
].join('\n');

class FixtureDomParser {
  parseFromString(contents) {
    const process = spawnSync('python3', ['-c', xmlReader], { input: contents, encoding: 'utf8' });
    if (process.status !== 0) return { documentElement: { localName: 'parsererror' } };
    const documentElement = JSON.parse(process.stdout);
    documentElement.getElementsByTagNameNS = () => [];
    return { documentElement };
  }
}

test('Manueller und automatischer Eingang, Wiederaufnahme, Dubletten sowie Steuerberater-Entwurf ohne Versand', async () => {
  const store = memoryStorage();
  const bridge = createBridge(vfs, store);
  await vfs.addFolder(entry('/Mailarchiv'));
  const archiveId = await bridge.call('register', entry('/Mailarchiv'));
  const folder = { id: 'fixture-folder', accountId: 'fixture-account', name: 'Eingangsrechnungen' };
  const otherFolder = { id: 'other-folder', accountId: 'fixture-account', name: 'Papierkorb', specialUse: ['trash'] };
  const filenames = ['xrechnung.xml', 'zugferd.pdf', 'gewoehnliche-rechnung.pdf', 'pruefbeleg.xml'];
  const fixtures = await Promise.all(filenames.map(name => readFile(new URL('fixtures/' + name, import.meta.url))));
  const eml = await readFile(new URL('fixtures/ER-VFS-TEST_Rechnungsarten.eml', import.meta.url));
  const message = {
    id: 1, headerMessageId: 'er-vfs-test-1@example.invalid', folder, size: eml.length,
    date: new Date('2026-12-09T11:00:00Z'), subject: 'ER-VFS-TEST synthetische Belege', author: 'sender@example.invalid',
  };
  const calls = [];
  const journal = [];
  let offline = true;

  await store.set({
    config: {
      enabled: true,
      pdf: true,
      reading: true,
      accounts: { 'fixture-account': { label: 'Lokale Ordner', path: archiveId, sourceFolderIds: [folder.id] } },
    },
  });

  async function start() {
    const backgroundMessages = events();
    const arrivals = events();
    const composeCalls = [];
    const background = vm.createContext({
      console, crypto, TextDecoder, TextEncoder, Blob, File, Uint8Array, atob, btoa,
      DecompressionStream, DOMParser: FixtureDomParser, setTimeout,
      ArchiveIO: {
        async call(operation, ...args) {
          if (operation === 'appendLog') return void journal.push(JSON.parse(args[0]));
          if (offline && operation === 'save' && args[0] === archiveId) {
            throw new Error('Archivordner nicht erreichbar / Dateisystem VFS / simulierte Unterbrechung');
          }
          return bridge.call(operation, ...args);
        },
      },
      messenger: {
        runtime: { getManifest: () => manifest, onMessage: backgroundMessages },
        storage: { local: store },
        messages: {
          onNewMailReceived: arrivals,
          tags: { list: async () => [], create: async () => {} },
          async get() { return { ...message, tags: [] }; },
          async update() {},
          async query(query) {
            calls.push(query.folderId);
            assert.equal(query.folderId, folder.id);
            return { messages: [message] };
          },
          async listAttachments(id) {
            assert.equal(id, message.id);
            return filenames.map((name, index) => ({
              type: 'normal', partName: String(index), name, size: fixtures[index].length,
              contentType: name.endsWith('.pdf') ? 'application/pdf' : 'application/xml',
            }));
          },
          async getAttachmentFile(id, partName) {
            assert.equal(id, message.id);
            const index = Number(partName);
            return new File([fixtures[index]], filenames[index]);
          },
          async getRaw(id) {
            assert.equal(id, message.id);
            return new File([eml], 'original.eml');
          },
        },
        accounts: { list: async () => [{ id: folder.accountId, type: 'none', identities: [{ id: 'fixture-identity' }], folders: [folder, otherFolder] }] },
        folders: { get: async id => id === folder.id ? folder : otherFolder },
        compose: {
          async beginNew(options) { composeCalls.push(options); return { id: 33 }; },
          async addAttachment(id, options) { composeCalls.push(options.file); },
          async saveMessage(id, options) { composeCalls.push(options.mode); },
          async sendMessage() { assert.fail('Ein echter Versand ist im Test unzulässig'); },
        },
        menus: { create() {}, onClicked: events() },
        alarms: { create() {}, onAlarm: events() },
        browserAction: { setBadgeText() {}, setBadgeBackgroundColor() {} },
      },
    });
    for (const filename of ['invoice.js', 'reading.js', 'safety.js', 'background.js', 'advisor.js']) {
      vm.runInContext(await readFile(resolve(source, filename), 'utf8'), background, { filename });
    }
    const send = request => backgroundMessages.emit(request).find(result => result !== undefined);
    send.arrive = async (target, item) => {
      arrivals.emit(target, { messages: [item] });
      await vm.runInContext('queue', background);
    };
    send.composeCalls = composeCalls;
    assert.equal((await send({ type: 'progress' })).paused, true);
    return send;
  }

  const first = await start();
  await assert.rejects(first({ type: 'resumeScan' }), /Kein unterbrochener Scan/);
  assert.equal((await first({ type: 'progress' })).paused, true);
  await first({ type: 'control', action: 'resume' });
  const rejected = await first({ type: 'scan', folderId: otherFolder.id });
  assert.equal(rejected.failures, 1);
  equalData(calls, []);

  const interrupted = await first({ type: 'scan', folderId: folder.id });
  assert.equal(interrupted.waiting, 1);
  const stored = await store.get(['pending', 'processingState']);
  assert.equal(stored.processingState.interrupted, true);
  assert.ok(stored.processingState.request.jobId);
  const pending = Object.values(stored.pending)[0];
  assert.equal(pending.bundle.records.length, 4);
  assert.equal(await bridge.call('readVerified', pending.bundle.root, pending.bundle.emlParts, pending.bundle.mh), eml.toString('base64'));

  offline = false;
  const resumed = await start();
  assert.equal((await resumed({ type: 'progress' })).resumeAvailable, true);
  const completion = await resumed({ type: 'resumeScan' });
  assert.equal(completion.failures, 0);
  assert.equal(completion.review, 1);
  const after = await store.get(['pending', 'index', 'config']);
  equalData(after.pending, {});
  assert.equal(after.config.accounts[folder.accountId].path, archiveId);
  assert.equal(after.index.length, 4);
  const ordinary = after.index.find(row => row.meta.type === 'PDF ungeprüft');
  assert.ok(ordinary);
  assert.equal(await bridge.call('readVerified', ordinary.root, ordinary.parts, ordinary.hash), fixtures[2].toString('base64'));
  const xInvoice = after.index.find(row => row.meta.id === 'TEST-X-01');
  equalData(xInvoice.parts.slice(0, 2), ['2026', '12']);
  const zInvoice = after.index.find(row => row.meta.id === 'TEST-Z-01');
  assert.equal(zInvoice.meta.kind, 'CII');
  assert.equal(await bridge.call('readVerified', zInvoice.root, zInvoice.parts, zInvoice.hash), fixtures[1].toString('base64'));
  for (const row of after.index) {
    const [original] = row.emails;
    assert.equal(await bridge.call('readVerified', row.root, original.parts, original.hash), eml.toString('base64'));
  }
  const archiveFiles = await vfs.list(entry('/Mailarchiv/2026/12/Lesekopien'));
  assert.ok(archiveFiles.some(file => file.name.endsWith('.pdf')));
  const reports = await vfs.list(entry('/Mailarchiv/_Prüfung_erforderlich/2026/12'));
  assert.ok(reports.some(file => file.name.endsWith('_Pruefung.txt')));
  await resumed({ type: 'scan', folderId: folder.id });
  assert.equal((await store.get('index')).index.length, 4);
  assert.ok(journal.some(line => line.level === 'Duplikat'));
  assert.ok(journal.some(line => line.level === 'Fehler'));
  assert.ok(journal.every(line => line.version === manifest.version));

  const config = (await store.get('config')).config;
  config.accounts[folder.accountId].advisor = {
    enabled: true, to: 'advisor@example.invalid', identity: 'fixture-identity', mode: 'manual', csv: true,
  };
  await store.set({ config });
  const preview = await resumed({ type: 'advisorPreview', account: folder.accountId, month: '2026-12' });
  const eligible = preview.filter(row => row.eligible);
  assert.ok(eligible.length);
  assert.equal(await resumed({ type: 'advisorTransmit', account: folder.accountId, month: '2026-12',
    mode: 'draft', keys: [eligible[0].key] }), 1);
  assert.equal(resumed.composeCalls.at(-1), 'draft');
  assert.equal(resumed.composeCalls.length, 4);

  await store.set({ index: [] });
  await resumed.arrive(otherFolder, { ...message, folder: otherFolder });
  assert.equal((await store.get('index')).index.length, 0);
  await resumed.arrive(folder, message);
  assert.equal((await store.get('index')).index.length, 4);
  await resumed.arrive(folder, message);
  assert.equal((await store.get('index')).index.length, 4);
});

test('Nur lesende Migrationsvorprüfung bewahrt den isolierten 1.0.4-Snapshot und prüft Altindex sowie Warteschlange', async () => {
  const archivePath = 'S:\\Rechnungsarchiv';
  const safetyPath = 'C:\\Testprofil\\erechnungsmanager-local';
  for (const root of ['/Altes-Archiv', '/Alte-Sicherheit']) {
    await vfs.addFolder(entry(root));
    await vfs.writeFile(entry(root + '/.erechnungsmanager-v1'), new Blob(['E-Rechnungsmanager Lokal v1\n']));
  }
  await vfs.writeFile(entry('/Altes-Archiv/2026/12/rechnung.xml'), new Blob([raw]));
  await vfs.writeFile(entry('/Altes-Archiv/2026/12/Original-E-Mails/mail.eml'), new Blob([raw]));
  await vfs.writeFile(entry('/Alte-Sicherheit/Sicherheitsablage/mail.eml'), new Blob([raw]));
  await vfs.writeFile(entry('/Alte-Sicherheit/Sicherheitsablage/rechnung.xml'), new Blob([raw]));

  const snapshot = {
    version: '1.0.4',
    addonId: 'erechnungsmanager-lokal@local.invalid',
    state: {
      config: { accounts: { account1: { path: archivePath, advisor: { enabled: true } } } },
      processingState: { paused: true, interrupted: false },
      index: [{
        root: archivePath, parts: ['2026', '12', 'rechnung.xml'], hash,
        emails: [{ parts: ['2026', '12', 'Original-E-Mails', 'mail.eml'], hash }],
      }],
      pending: { job: { bundle: {
        root: safetyPath, target: { path: archivePath }, emlParts: ['Sicherheitsablage', 'mail.eml'], mh: hash,
        records: [{ localParts: ['Sicherheitsablage', 'rechnung.xml'], hash }],
      } } },
      dismissed: {},
    },
  };
  const oldSnapshot = structuredClone(snapshot);
  const bindings = new Map([
    [archivePath, entry('/Altes-Archiv')],
    [safetyPath, entry('/Alte-Sicherheit')],
  ]);
  equalData(await migration.verifyLegacyState(vfs, snapshot, bindings), {
    archiveCount: 2, verifiedFiles: 4, targetsWithoutIndexedFiles: 0,
  });
  equalData(snapshot, oldSnapshot);
  await assert.rejects(migration.verifyLegacyState(vfs, snapshot, new Map()), /VFS-Zuordnung fehlt/);
  const aliased = new Map([...bindings, [safetyPath, entry('/Altes-Archiv/')]]);
  await assert.rejects(migration.verifyLegacyState(vfs, snapshot, aliased), /demselben VFS-Ziel/);
  await vfs.writeFile(entry('/Alte-Sicherheit/Sicherheitsablage/rechnung.xml'), new Blob(['changed']), { overwrite: true });
  await assert.rejects(migration.verifyLegacyState(vfs, snapshot, bindings), /Prüfsumme/);
});

test('Späte Schreibbestätigung: Wiederholung prüft die vorhandene Zieldatei und überschreibt sie nicht', async () => {
  const remote = entry('/late-confirmation', provider);
  const files = new Map([
    [remote.path + '/' + marker, new File([magic], marker)],
  ]);
  let moves = 0;
  let cleanupCalls = 0;

  function error(code, name) {
    return Object.assign(new Error(name), { code });
  }

  externalHook = async request => {
    switch (request.cmd) {
      case 'readFile': {
        if (!files.has(request.path)) throw error('E:NOT_FOUND', request.path);
        return files.get(request.path);
      }
      case 'list': {
        const prefix = request.path + '/';
        return Array.from(files).filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
          .map(([path, file]) => ({ name: path.slice(prefix.length), path, kind: 'file', size: file.size }));
      }
      case 'writeFile': {
        assert.equal(request.overwrite, false);
        if (files.has(request.path)) throw error('E:EXIST', request.path);
        files.set(request.path, request.file);
        return undefined;
      }
      case 'moveFile': {
        assert.equal(request.overwrite, false);
        if (files.has(request.newPath)) throw error('E:EXIST', request.newPath);
        const file = files.get(request.oldPath);
        files.set(request.newPath, file);
        files.delete(request.oldPath);
        moves++;
        return new Promise(() => {});
      }
      case 'deleteFile':
        cleanupCalls++;
        files.delete(request.path);
        return undefined;
      default:
        assert.fail(request.cmd);
    }
  };

  try {
    const bridge = createBridge(vfs, memoryStorage({ erVfsRoots: { 'vfs:late': remote } }), { timeoutMs: 50 });
    const parts = ['2026', '12', 'rechnung.xml'];
    await assert.rejects(bridge.call('save', 'vfs:late', parts, value), /VFS_PROVIDER_TIMEOUT/);
    assert.equal(await bridge.call('save', 'vfs:late', parts, value), 'duplicate');
    await assert.rejects(bridge.call('save', 'vfs:late', parts, other), /Prüfsumme stimmt nicht/);
    assert.equal(await bridge.call('readVerified', 'vfs:late', parts, hash), value);
    assert.equal(moves, 1);
    assert.equal(cleanupCalls, 0);
  } finally {
    externalHook = undefined;
  }
});

test('Produktive Altpfade, Index und Dubletten bleiben beim VFS-Umstieg stabil', async () => {
  const path = 'R:\\Rechnungen';
  const safetyPath = 'C:\\Thunderbird\\erechnungsmanager-local';
  const target = entry('/Archiv-104');
  const source = entry('/erechnungsmanager-local', provider);
  const parts = ['2026', '12', 'rechnung.xml'];
  const original = ['2026', '12', 'Original-E-Mails', 'rechnung.eml'];
  const queued = ['Sicherheitsablage', 'rechnung.eml'];
  const data = {
    config: { enabled: true, accounts: { a: { label: 'Firma', active: true, path,
      sourceFolderIds: ['src'], sourceExcludedIds: ['others'], advisor: { enabled: true, to: 'advisor@example.invalid' } } } },
    index: [{ root: path, account: 'a', parts, hash, emails: [{ parts: original, hash }] }],
    pending: { k: { bundle: { target: { path }, root: safetyPath, emlParts: queued, mh: hash, records: [] } } },
    dismissed: {}, advisorStates: { tracked: { status: 'sent' } }, processingState: { version: '1.0.4', paused: true },
  };
  const unchanged = structuredClone(data);
  const store = memoryStorage(data);
  const bridge = createBridge(vfs, store);
  await vfs.addFolder(target);
  const oldMarker = '.erechnungsmanager-v1';
  const legacyMagic = 'E-Rechnungsmanager Lokal v1\n';
  await vfs.writeFile(entry(`${target.path}/${oldMarker}`), new Blob([legacyMagic]));
  await vfs.writeFile(entry(`${target.path}/${parts.join('/')}`), new Blob(['wrong']));
  await vfs.writeFile(entry(`${target.path}/${original.join('/')}`), new Blob([raw]));
  await assert.rejects(bridge.call('requireMigration'), /Zuerst die bisherigen/);
  await assert.rejects(bridge.call('register', target, path), /Prüfsumme/);
  assert.equal((await store.get('erVfsRoots')).erVfsRoots, undefined);
  await vfs.writeFile(entry(`${target.path}/${parts.join('/')}`), new Blob([raw]), { overwrite: true });
  assert.equal(await bridge.call('register', target, path), path);
  assert.equal(await (await vfs.readFile(entry(`${target.path}/${oldMarker}`))).text(), legacyMagic);
  assert.equal(await bridge.call('save', path, parts, value), 'duplicate');
  await assert.rejects(bridge.call('requireMigration'), /offenen Sicherheitskopien/);

  const sourceFiles = new Map([
    [source.path + '/' + oldMarker, new File([legacyMagic], oldMarker)],
    [source.path + '/' + queued.join('/'), new File([raw], queued.at(-1))],
    [source.path + '/journal.jsonl', new File(['{"level":"Info"}\n'], 'journal.jsonl')],
  ]);
  externalHook = async request => {
    if (request.cmd === 'readFile') return sourceFiles.get(request.path);
    if (request.cmd === 'list') return [{ name: 'journal.jsonl', kind: 'file', path: source.path + '/journal.jsonl' }];
    assert.fail('Der alte Speicher darf nur gelesen werden: ' + request.cmd);
  };
  try {
    equalData(await bridge.call('importSafety', source, safetyPath), { files: 1, journal: 1 });
    assert.equal(await bridge.call('requireMigration'), true);
    const restarted = createBridge(vfs, store);
    assert.equal(await restarted.call('readVerified', safetyPath, queued, hash), value);
    assert.equal(await restarted.call('readVerified', path, original, hash), value);
    for (const [key, expected] of Object.entries(unchanged)) {
      equalData((await store.get(key))[key], expected);
    }
  } finally {
    externalHook = undefined;
  }
});

for (const { name, execute } of tests) {
  try {
    await execute();
    console.log('PASS ' + name);
  } catch (error) {
    throw new Error('FAIL ' + name, { cause: error });
  }
}
console.log(tests.length + ' Tests bestanden');
