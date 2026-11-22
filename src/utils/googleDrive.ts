export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const GSHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const GDOC_MIME = 'application/vnd.google-apps.document';

export function isSafeDriveUrl(raw?: string): raw is string {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function parseDriveError(res: Response): Promise<string> {
  if (res.status === 401) {
    return 'DRIVE_AUTH_EXPIRED';
  }
  try {
    const j = await res.json();
    const msg = j?.error?.message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  } catch {
    // ignore parse failure
  }
  return `Error Google Drive (HTTP ${res.status})`;
}

export async function listDriveFiles(params: {
  token: string;
  query?: string;
  mimeFilter?: 'all' | 'spreadsheets' | 'documents' | 'archives' | 'folders';
  pageSize?: number;
}): Promise<DriveFileItem[]> {
  const parts: string[] = ['trashed = false'];
  const qText = (params.query || '').trim();
  if (qText) {
    parts.push(`name contains '${escapeDriveQueryValue(qText)}'`);
  }

  if (params.mimeFilter === 'folders') {
    parts.push(`mimeType = '${FOLDER_MIME}'`);
  } else if (params.mimeFilter === 'spreadsheets') {
    parts.push(
      `(mimeType = '${GSHEET_MIME}' or mimeType = 'text/csv' or mimeType = 'application/vnd.ms-excel' or mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')`,
    );
  } else if (params.mimeFilter === 'documents') {
    parts.push(
      `(mimeType = '${GDOC_MIME}' or mimeType = 'application/pdf' or mimeType = 'text/html' or mimeType = 'text/plain')`,
    );
  } else if (params.mimeFilter === 'archives') {
    parts.push(
      `(mimeType = 'application/json' or mimeType = 'application/zip' or mimeType = 'application/x-zip-compressed')`,
    );
  }

  const url = new URL(DRIVE_FILES_API);
  url.searchParams.set('q', parts.join(' and '));
  url.searchParams.set('pageSize', String(params.pageSize || 40));
  url.searchParams.set('orderBy', 'modifiedTime desc');
  url.searchParams.set(
    'fields',
    'files(id,name,mimeType,size,modifiedTime,webViewLink)',
  );

  const res = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${params.token}`,
    },
  });
  if (!res.ok) {
    throw new Error(await parseDriveError(res));
  }
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function ensureBasa43Folder(token: string): Promise<string> {
  const q = `name = 'Basa43 Auditorías' and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const searchUrl = new URL(DRIVE_FILES_API);
  searchUrl.searchParams.set('q', q);
  searchUrl.searchParams.set('pageSize', '1');
  searchUrl.searchParams.set('fields', 'files(id,name)');

  const existingRes = await fetch(searchUrl.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!existingRes.ok) {
    throw new Error(await parseDriveError(existingRes));
  }
  const existingJson = (await existingRes.json()) as { files?: Array<{ id: string }> };
  if (existingJson.files && existingJson.files.length > 0) {
    return existingJson.files[0].id;
  }

  const createRes = await fetch(`${DRIVE_FILES_API}?fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'Basa43 Auditorías',
      mimeType: FOLDER_MIME,
    }),
  });
  if (!createRes.ok) {
    throw new Error(await parseDriveError(createRes));
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadFileToDrive(params: {
  token: string;
  fileName: string;
  mimeType: string;
  content: Blob | string;
  parentFolderId?: string;
}): Promise<DriveFileItem> {
  const metadata = {
    name: params.fileName,
    mimeType: params.mimeType,
    ...(params.parentFolderId ? { parents: [params.parentFolderId] } : {}),
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' }),
  );
  const fileBlob =
    typeof params.content === 'string'
      ? new Blob([params.content], { type: params.mimeType })
      : params.content;
  form.append('file', fileBlob);

  const res = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.token}`,
      },
      body: form,
    },
  );
  if (!res.ok) {
    throw new Error(await parseDriveError(res));
  }
  return (await res.json()) as DriveFileItem;
}

export async function downloadDriveFileAsText(params: {
  token: string;
  file: DriveFileItem;
}): Promise<{ text: string; suggestedExtension: string }> {
  const { token, file } = params;
  const isSheet = file.mimeType === GSHEET_MIME;
  const isDoc = file.mimeType === GDOC_MIME;

  let endpoint: string;
  let ext = '.txt';

  if (isSheet) {
    endpoint = `${DRIVE_FILES_API}/${encodeURIComponent(file.id)}/export?mimeType=${encodeURIComponent('text/csv')}`;
    ext = '.csv';
  } else if (isDoc) {
    endpoint = `${DRIVE_FILES_API}/${encodeURIComponent(file.id)}/export?mimeType=${encodeURIComponent('text/plain')}`;
    ext = '.txt';
  } else {
    endpoint = `${DRIVE_FILES_API}/${encodeURIComponent(file.id)}?alt=media`;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.json')) ext = '.json';
    else if (lower.endsWith('.csv')) ext = '.csv';
    else if (lower.endsWith('.tsv')) ext = '.tsv';
  }

  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(await parseDriveError(res));
  }
  const text = await res.text();
  return { text, suggestedExtension: ext };
}

export async function renameDriveFile(params: {
  token: string;
  fileId: string;
  newName: string;
}): Promise<DriveFileItem> {
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(params.fileId)}?fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${params.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: params.newName }),
    },
  );
  if (!res.ok) {
    throw new Error(await parseDriveError(res));
  }
  return (await res.json()) as DriveFileItem;
}

export async function deleteDriveFile(params: {
  token: string;
  fileId: string;
}): Promise<void> {
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(params.fileId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${params.token}`,
      },
    },
  );
  if (!res.ok && res.status !== 204) {
    throw new Error(await parseDriveError(res));
  }
}
