import { getVisibleMessages } from './branches.js'
import type { Message, Session, UserMessage } from './types.js'

export type TurnKind = 'text' | 'image' | 'file' | 'empty'

export type Turn = {
  index: number
  userMessageId: string
  /** 清理后的提问摘要；图片等无文字内容为空，由界面按 kind 显示占位文案。 */
  title: string
  kind: TurnKind
  attachmentCount: number
}

export const TURN_TITLE_MAX = 30

const truncateTitle = (text: string): string => {
  const chars = Array.from(text)
  if (chars.length <= TURN_TITLE_MAX) {
    return text
  }
  return `${chars.slice(0, TURN_TITLE_MAX).join('').trimEnd()}…`
}

/** 去掉一行里常见的 Markdown 标记，保留可读文字。 */
const cleanLine = (line: string): string =>
  line
    .replace(/<[^>]*>/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/^#{1,6}\s*/, '')
    .replace(/^>\s?/, '')
    .replace(/^[-+*]\s+/, '')
    .replace(/^\d+[.)、]\s*/, '')
    .replace(/(\*\*|__|~~|\*|_)/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** 把用户提问压成一行可读目录标题：取首个非空正文行，截断过长内容。 */
export const cleanTurnTitle = (content: string): string => {
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('```') || /^([-*_])\1{2,}$/.test(line)) {
      continue
    }
    const cleaned = cleanLine(line)
    if (cleaned) {
      return truncateTitle(cleaned)
    }
  }
  return ''
}

const cleanFileName = (name: string | undefined): string => {
  const cleaned = (name ?? '').replace(/\s+/g, ' ').trim()
  return cleaned ? truncateTitle(cleaned) : ''
}

const describeUserMessage = (
  message: UserMessage
): Pick<Turn, 'title' | 'kind' | 'attachmentCount'> => {
  const files = message.files ?? []
  const title = cleanTurnTitle(message.content ?? '')
  if (title) {
    return { title, kind: 'text', attachmentCount: files.length }
  }
  if (files.length > 0) {
    const document = files.find((file) => !file.isImage)
    if (document) {
      return {
        title: cleanFileName(document.name),
        kind: 'file',
        attachmentCount: files.length,
      }
    }
    return { title: '', kind: 'image', attachmentCount: files.length }
  }
  return { title: '', kind: 'empty', attachmentCount: 0 }
}

/** 按可见分支中的用户消息生成轮次目录；每条用户消息是一轮。 */
export const extractTurnsFromMessages = (messages: readonly Message[]): Turn[] => {
  const turns: Turn[] = []
  for (const message of messages) {
    if (message.role !== 'user') {
      continue
    }
    turns.push({
      index: turns.length,
      userMessageId: message.id,
      ...describeUserMessage(message),
    })
  }
  return turns
}

export const extractTurns = (session: Session): Turn[] =>
  extractTurnsFromMessages(getVisibleMessages(session))

/** 流式输出会反复替换会话对象；轮次未变化时复用旧数组，避免目录和回调无谓重算。 */
export const sameTurns = (left: readonly Turn[], right: readonly Turn[]): boolean =>
  left.length === right.length &&
  left.every(
    (turn, index) =>
      turn.index === right[index].index &&
      turn.userMessageId === right[index].userMessageId &&
      turn.title === right[index].title &&
      turn.kind === right[index].kind &&
      turn.attachmentCount === right[index].attachmentCount
  )

/**
 * 根据已挂载消息在视口中的位置找出当前轮次。
 * 向上浏览且旧消息尚未挂载时，用最靠前的已挂载轮次回退到上一轮。
 */
export const resolveActiveTurn = (
  turns: readonly Turn[],
  mountedTops: ReadonlyMap<string, number>,
  activeLine: number,
  atBottom: boolean
): number => {
  if (turns.length === 0) {
    return -1
  }
  if (atBottom) {
    return turns.length - 1
  }
  let found = -1
  let firstMounted = -1
  for (let index = 0; index < turns.length; index += 1) {
    const top = mountedTops.get(turns[index].userMessageId)
    if (top === undefined) {
      continue
    }
    if (firstMounted < 0) {
      firstMounted = index
    }
    if (top <= activeLine) {
      found = index
    } else {
      break
    }
  }
  if (found >= 0) {
    return found
  }
  return firstMounted > 0 ? firstMounted - 1 : 0
}
