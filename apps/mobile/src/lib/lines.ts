import core from '../../modules/secure-core';
import type { Att, Chat, Msg } from '../core/db.ts';
import type { Line } from '../ui/Bubble.tsx';
import { db, warm } from './app.ts';

export const PAGE = 60;
/** The latest `n` messages, or more to keep all from `since` on: dropping an old one from an open chat for each new one would move the rest. */
export async function loadLines(peer: string, n: number, since?: number): Promise<Line[]> {
  const ms = (await db.all<Msg & { quoted: string | null; quotedMine: number | null }>(`SELECT m.*, CASE WHEN q.kind = 'msg' THEN coalesce(nullif(q.text, ''), 'Attachment') END quoted, q.mine quotedMine FROM messages m LEFT JOIN messages q ON q.id = m.reply_to AND q.peer = m.peer WHERE m.peer = ? ORDER BY m.at DESC, m.rowid DESC LIMIT max(?, (SELECT count(*) FROM messages WHERE peer = ? AND at >= ?))`, peer, n, peer, since ?? Number.MAX_SAFE_INTEGER)).reverse();
  const ids = JSON.stringify(ms.map((m) => m.id));
  const as = new Map((await db.all<Att>('SELECT * FROM attachments WHERE msg_id IN (SELECT value FROM json_each(?))', ids)).map((a) => [a.msg_id, a]));
  const rs = await db.all<{ target: string; mine: number; emoji: string }>('SELECT * FROM reactions WHERE target IN (SELECT value FROM json_each(?))', ids);
  return ms.map((m) => ({ ...m, att: as.get(m.id) ?? null, reactions: rs.filter((r) => r.target === m.id) }));
}
export const loadChat = (peer: string) => db.get<Chat>('SELECT * FROM chats WHERE peer = ?', peer);
/** Reads a chat the moment a finger touches it, so it is ready when its screen slides in. */
export function warmChat(peer: string): void { warm('chat:' + peer, () => loadChat(peer), peer); warm('lines:' + peer, () => loadLines(peer, PAGE), peer); warm('id:' + peer, () => core.peer(peer), peer); }
