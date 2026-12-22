import { describe, expect, it } from 'vitest'
import { detectUrl, isAudioFile, audioExtension, AUDIO_EXTENSIONS } from '../src/shared/url-detect'

describe('detectUrl', () => {
  it('detects Spotify tracks, albums, playlists and artists', () => {
    const track = detectUrl('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc')
    expect(track).toMatchObject({ platform: 'spotify', type: 'track', id: '4cOdK2wGLETKBW3PvgPWqT' })
    expect(track.normalizedUrl).toBe('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT')

    expect(detectUrl('https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3')).toMatchObject({ platform: 'spotify', type: 'album', id: '1DFixLWuPkv3KT3TnV35m3' })
    expect(detectUrl('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')).toMatchObject({ platform: 'spotify', type: 'playlist' })
    expect(detectUrl('https://open.spotify.com/artist/06HL4z0CvFAxyc27GXpf02')).toMatchObject({ platform: 'spotify', type: 'artist' })
  })

  it('detects YouTube and YouTube Music links', () => {
    expect(detectUrl('https://music.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ platform: 'youtube', type: 'video', id: 'dQw4w9WgXcQ' })
    expect(detectUrl('https://youtu.be/dQw4w9WgXcQ')).toMatchObject({ platform: 'youtube', type: 'video', id: 'dQw4w9WgXcQ' })
    expect(detectUrl('https://music.youtube.com/playlist?list=PL123')).toMatchObject({ platform: 'youtube', type: 'playlist', id: 'PL123' })
    expect(detectUrl('https://www.youtube.com/watch?v=abc123&list=PL999')).toMatchObject({ platform: 'youtube', type: 'video', id: 'abc123' })
  })

  it('detects SoundCloud tracks and sets', () => {
    expect(detectUrl('https://soundcloud.com/forss/flickermood')).toMatchObject({ platform: 'soundcloud', type: 'track', id: 'forss/flickermood' })
    expect(detectUrl('https://soundcloud.com/artist/sets/my-set')).toMatchObject({ platform: 'soundcloud', type: 'playlist', id: 'artist/sets/my-set' })
  })

  it('detects Audiomack links', () => {
    expect(detectUrl('https://audiomack.com/artist/song/example')).toMatchObject({ platform: 'audiomack', type: 'track', id: 'artist/song/example' })
    expect(detectUrl('https://audiomack.com/artist/album/example')).toMatchObject({ platform: 'audiomack', type: 'album' })
  })

  it('detects Apple Music links, including a track inside an album', () => {
    expect(detectUrl('https://music.apple.com/us/song/song-name/1440833098')).toMatchObject({ platform: 'applemusic', type: 'track', id: '1440833098' })
    expect(detectUrl('https://music.apple.com/us/album/album-name/1440833097?i=1440833098')).toMatchObject({ platform: 'applemusic', type: 'track', id: '1440833098' })
    expect(detectUrl('https://music.apple.com/us/album/album-name/1440833097')).toMatchObject({ platform: 'applemusic', type: 'album', id: '1440833097' })
    expect(detectUrl('https://music.apple.com/us/playlist/top-100/pl.abc')).toMatchObject({ platform: 'applemusic', type: 'playlist' })
  })

  it('detects direct audio URLs with extensions and query strings', () => {
    expect(detectUrl('https://example.com/music/song.mp3?token=123')).toMatchObject({ platform: 'direct', type: 'track' })
    expect(detectUrl('https://cdn.example.com/a/b/track.flac')).toMatchObject({ platform: 'direct', type: 'track' })
    expect(detectUrl('http://example.com/tone.wav')).toMatchObject({ platform: 'direct' })
  })

  it('rejects unknown and malformed links', () => {
    expect(detectUrl('').platform).toBe('unknown')
    expect(detectUrl('not a url at all').platform).toBe('unknown')
    expect(detectUrl('https://example.com/page').type).toBe('unknown')
    expect(detectUrl('https://open.spotify.com/track/').platform).toBe('spotify')
    expect(detectUrl('https://open.spotify.com/track/').type).toBe('unknown')
  })
})

describe('audio file helpers', () => {
  it('recognises all supported extensions case-insensitively', () => {
    for (const ext of AUDIO_EXTENSIONS) {
      expect(isAudioFile(`C:\\Music\\Song${ext.toUpperCase()}`)).toBe(true)
    }
    expect(isAudioFile('cover.jpg')).toBe(false)
    expect(isAudioFile('playlist.m3u')).toBe(false)
  })

  it('extracts the audio extension from URLs', () => {
    expect(audioExtension('https://x.test/a.opus?x=1')).toBe('opus')
    expect(audioExtension('https://x.test/page')).toBeNull()
  })
})
