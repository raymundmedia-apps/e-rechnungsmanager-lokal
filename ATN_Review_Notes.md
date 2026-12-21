# Reviewer notes · E-Rechnungsmanager Lokal 1.1.2

Version 1.1.2 updates the manifest homepage to https://apps.raymundmedia.de/e-rechnungsmanager-lokal/. The bundled add-on logic remains identical to version 1.1.1.

Version 1.1.1 adds a voluntary **Entwicklung über PayPal unterstützen** link in the options page under **Hilfe und Datenschutz** and updates the manifest homepage URL. The PayPal link opens the system browser and contains the developer's recipient address, currency and project name. It does not contain invoice or message data.

This update retains the extension ID `erechnungsmanager-lokal@local.invalid`. It removes the former `archiveFS` Experiment and packages the Thunderbird VFS Toolkit client from example client version 1.3.4. The bundled toolkit is unchanged. See `VENDOR.md` inside the XPI for provenance and checksums. No executable code is fetched at runtime. This follows the VFS Toolkit recommendation in [issue #76](https://github.com/thunderbird/webext-experiments/issues/76#issuecomment-7563344762).

The extension reads invoices from selected Thunderbird folders. It stores original attachments and EML files in a user-selected VFS archive and verifies their SHA-256 digests. It keeps settings, account assignments, index entries and duplicate keys in the existing extension storage. On update, processing starts paused. Previously used native paths require explicit mapping to a VFS folder. Existing archive records are verified before the mapping is saved. The old Windows path itself is not opened by the extension.

The toolkit uses `management` to discover providers and `downloads` for saving files from its picker. Account and message read permissions support folder selection, attachment processing and EML preservation. Message update and tag permissions support status tagging. Menus and alarms implement existing manual and scheduled actions. Notifications are configurable. The optional tax adviser workflow needs the compose, draft and send permissions. Scheduling requires separate opt-in following an update. There is no telemetry and no host-wide access permission.

For review, create a local folder in an isolated profile, import the synthetic EML from `tests/fixtures`, and map that folder to a new OPFS archive. No real credentials or external VFS provider are required to test the local workflow. Enable ordinary PDFs and reading copies, run the manual scan twice, and compare the index and archive integrity results. To test the tax adviser workflow, select draft creation with a synthetic recipient and do not send the message.

We tested the direct update from 1.0.4 to 1.1.0rc1 in an isolated, offline Thunderbird 161 profile on Windows. The same extension and its stored settings remained in place. After restarting Thunderbird, we mapped a copy of the old archive to an OPFS folder. Five indexed paths passed migration verification, a repeat scan created no additional invoices, and the archive integrity check reported zero issues. The shipped XPI changes only the manifest version from the tested candidate. macOS and WebDAV were outside the practical test scope.

## Beschreibung für den Add-on-Eintrag

E-Rechnungsmanager Lokal archiviert XRechnungen, ZUGFeRD und auf Wunsch gewöhnliche PDF-Anhänge aus ausgewählten Thunderbird-Ordnern. Rechnungen können automatisch oder manuell verarbeitet werden. Die Erweiterung erkennt Dubletten anhand des Dateiinhalts, führt einen lokalen Index und kann Dateien samt Originalmail ablegen. CSV-Export und ein optionaler Steuerberater-Workflow mit Vorschau und Entwurf sind integriert.

Die VFS Edition verwendet den internen Thunderbird-Speicher oder einen separat eingerichteten, kompatiblen VFS-Anbieter. Ein externer Speicheranbieter ist optional. RaymundMedia erhält keine Rechnungsdaten. Das Add-on erfasst keine Telemetrie.

## Versionshinweise für den Add-on-Eintrag

Version 1.1.0 stellt die Archivierung auf das Thunderbird VFS Toolkit um. Für das Update von 1.0.4 bleibt die bestehende Erweiterung installiert. Starte Thunderbird nach dem Update neu, ordne die bisherigen Archivpfade unter **Übernahme aus 1.0.4** zu und gib die Verarbeitung nach erfolgreicher Prüfung frei. Bestehende Kontenzuordnungen, Einstellungen, Index und Dubletteninformationen bleiben im Profil erhalten. Geplante Übermittlungen an Steuerberater werden separat freigegeben.

Mindestversion laut Manifest ist Thunderbird 128. Der praktische Update-Test erfolgte mit Thunderbird 161 unter Windows und internem VFS-Speicher. macOS und WebDAV wurden für diese Version nicht praktisch geprüft.
