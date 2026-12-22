import type { ExternalContent } from '../../shared/types'
import type { UrlDetection } from '../../shared/url-detect'
import { baseContent, type PlatformAdapter } from './types'

function titleFromSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

export const audiomackAdapter: PlatformAdapter = {
  id: 'audiomack',
  name: 'Audiomack',
  description: 'Open Audiomack links and keep them in your library as links.',
  requiredEnv: [],
  notes:
    'Audiomack does not offer a public developer API or OAuth for third-party apps. Auralis can detect links, show basic information from the link and open them on Audiomack. Metadata import and playback inside Auralis are not available.',
  capabilities: { auth: false, metadata: false, search: false, playlists: false, playbackHandoff: true, playback: false, downloads: false },
  isConfigured: () => true,
  async resolvePublic(detection: UrlDetection): Promise<ExternalContent> {
    const slug = detection.id.split('/').filter(Boolean).pop() || ''
    const artistSeg = detection.id.split('/')[0] || ''
    return baseContent({
      platform: 'audiomack',
      type: detection.type,
      url: detection.normalizedUrl,
      title: titleFromSlug(slug) || 'Audiomack link',
      authorName: titleFromSlug(artistSeg),
      importable: false,
      notes:
        'Audiomack has no public API, so Auralis cannot read track metadata or import this content. Use “Open on Audiomack” to listen on the platform.'
    })
  }
}
