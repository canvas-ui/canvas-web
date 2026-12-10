import { youTubeVideoId, type RendererProps } from './types'

// The sandbox leaves out allow-popups and allow-top-navigation: without them the
// player cannot hand the video to the YouTube app on Android, so it plays here.
const YOUTUBE_SANDBOX = 'allow-scripts allow-same-origin allow-presentation'

/** Privacy-enhanced YouTube player. Server CSP allows frame-src https://www.youtube-nocookie.com. */
export function YouTubeFrame({ videoId, title, autoplay = false }: { videoId: string; title: string; autoplay?: boolean }) {
  return (
    <div className="aspect-video w-full">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}${autoplay ? '?autoplay=1' : ''}`}
        title={title}
        className="h-full w-full rounded border"
        sandbox={YOUTUBE_SANDBOX}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
    </div>
  )
}

/** YouTube player for a link or tab document that points at a video. */
export function YouTubeEmbed({ document, className = '' }: RendererProps) {
  const videoId = youTubeVideoId(String(document.data?.url ?? document.data?.uri ?? ''))
  if (!videoId) return null
  return (
    <div className={className}>
      <YouTubeFrame videoId={videoId} title={String(document.data?.title ?? document.data?.label ?? 'YouTube video')} />
    </div>
  )
}
