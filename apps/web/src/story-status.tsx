import type { Story } from './site-api';

const formatTime = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function StoryStatus({ story, full = false }: { story: Story; full?: boolean }) {
  const label = story.format === 'flash' ? 'خبر کوتاه' : story.format === 'developing' ? 'در حال تکمیل' : '';
  if (!label && !(full && story.revisedAt)) return null;
  return <span className="story-status">
    {label && <strong>{label}</strong>}
    {full && story.revisedAt && <time dateTime={story.revisedAt}>به‌روزرسانی {formatTime.format(new Date(story.revisedAt))}</time>}
  </span>;
}
