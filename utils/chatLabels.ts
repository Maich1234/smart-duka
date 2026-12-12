export function chatTimestamp(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('en-KE', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function chatTitle(title: string | null, createdAt: string): string {
  const words = title?.replace(/[#*`]/g, '').trim().split(/\s+/).filter(Boolean) ?? [];
  if (!words.length) return chatTimestamp(createdAt) ? 'Chat · ' + chatTimestamp(createdAt) : 'Conversation';
  return words.slice(0, 7).join(' ') + (words.length > 7 ? '…' : '');
}
