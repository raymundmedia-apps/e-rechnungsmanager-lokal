/* This Source Code Form is subject to the Mozilla Public License, v. 2.0. */
'use strict';

async function showMigration() {
  const view = await ArchiveIO.call('migrationInfo');
  const panel = $('migrationPanel');
  const entries = $('migrationEntries');
  entries.replaceChildren();
  const all = [...view.archives, ...view.safety];
  const waiting = all.some(item => !item.bound);
  panel.open ||= waiting;
  $('migrationStatus').textContent = waiting
    ? 'Die Verarbeitung bleibt pausiert, bis die bisherigen Ziele und offenen Sicherheitskopien geprüft sind.'
    : 'Alle im Profil verzeichneten Archivpfade sind verfügbar.';
  for (const [items, operation, label] of [
    [view.archives, 'chooseLegacyArchive', 'Bisheriges Archiv auswählen und prüfen'],
    [view.safety, 'chooseLegacySafety', 'Bisherige Sicherheitsablage übernehmen'],
  ]) {
    for (const item of items) {
      const row = element('div', '', entries);
      element('p', item.path + ' · ' + item.files + ' Dateiverweise' + (item.bound ? ' · geprüft und zugeordnet' : ''), row);
      if (item.bound) continue;
      const choose = element('button', label, row);
      choose.onclick = () => run(async () => {
        if (!item.files && operation === 'chooseLegacyArchive' && !confirm(
          'Für diesen Pfad enthält der Index keine Dateiprüfsummen. Bitte im Dateisystem prüfen, ob der gewählte Ordner wirklich das bisherige Archiv ist. Ordner auswählen?')) return;
        status('Ordner auswählen und Prüfsummen abgleichen. Thunderbird geöffnet lassen.');
        const result = await ArchiveIO.call(operation, item.path);
        if (result !== null) {
          await showMigration();
          status('Übernahme geprüft und gespeichert.');
        } else status('Ordnerauswahl abgebrochen.');
      });
    }
  }
  $('migrationLog').disabled = view.journal;
  $('migrationLog').textContent = view.journal ? 'Altes Journal übernommen' : 'Altes Journal übernehmen';
}

$('migrationLog').onclick = () => run(async () => {
  const result = await ArchiveIO.call('chooseLegacySafety', '');
  if (!result) return;
  await showMigration();
  status(result.journal + ' bisherige Journaldateien übernommen.');
});

$('advisorAuthorize').onclick = () => run(async () => {
  if (!confirm('Gespeicherte monatliche Entwurfs- und Versandaufträge wieder freigeben? Prüfe vorher Empfänger und Übermittlungsart aller Zuordnungen.')) return;
  await messenger.runtime.sendMessage({ type: 'advisorAuthorize' });
  status('Monatliche Steuerberateraufträge freigegeben.');
});
