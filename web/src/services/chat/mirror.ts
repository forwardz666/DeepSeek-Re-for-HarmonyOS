import { android, readHistoryMirror, writeHistoryMirror } from '../../app/android.js'
import * as db from './db.js'
import type { Session } from './types.js'

/** 镜像文件结构版本；格式变化时递增，旧版本镜像直接忽略。 */
const MIRROR_VERSION = 1
/** 合并短时间内的多次历史变更，避免流式输出期间反复序列化全部会话。 */
const MIRROR_SAVE_DELAY = 8000
/** 超过该长度的镜像不写入，避免桥参数和原生写盘过大。 */
const MIRROR_MAX_LENGTH = 4_000_000

type HistoryMirror = { version: number; sessions: Session[] }

let saveTimer = 0
let saving = false
let savePending = false

const mirrorJson = (sessions: Session[]): string =>
  JSON.stringify({ version: MIRROR_VERSION, sessions } satisfies HistoryMirror)

const hasMirrorBridge = () => Boolean(android?.writeHistoryMirror)

/** 流式读取当前使用的全部会话（含消息与块，不含附件原件），序列化为镜像 JSON。 */
const serializeSessions = async (): Promise<string | null> => {
  const sessions: Session[] = []
  await db.scanSessions((session) => {
    sessions.push(session)
    return true
  })
  return sessions.length === 0 ? null : mirrorJson(sessions)
}

const saveHistoryMirrorNow = async (): Promise<void> => {
  try {
    const json = await serializeSessions()
    // 没有会话时保留已有镜像；清空历史的路径由 clearHistoryMirror 显式处理。
    if (json === null || json.length > MIRROR_MAX_LENGTH) {
      return
    }
    writeHistoryMirror(json)
  } catch (error) {
    db.reportStorageError('save history mirror')(error)
  }
}

const runMirrorSave = async (): Promise<void> => {
  if (saving) {
    // 上一次扫描尚未结束，等它结束后再写最新状态。
    savePending = true
    return
  }
  saving = true
  try {
    await saveHistoryMirrorNow()
  } finally {
    saving = false
    if (savePending) {
      savePending = false
      scheduleHistoryMirrorSave()
    }
  }
}

/** 历史变更后调用：约 8 秒内没有新的变更时，把全部会话写入原生镜像。 */
export const scheduleHistoryMirrorSave = (): void => {
  try {
    if (!hasMirrorBridge()) {
      return
    }
    window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(() => {
      saveTimer = 0
      void runMirrorSave().catch(db.reportStorageError('save history mirror'))
    }, MIRROR_SAVE_DELAY)
  } catch {
    // 镜像只是兜底，任何失败都不影响正常对话
  }
}

/** 本地已没有任何会话（删除最后一个或清空全部历史）时调用：写入空镜像，避免下次启动恢复已删除的会话。 */
export const clearHistoryMirror = (): void => {
  try {
    if (!hasMirrorBridge()) {
      return
    }
    window.clearTimeout(saveTimer)
    saveTimer = 0
    writeHistoryMirror(mirrorJson([]))
  } catch {
    // 镜像只是兜底，失败不影响正常使用
  }
}

const isSessionRecord = (value: unknown): value is Session => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const session = value as Partial<Session>
  return (
    typeof session.id === 'string' &&
    session.id.length > 0 &&
    typeof session.title === 'string' &&
    typeof session.createdAt === 'number' &&
    typeof session.updatedAt === 'number' &&
    Array.isArray(session.messages)
  )
}

/** 解析镜像文本；版本不符或格式损坏时返回空数组。 */
const parseMirror = (raw: string): Session[] => {
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) {
      return []
    }
    const { version, sessions } = value as { version?: unknown; sessions?: unknown }
    if (version !== MIRROR_VERSION || !Array.isArray(sessions)) {
      return []
    }
    return sessions.filter(isSessionRecord)
  } catch {
    return []
  }
}

/**
 * ArkWeb 的 IndexedDB 被系统清理后（本地没有任何会话）从原生镜像恢复会话。
 * 返回恢复的会话数；本地已有会话、没有镜像或镜像无效时返回 0，不抛异常。
 */
export const restoreHistoryMirrorIfNeeded = async (): Promise<number> => {
  try {
    if (!android?.readHistoryMirror) {
      return 0
    }
    if ((await db.countSessions()) > 0) {
      return 0
    }
    const raw = readHistoryMirror()
    if (raw === null) {
      return 0
    }
    const sessions = parseMirror(raw)
    if (sessions.length === 0) {
      return 0
    }
    await db.saveSessions(sessions)
    return sessions.length
  } catch (error) {
    db.reportStorageError('restore history mirror')(error)
    return 0
  }
}
