export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  parents?: string[];
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const STUDIO_FOLDER_NAME = 'Encre 3D Studio';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

async function driveFetch(url: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers ?? {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!res.ok) {
    let detail = `Google Drive request failed (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson.error?.message) {
        detail = errJson.error.message;
      }
    } catch {
      // Ignore JSON parse errors on error payloads
    }
    throw new Error(detail);
  }
  return res;
}

export async function ensureStudioFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(
    `name = '${STUDIO_FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and trashed = false`
  );
  const listRes = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name)&pageSize=5`,
    accessToken
  );
  const listData = (await listRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (listData.files && listData.files.length > 0) {
    return listData.files[0].id;
  }

  const createRes = await driveFetch(`${DRIVE_API_BASE}/files?fields=id,name`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: STUDIO_FOLDER_NAME,
      mimeType: FOLDER_MIME,
    }),
  });
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function listStudioFiles(accessToken: string): Promise<DriveFileItem[]> {
  const query = encodeURIComponent(`mimeType != '${FOLDER_MIME}' and trashed = false`);
  const fields = encodeURIComponent('files(id,name,mimeType,size,modifiedTime,webViewLink,parents)');
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${query}&orderBy=modifiedTime desc&pageSize=50&fields=${fields}`,
    accessToken
  );
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files ?? [];
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  content: Blob,
  mimeType: string
): { body: Blob; contentType: string } {
  const boundary = `encre3d_${crypto.randomUUID().replace(/-/g, '')}`;
  const headerPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const footerPart = `\r\n--${boundary}--`;
  const body = new Blob([headerPart, content, footerPart], {
    type: `multipart/related; boundary=${boundary}`,
  });
  return {
    body,
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

const MULTIPART_LIMIT_BYTES = 4 * 1024 * 1024;

async function uploadResumableFile(
  accessToken: string,
  metadata: Record<string, unknown>,
  blob: Blob,
  mimeType: string
): Promise<DriveFileItem> {
  const fields = encodeURIComponent('id,name,mimeType,size,modifiedTime,webViewLink,parents');
  const initRes = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=${fields}`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(blob.size),
      },
      body: JSON.stringify(metadata),
    }
  );
  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl || !uploadUrl.startsWith('https://www.googleapis.com/')) {
    throw new Error('Google Drive did not return a valid resumable upload session URL.');
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
    },
    body: blob,
  });
  if (putRes.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!putRes.ok) {
    throw new Error(`Google Drive upload failed (${putRes.status}).`);
  }
  return (await putRes.json()) as DriveFileItem;
}

export async function uploadStudioFile(
  accessToken: string,
  opts: {
    name: string;
    mimeType: string;
    content: Blob | string;
    folderId?: string;
  }
): Promise<DriveFileItem> {
  const parentId = opts.folderId ?? (await ensureStudioFolder(accessToken));
  const blob =
    opts.content instanceof Blob
      ? opts.content
      : new Blob([opts.content], { type: opts.mimeType });
  const metadata = {
    name: opts.name,
    mimeType: opts.mimeType,
    parents: [parentId],
  };

  if (blob.size > MULTIPART_LIMIT_BYTES) {
    return await uploadResumableFile(accessToken, metadata, blob, opts.mimeType);
  }

  const { body, contentType } = buildMultipartBody(metadata, blob, opts.mimeType);
  const fields = encodeURIComponent('id,name,mimeType,size,modifiedTime,webViewLink,parents');
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=${fields}`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    }
  );
  return (await res.json()) as DriveFileItem;
}

export async function updateStudioFile(
  accessToken: string,
  fileId: string,
  opts: {
    name?: string;
    mimeType: string;
    content: Blob | string;
  }
): Promise<DriveFileItem> {
  const blob =
    opts.content instanceof Blob
      ? opts.content
      : new Blob([opts.content], { type: opts.mimeType });
  const metadata: Record<string, unknown> = {};
  if (opts.name) metadata.name = opts.name;
  const { body, contentType } = buildMultipartBody(metadata, blob, opts.mimeType);
  const fields = encodeURIComponent('id,name,mimeType,size,modifiedTime,webViewLink,parents');
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=${fields}`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': contentType },
      body,
    }
  );
  return (await res.json()) as DriveFileItem;
}

export async function downloadDriveFileText(accessToken: string, fileId: string): Promise<string> {
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
  return await res.text();
}

export async function downloadDriveFileBlob(accessToken: string, fileId: string): Promise<Blob> {
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
  return await res.blob();
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'DELETE',
  });
}

export function formatDriveBytes(sizeStr?: string): string {
  const n = Number(sizeStr);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
