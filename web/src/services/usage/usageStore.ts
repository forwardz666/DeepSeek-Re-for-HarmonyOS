import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { UsageRecord } from './types.js'

/**
 * 用量事实的本地存储（IndexedDB，独立于聊天历史库）。
 * 事实全量保留、不自动清理；只有用户在设置里点「清除统计」才清空。
 */

const DB_NAME = 'dsreplica-usage'
const DB_VERSION = 1
const STORE = 'records'

interface UsageDB extends DBSchema {
  records: { key: string; value: UsageRecord; indexes: { at: number } }
}

let dbPromise: Promise<IDBPDatabase<UsageDB>> | null = null

const openUsageDb = () => {
  dbPromise ??= openDB<UsageDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('at', 'at')
      }
    },
  })
  return dbPromise
}

export const recordUsageRecord = async (record: UsageRecord): Promise<void> => {
  try {
    const db = await openUsageDb()
    await db.put(STORE, record)
  } catch {
    // 统计写入失败不影响聊天主流程
  }
}

export const recordUsageRecords = async (records: UsageRecord[]): Promise<void> => {
  if (records.length === 0) {
    return
  }
  try {
    const db = await openUsageDb()
    const tx = db.transaction(STORE, 'readwrite')
    for (const record of records) {
      void tx.store.put(record)
    }
    await tx.done
  } catch {
    // 忽略
  }
}

export const readUsageRecords = async (): Promise<UsageRecord[]> => {
  try {
    const db = await openUsageDb()
    const list = (await db.getAll(STORE)) as UsageRecord[]
    return [...list].sort((a, b) => a.at - b.at)
  } catch {
    return []
  }
}

/** 通过 `at` 索引只读取指定时间之后的记录（按时间升序） */
export const readUsageRecordsSince = async (since: number): Promise<UsageRecord[]> => {
  try {
    const db = await openUsageDb()
    const list = (await db.getAllFromIndex(
      STORE,
      'at',
      IDBKeyRange.lowerBound(since)
    )) as UsageRecord[]
    return [...list].sort((a, b) => a.at - b.at)
  } catch {
    return []
  }
}

export const clearUsageRecords = async (): Promise<void> => {
  try {
    const db = await openUsageDb()
    await db.clear(STORE)
  } catch {
    // 忽略
  }
}
