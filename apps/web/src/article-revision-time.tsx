const formatTime = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function ArticleRevisionTime({ value }: { value: string | null }) {
  if (!value) return null;
  return <time data-site-type="meta" className="article-revision-time" dateTime={value}>
    آخرین به‌روزرسانی {formatTime.format(new Date(value))}
  </time>;
}
