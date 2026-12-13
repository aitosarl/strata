import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  Camera,
  Download,
  ExternalLink,
  FileJson,
  Film,
  FolderOpen,
  HardDrive,
  Loader2,
  LogOut,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { UniversalTimeline } from '../types/story3d';
import { SEGMENT_0_COLD_OPEN } from '../film/segment0Data';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from '../services/googleAuth';
import {
  deleteDriveFile,
  downloadDriveFileBlob,
  downloadDriveFileText,
  DriveAuthExpiredError,
  formatDriveBytes,
  listStudioFiles,
  updateStudioFile,
  uploadStudioFile,
  type DriveFileItem,
} from '../services/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveDrawerProps {
  open: boolean;
  onClose: () => void;
  timeline: UniversalTimeline;
  onApplyTimeline: (next: UniversalTimeline) => void;
  onCaptureCanvasPng?: () => Promise<{ blob: Blob; filename: string } | null>;
}

type PendingAction =
  | { kind: 'delete'; file: DriveFileItem }
  | { kind: 'overwrite_timeline'; file: DriveFileItem };

export const GoogleDriveDrawer: React.FC<GoogleDriveDrawerProps> = ({
  open,
  onClose,
  timeline,
  onApplyTimeline,
  onCaptureCanvasPng,
}) => {
  const [needsAuth, setNeedsAuth] = useState<boolean>(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [zipPhase, setZipPhase] = useState<string | null>(null);
  const [includeRendersZip, setIncludeRendersZip] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleDriveError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof DriveAuthExpiredError) {
      setNeedsAuth(true);
      setFiles([]);
      setFeedback({ tone: 'error', text: err.message });
      return;
    }
    setFeedback({
      tone: 'error',
      text: err instanceof Error ? err.message : fallback,
    });
  }, []);

  const refreshFiles = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setIsLoadingFiles(true);
    try {
      const list = await listStudioFiles(token);
      setFiles(list);
    } catch (err) {
      handleDriveError(err, 'Could not list Google Drive files.');
    } finally {
      setIsLoadingFiles(false);
    }
  }, [handleDriveError]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser) => {
        setUser(signedInUser);
        setNeedsAuth(false);
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
        setFiles([]);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (open && !needsAuth) {
      void refreshFiles();
    }
  }, [open, needsAuth, refreshFiles]);

  const handleSignIn = useCallback(async () => {
    setIsLoggingIn(true);
    setFeedback(null);
    try {
      const session = await googleSignIn();
      setUser(session.user);
      setNeedsAuth(false);
      setFeedback({ tone: 'info', text: `Connected as ${session.user.email ?? session.user.displayName ?? 'Google user'}.` });
      await refreshFiles();
    } catch (err) {
      handleDriveError(err, 'Google sign-in was cancelled or failed.');
    } finally {
      setIsLoggingIn(false);
    }
  }, [handleDriveError, refreshFiles]);

  const handleSignOut = useCallback(async () => {
    setBusyAction('logout');
    try {
      await logout();
      setUser(null);
      setNeedsAuth(true);
      setFiles([]);
      setFeedback({ tone: 'info', text: 'Signed out of Google Drive.' });
    } finally {
      setBusyAction(null);
    }
  }, []);

  const handleSaveTimeline = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setBusyAction('save-timeline');
    setFeedback(null);
    try {
      const filename = `${timeline.id || 'studio_timeline'}.json`;
      const existing = files.find((f) => f.name === filename);
      if (existing) {
        setPendingAction({ kind: 'overwrite_timeline', file: existing });
        setBusyAction(null);
        return;
      }
      const uploaded = await uploadStudioFile(token, {
        name: filename,
        mimeType: 'application/json',
        content: JSON.stringify(timeline, null, 2),
      });
      setFeedback({ tone: 'info', text: `Saved "${uploaded.name}" to Google Drive.` });
      await refreshFiles();
    } catch (err) {
      handleDriveError(err, 'Failed to save timeline to Google Drive.');
    } finally {
      setBusyAction(null);
    }
  }, [files, handleDriveError, refreshFiles, timeline]);

  const handleSaveSegment0 = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setBusyAction('save-seg0');
    setFeedback(null);
    try {
      const filename = `${SEGMENT_0_COLD_OPEN.filmId}_${SEGMENT_0_COLD_OPEN.segmentId}.json`;
      const uploaded = await uploadStudioFile(token, {
        name: filename,
        mimeType: 'application/json',
        content: JSON.stringify(SEGMENT_0_COLD_OPEN, null, 2),
      });
      setFeedback({ tone: 'info', text: `Saved "${uploaded.name}" to Google Drive.` });
      await refreshFiles();
    } catch (err) {
      handleDriveError(err, 'Failed to save Segment 0 spec to Google Drive.');
    } finally {
      setBusyAction(null);
    }
  }, [handleDriveError, refreshFiles]);

  const handleUploadCanvasSnapshot = useCallback(async () => {
    if (!onCaptureCanvasPng) return;
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setBusyAction('snapshot');
    setFeedback(null);
    try {
      const captured = await onCaptureCanvasPng();
      if (!captured) {
        setFeedback({ tone: 'error', text: 'Open Stage or Film Studio to capture a live frame.' });
        return;
      }
      const uploaded = await uploadStudioFile(token, {
        name: captured.filename,
        mimeType: 'image/png',
        content: captured.blob,
      });
      setFeedback({ tone: 'info', text: `Uploaded frame "${uploaded.name}" to Google Drive.` });
      await refreshFiles();
    } catch (err) {
      handleDriveError(err, 'Failed to upload frame snapshot.');
    } finally {
      setBusyAction(null);
    }
  }, [handleDriveError, onCaptureCanvasPng, refreshFiles]);

  const handleUploadLocalFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const picked = e.target.files?.[0];
      e.target.value = '';
      if (!picked) return;
      const token = await getAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setBusyAction('upload-local');
      setFeedback(null);
      try {
        const uploaded = await uploadStudioFile(token, {
          name: picked.name,
          mimeType: picked.type || 'application/octet-stream',
          content: picked,
        });
        setFeedback({ tone: 'info', text: `Uploaded "${uploaded.name}" to Google Drive.` });
        await refreshFiles();
      } catch (err) {
        handleDriveError(err, 'Failed to upload file to Google Drive.');
      } finally {
        setBusyAction(null);
      }
    },
    [handleDriveError, refreshFiles]
  );

  const handleUploadAppZip = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setBusyAction('upload-app-zip');
    setZipPhase('Packaging app ZIP...');
    setFeedback(null);
    try {
      const url = `/api/export/app-zip?includeRenders=${includeRendersZip ? '1' : '0'}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        throw new DriveAuthExpiredError();
      }
      if (!res.ok) {
        throw new Error(`Could not package app ZIP (${res.status}).`);
      }
      const zipBlob = await res.blob();
      const stamp = new Date().toISOString().slice(0, 10);
      const filename = includeRendersZip
        ? `encre-3d-studio-full-${stamp}.zip`
        : `encre-3d-studio-app-${stamp}.zip`;

      setZipPhase(`Uploading ${formatDriveBytes(String(zipBlob.size))} to Drive...`);
      const uploaded = await uploadStudioFile(token, {
        name: filename,
        mimeType: 'application/zip',
        content: zipBlob,
      });
      setFeedback({
        tone: 'info',
        text: `Uploaded "${uploaded.name}" (${formatDriveBytes(String(zipBlob.size))}) to your Encre 3D Studio Drive folder.`,
      });
      await refreshFiles();
    } catch (err) {
      handleDriveError(err, 'Failed to upload app ZIP to Google Drive.');
    } finally {
      setZipPhase(null);
      setBusyAction(null);
    }
  }, [handleDriveError, includeRendersZip, refreshFiles]);

  const handleLoadJsonFile = useCallback(
    async (file: DriveFileItem) => {
      const token = await getAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setBusyAction(`load-${file.id}`);
      setFeedback(null);
      try {
        const text = await downloadDriveFileText(token, file.id);
        const parsed = JSON.parse(text) as Partial<UniversalTimeline>;
        if (!parsed || !Array.isArray(parsed.timeline) || parsed.timeline.length === 0) {
          setFeedback({
            tone: 'error',
            text: `"${file.name}" is not a Studio Timeline JSON (use Download to inspect it).`,
          });
          return;
        }
        onApplyTimeline(parsed as UniversalTimeline);
        setFeedback({ tone: 'info', text: `Loaded timeline "${file.name}" into Studio.` });
      } catch (err) {
        handleDriveError(err, `Failed to load "${file.name}".`);
      } finally {
        setBusyAction(null);
      }
    },
    [handleDriveError, onApplyTimeline]
  );

  const handleDownloadFile = useCallback(
    async (file: DriveFileItem) => {
      const token = await getAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setBusyAction(`dl-${file.id}`);
      setFeedback(null);
      try {
        const blob = await downloadDriveFileBlob(token, file.id);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      } catch (err) {
        handleDriveError(err, `Failed to download "${file.name}".`);
      } finally {
        setBusyAction(null);
      }
    },
    [handleDriveError]
  );

  const handleConfirmPendingAction = useCallback(async () => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);

    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }

    if (action.kind === 'delete') {
      setBusyAction(`delete-${action.file.id}`);
      setFeedback(null);
      try {
        await deleteDriveFile(token, action.file.id);
        setFeedback({ tone: 'info', text: `Deleted "${action.file.name}" from Google Drive.` });
        await refreshFiles();
      } catch (err) {
        handleDriveError(err, `Failed to delete "${action.file.name}".`);
      } finally {
        setBusyAction(null);
      }
      return;
    }

    if (action.kind === 'overwrite_timeline') {
      setBusyAction(`overwrite-${action.file.id}`);
      setFeedback(null);
      try {
        const updated = await updateStudioFile(token, action.file.id, {
          mimeType: 'application/json',
          content: JSON.stringify(timeline, null, 2),
        });
        setFeedback({ tone: 'info', text: `Updated "${updated.name}" in Google Drive.` });
        await refreshFiles();
      } catch (err) {
        handleDriveError(err, `Failed to update "${action.file.name}".`);
      } finally {
        setBusyAction(null);
      }
    }
  }, [handleDriveError, pendingAction, refreshFiles, timeline]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55">
      <div
        className="w-full max-w-md h-full bg-[#111620] border-l border-[#252D3B] text-[#F3F0E8] flex flex-col shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Google Drive Sync"
      >
        {/* Header */}
        <div className="h-14 px-5 border-b border-[#252D3B] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <HardDrive className="w-4 h-4 text-[#E89B3C] shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight truncate">Google Drive Sync</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Google Drive panel"
            className="p-1.5 text-[#8C96A8] hover:text-white rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-5">
          {needsAuth ? (
            <div className="p-5 rounded-md border border-[#252D3B] bg-[#161C27] flex flex-col items-start gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#F3F0E8]">Connect Google Drive</h3>
                <p className="text-xs text-[#9AA5B8] mt-1.5 leading-relaxed">
                  Sign in with Google to save project timelines, Segment 0 film manifests, rendered
                  frames, and exported videos to your <strong className="text-[#E6EBF3]">Encre 3D Studio</strong> folder.
                  This app only accesses files it creates or opens with you.
                </p>
              </div>
              <GoogleSignInButton
                onClick={handleSignIn}
                disabled={isLoggingIn}
                label={isLoggingIn ? 'Connecting...' : 'Sign in with Google'}
              />
            </div>
          ) : (
            <>
              {/* Account bar */}
              <div className="p-3.5 rounded-md border border-[#252D3B] bg-[#161C27] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {user?.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-full border border-[#323C4E] shrink-0"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-[#242D3C] flex items-center justify-center text-xs font-semibold text-[#E89B3C] shrink-0">
                      {(user?.displayName || user?.email || 'G')[0].toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F3F0E8] truncate">
                      {user?.displayName || 'Google Account'}
                    </div>
                    <div className="text-[11px] text-[#8C96A8] truncate">{user?.email}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] text-[#9AA5B8] hover:text-white border border-[#2B3445] rounded-md cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>

              {/* Full App ZIP Backup to Drive */}
              <div className="p-3.5 rounded-md border border-[#2D384B] bg-[#161E2C] flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#F3F0E8]">
                      App Project Archive (.zip)
                    </div>
                    <p className="text-[11px] text-[#9AA5B8] mt-0.5 leading-relaxed">
                      Package the studio source code, scripts, and configs (excluding node_modules
                      and private env files) and upload directly to Google Drive.
                    </p>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-[#C8D0DF] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeRendersZip}
                    onChange={(e) => setIncludeRendersZip(e.target.checked)}
                    disabled={busyAction !== null}
                    className="accent-[#E89B3C] cursor-pointer"
                  />
                  <span>Include final rendered MP4 videos (~18 MB extra)</span>
                </label>
                <button
                  type="button"
                  onClick={() => void handleUploadAppZip()}
                  disabled={busyAction !== null}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#11141B] bg-[#E89B3C] hover:bg-[#F3AA4B] disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {busyAction === 'upload-app-zip' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{zipPhase ?? 'Uploading App ZIP...'}</span>
                    </>
                  ) : (
                    <>
                      <Archive className="w-3.5 h-3.5" />
                      <span>Upload App ZIP to Google Drive</span>
                    </>
                  )}
                </button>
              </div>

              {/* Save / Upload actions */}
              <div className="flex flex-col gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8C96A8]">
                  Save Assets to Encre 3D Studio Folder
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleSaveTimeline}
                    disabled={busyAction !== null}
                    className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#E6EBF3] bg-[#1A2230] hover:bg-[#232D3F] border border-[#2D3749] disabled:opacity-60 rounded-md cursor-pointer"
                  >
                    {busyAction === 'save-timeline' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>Timeline JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveSegment0}
                    disabled={busyAction !== null}
                    className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#E6EBF3] bg-[#1A2230] hover:bg-[#232D3F] border border-[#2D3749] disabled:opacity-60 rounded-md cursor-pointer"
                  >
                    {busyAction === 'save-seg0' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Film className="w-3.5 h-3.5" />
                    )}
                    <span>Segment 0 Spec</span>
                  </button>

                  {onCaptureCanvasPng && (
                    <button
                      type="button"
                      onClick={handleUploadCanvasSnapshot}
                      disabled={busyAction !== null}
                      className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#E6EBF3] bg-[#1A2230] hover:bg-[#232D3F] border border-[#2D3749] disabled:opacity-60 rounded-md cursor-pointer"
                    >
                      {busyAction === 'snapshot' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" />
                      )}
                      <span>Current Frame</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busyAction !== null}
                    className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#E6EBF3] bg-[#1A2230] hover:bg-[#232D3F] border border-[#2D3749] disabled:opacity-60 rounded-md cursor-pointer"
                  >
                    {busyAction === 'upload-local' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>Upload File</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    onChange={handleUploadLocalFile}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Files list */}
              <div className="flex-1 flex flex-col gap-2 min-h-0">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8C96A8]">
                    Synced Drive Files ({files.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => void refreshFiles()}
                    disabled={isLoadingFiles}
                    className="inline-flex items-center gap-1 text-[11px] text-[#9AA5B8] hover:text-white cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${isLoadingFiles ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {isLoadingFiles && files.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#8C96A8] border border-[#222A38] rounded-md">
                    Loading Google Drive files...
                  </div>
                ) : files.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#8C96A8] border border-[#222A38] rounded-md">
                    No files saved yet. Use the actions above to save a timeline, film manifest, or
                    render to Google Drive.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {files.map((file) => {
                      const isJson =
                        file.mimeType === 'application/json' || file.name.endsWith('.json');
                      return (
                        <div
                          key={file.id}
                          className="p-3 rounded-md border border-[#242D3B] bg-[#161C27] flex flex-col gap-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs font-medium text-[#F3F0E8]">
                                <FileJson className="w-3.5 h-3.5 text-[#E89B3C] shrink-0" />
                                <span className="truncate">{file.name}</span>
                              </div>
                              <div className="text-[11px] text-[#8C96A8] mt-0.5">
                                {formatDriveBytes(file.size)}
                                {file.modifiedTime
                                  ? ` · ${new Date(file.modifiedTime).toLocaleDateString()}`
                                  : ''}
                              </div>
                            </div>

                            {file.webViewLink && file.webViewLink.startsWith('https://') && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open ${file.name} in Google Drive`}
                                className="p-1 text-[#8C96A8] hover:text-white shrink-0"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 pt-1 border-t border-[#222A38]">
                            {isJson && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleLoadJsonFile(file)}
                                  disabled={busyAction !== null}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#E6EBF3] bg-[#20293A] hover:bg-[#2A364B] rounded cursor-pointer"
                                >
                                  <FolderOpen className="w-3 h-3" />
                                  <span>Load</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingAction({ kind: 'overwrite_timeline', file })
                                  }
                                  disabled={busyAction !== null}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#E6EBF3] bg-[#20293A] hover:bg-[#2A364B] rounded cursor-pointer"
                                >
                                  <Save className="w-3 h-3" />
                                  <span>Overwrite</span>
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => void handleDownloadFile(file)}
                              disabled={busyAction !== null}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#9AA5B8] hover:text-white bg-[#1B2230] rounded cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>Download</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setPendingAction({ kind: 'delete', file })}
                              disabled={busyAction !== null}
                              className="ml-auto inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#F18F8F] hover:text-white hover:bg-[#5E2326] rounded cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {feedback && (
            <div
              className={`p-3 rounded-md text-xs border ${
                feedback.tone === 'error'
                  ? 'bg-[#2A1518] border-[#6B2B32] text-[#F7B4B8]'
                  : 'bg-[#14231F] border-[#254D44] text-[#BEE8DC]'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </div>

      {/* Mandatory Confirmation Dialog for Destructive / Mutating Drive Operations */}
      {pendingAction && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/70 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="drive-confirm-title"
          aria-describedby="drive-confirm-desc"
        >
          <div className="w-full max-w-sm rounded-md border border-[#323C4E] bg-[#151B26] p-5 shadow-2xl flex flex-col gap-4">
            <div>
              <h3 id="drive-confirm-title" className="text-sm font-semibold text-[#F3F0E8]">
                {pendingAction.kind === 'delete'
                  ? 'Delete file from Google Drive?'
                  : 'Overwrite existing Google Drive file?'}
              </h3>
              <p id="drive-confirm-desc" className="text-xs text-[#A5B0C2] mt-2 leading-relaxed">
                {pendingAction.kind === 'delete' ? (
                  <>
                    Are you sure you want to permanently delete{' '}
                    <strong className="text-white">{pendingAction.file.name}</strong> from your
                    Google Drive? This action cannot be undone.
                  </>
                ) : (
                  <>
                    Replace the contents of{' '}
                    <strong className="text-white">{pendingAction.file.name}</strong> in Google
                    Drive with your current studio timeline?
                  </>
                )}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-3 py-1.5 text-xs font-medium text-[#C8D0DF] hover:text-white border border-[#323C4E] rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmPendingAction()}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                  pendingAction.kind === 'delete'
                    ? 'bg-[#C83E46] hover:bg-[#DC4B53] text-white'
                    : 'bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#11141B]'
                }`}
              >
                {pendingAction.kind === 'delete' ? 'Delete' : 'Confirm Overwrite'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
