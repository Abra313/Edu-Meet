import Dexie from 'dexie';

const db = new Dexie('edu-meet-offline-db');

db.version(1).stores({
  localWorkspaces: 'id, schoolId, updatedAt, syncStatus',
  pendingSync: 'id, userId, entity, status, createdAt, updatedAt, retries',
});

export async function persistLocalWorkspace(user, workspace) {
  if (!user?.uid || typeof window === 'undefined') return null;

  const payload = {
    id: user.uid,
    schoolId: user.schoolId || 'local',
    updatedAt: Date.now(),
    syncStatus: 'local',
    user: {
      uid: user.uid,
      id: user.id,
      name: user.name,
      email: user.email,
      schoolId: user.schoolId,
      schoolName: user.schoolName,
      role: user.role,
      status: user.status,
      phone: user.phone,
      admissionNumber: user.admissionNumber,
      className: user.className,
    },
    workspace,
  };

  try {
    await db.localWorkspaces.put(payload);
    return payload;
  } catch (error) {
    console.warn('Could not persist workspace locally.', error);
    return null;
  }
}

export async function restoreLocalWorkspace(user) {
  if (!user?.uid || typeof window === 'undefined') return null;

  try {
    const record = await db.localWorkspaces.get(user.uid);
    return record?.workspace
      ? { ...record.workspace, _offlineSyncedAt: record.updatedAt, _offlineUser: record.user }
      : null;
  } catch (error) {
    console.warn('Could not restore offline workspace.', error);
    return null;
  }
}

export async function queueSyncOperation({ userId, entity, payload }) {
  if (!userId || typeof window === 'undefined') return null;

  const operation = {
    id: crypto.randomUUID ? crypto.randomUUID() : `sync-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    userId,
    entity,
    payload,
    status: 'pending',
    retries: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  try {
    await db.pendingSync.put(operation);
    return operation;
  } catch (error) {
    console.warn('Could not queue a sync operation.', error);
    return null;
  }
}

export async function getPendingSyncOperations(userId) {
  if (!userId || typeof window === 'undefined') return [];

  try {
    const rows = await db.pendingSync
      .where('userId')
      .equals(userId)
      .filter((entry) => entry.status === 'pending')
      .sortBy('createdAt');
    return rows;
  } catch (error) {
    console.warn('Could not read pending sync queue.', error);
    return [];
  }
}

export async function markSyncOperationComplete(id) {
  if (!id || typeof window === 'undefined') return;

  try {
    const row = await db.pendingSync.get(id);
    if (!row) return;
    await db.pendingSync.put({ ...row, status: 'synced', updatedAt: Date.now() });
  } catch (error) {
    console.warn('Could not mark a sync operation complete.', error);
  }
}

export async function deletePendingSyncOperation(id) {
  if (!id || typeof window === 'undefined') return;
  try {
    await db.pendingSync.delete(id);
  } catch (error) {
    console.warn('Could not clear a completed offline operation.', error);
  }
}

export async function clearPendingWorkspaceSync(userId) {
  if (!userId || typeof window === 'undefined') return;

  try {
    const rows = await db.pendingSync.where('userId').equals(userId).toArray();
    await Promise.all(rows.filter((row) => row.entity === 'workspace').map((row) => db.pendingSync.delete(row.id)));
  } catch (error) {
    console.warn('Could not clear pending workspace sync records.', error);
  }
}

export async function hasOfflineWorkspace(user) {
  if (!user?.uid || typeof window === 'undefined') return false;
  try {
    const record = await db.localWorkspaces.get(user.uid);
    return Boolean(record?.workspace);
  } catch (error) {
    console.warn('Could not inspect local workspace availability.', error);
    return false;
  }
}
