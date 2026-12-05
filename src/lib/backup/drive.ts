/**
 * Saving backups to the owner's Google Drive with their own account (OAuth refresh token, scope drive.file: the app sees
 * only what it made). A service account cannot be used: it has no storage on a personal Drive. Plain fetch, no SDK.
 */
const FOLDER = 'Construction ledger backups';

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

async function accessToken(): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: need('GOOGLE_CLIENT_ID'),
      client_secret: need('GOOGLE_CLIENT_SECRET'),
      refresh_token: need('GOOGLE_REFRESH_TOKEN'),
      grant_type: 'refresh_token',
    }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Google sign-in failed: ${body.error_description ?? body.error ?? res.status}`);
  return body.access_token;
}

async function drive(token: string, url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  const body = await res.json();
  if (!res.ok) throw new Error(`Google Drive: ${body.error?.message ?? res.status}`);
  return body;
}

/** The app's backup folder, made on the first run (share it with the client from Drive after that). */
async function folderId(token: string): Promise<string> {
  const q = encodeURIComponent(`name = '${FOLDER}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const found = await drive(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`);
  if (found.files?.[0]) return found.files[0].id;
  const made = await drive(token, 'https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  });
  return made.id;
}

export interface BackupFile { name: string; data: ArrayBuffer }

/** Uploads each file into the backup folder. Nothing is ever removed (about 0.5 MB a day). */
export async function saveToDrive(files: BackupFile[]): Promise<void> {
  const token = await accessToken();
  const parent = await folderId(token);
  for (const f of files) {
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ name: f.name, parents: [parent] })], { type: 'application/json' }));
    form.append('file', new Blob([f.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    await drive(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', body: form });
  }
}
