import { useRef, useState } from 'react';
import { endSession, errorText, reloadStore, showToast, useApp } from '../app/store';
import { backupFileName, createBackup, importBackup, validateBackup } from '../storage/backup';
import { clearAll } from '../storage/db';

async function saveBackupFile() {
  const data = await createBackup();
  const json = JSON.stringify(data, null, 1);
  const name = backupFileName();
  const file = new File([json], name, { type: 'application/json' });
  // On phones, the share sheet lets you save to Files / Drive or send it to yourself.
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'Poker Coach backup' });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // fall back to a download
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}

export function Settings() {
  const session = useApp((s) => s.session);
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onExport = async () => {
    setBusy(true);
    try {
      const r = await saveBackupFile();
      if (r !== 'cancelled') showToast('Backup saved');
    } catch (e) {
      showToast('Backup failed: ' + errorText(e), 'error');
    }
    setBusy(false);
  };

  const onImportFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const data = validateBackup(JSON.parse(await file.text()));
      const r = await importBackup(data);
      await reloadStore();
      showToast(
        `Restored: ${r.handsAdded} new ${r.handsAdded === 1 ? 'hand' : 'hands'}, ${r.sessionsAdded + r.sessionsUpdated} ${r.sessionsAdded + r.sessionsUpdated === 1 ? 'session' : 'sessions'}`,
      );
    } catch (e) {
      showToast(e instanceof SyntaxError ? 'That file is not a backup (not valid JSON).' : errorText(e), 'error');
    }
    if (fileInput.current) fileInput.current.value = '';
    setBusy(false);
  };

  return (
    <div className="screen">
      <h1>Settings</h1>

      <h2>Backup</h2>
      <div className="panel">
        <p style={{ marginTop: 0 }}>
          Everything is saved only on this phone. Save a backup file now and then (for example to Files,
          Google Drive, or email it to yourself).
        </p>
        <div className="stack-gap">
          <button className="btn primary block" disabled={busy} onClick={() => void onExport()}>
            Save backup file
          </button>
          <button className="btn block" disabled={busy} onClick={() => fileInput.current?.click()}>
            Restore from a backup file
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => void onImportFile(e.target.files?.[0])}
        />
        <p className="small muted" style={{ marginBottom: 0 }}>
          Restoring adds the hands from the file; it never deletes anything. Your API key is never put in
          a backup.
        </p>
      </div>

      {session && (
        <>
          <h2>Session</h2>
          <div className="panel">
            <p style={{ marginTop: 0 }}>
              <b>{session.name}</b> · {session.handCount} {session.handCount === 1 ? 'hand' : 'hands'}
            </p>
            <button
              className="btn block"
              onClick={() => {
                const msg = session.current
                  ? 'End this session? The hand in progress will be thrown away. Finished hands stay in History.'
                  : 'End this session? Its hands stay in History.';
                if (confirm(msg)) void endSession();
              }}
            >
              End session
            </button>
          </div>
        </>
      )}

      <h2>Put it on your home screen</h2>
      <div className="panel small">
        <p style={{ marginTop: 0 }}>
          <b>iPhone (Safari):</b> tap the Share button (square with an arrow), then <b>Add to Home Screen</b>.
        </p>
        <p style={{ marginBottom: 0 }}>
          <b>Android (Chrome):</b> tap the ⋮ menu, then <b>Add to Home screen</b> or <b>Install app</b>.
        </p>
      </div>

      <h2>Danger zone</h2>
      <button
        className="btn danger block"
        onClick={async () => {
          if (!confirm('Delete ALL sessions, hands and settings from this phone?')) return;
          if (!confirm('Really delete everything? This cannot be undone. (Save a backup first if unsure.)')) return;
          await clearAll();
          await reloadStore();
          showToast('All data deleted');
        }}
      >
        Delete all data
      </button>

      <p className="small muted center" style={{ marginTop: 24 }}>
        Poker Coach v{__APP_VERSION__}
      </p>
    </div>
  );
}
