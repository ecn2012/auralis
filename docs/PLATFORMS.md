# Platform integrations

Auralis can resolve links from **Spotify**, **YouTube Music**, **SoundCloud**, **Apple Music**, **Audiomack** and **direct audio URLs**, and import the metadata into your library.

> **The rule is simple:** Auralis plays audio you own. It does not download, decrypt or extract audio from streaming services. Streams from those services are marked **stream-only** in your library: they show metadata and lyrics, and the play button opens the original link in the official app or browser for authorised playback.

## Importing a link

1. Go to **Import Music** (or **Online Music**) and paste a link.
2. Auralis detects the service and resolves the content:
   - Without credentials it uses public oEmbed metadata or information from the URL.
   - With platform credentials (below) it performs full API lookups, including playlists, albums and search.
3. Review the preview and choose **Import** (single track) or **Import playlist/album**.
4. Stream-only tracks appear in your library with a link badge. Pressing play opens the source, and a note explains why.

## Service-by-service

### Spotify

| | |
| --- | --- |
| Credentials | `AURALIS_SPOTIFY_CLIENT_ID` (no secret needed — OAuth 2.0 Authorization Code + PKCE) |
| Without credentials | Track/album/playlist/artist links are detected. Public oEmbed gives the track title. Importable as a stream-only link. |
| With credentials | Resolve tracks, albums, playlists (track list from the Spotify Web API) and artist pages; search Spotify songs. |
| Playback / downloads | **Not supported.** Protected audio. Opens in Spotify. |

Setup: create an app at <https://developer.spotify.com/dashboard>, copy the Client ID to `.env`, add `http://127.0.0.1:8888/callback` as a redirect URI, then connect on **Connected Platforms**. Development-mode Spotify apps are limited to the app owner and a small allow-list of users — that is a Spotify restriction.

### YouTube Music (YouTube Data API v3)

| | |
| --- | --- |
| Credentials | `AURALIS_GOOGLE_CLIENT_ID`, `AURALIS_GOOGLE_CLIENT_SECRET` (Google OAuth 2.0 + PKCE) |
| Without credentials | Video links and playlists are detected; public oEmbed gives the video title. Importable as a stream-only link. |
| With credentials | Playlists, channels and videos via YouTube Data API v3; search. |
| Playback / downloads | **Not supported.** YouTube does not offer a separate YouTube Music API, and its streams are protected. Opens in YouTube Music. |

Setup: enable **YouTube Data API v3** in <https://console.cloud.google.com>, create an OAuth client of type *Desktop app* with `http://127.0.0.1:8888/callback` as a redirect URI, add the values to `.env`.

### SoundCloud

| | |
| --- | --- |
| Credentials | `AURALIS_SOUNDCLOUD_CLIENT_ID`, `AURALIS_SOUNDCLOUD_CLIENT_SECRET` |
| Without credentials | Track metadata is read from SoundCloud's public oEmbed endpoint. |
| With credentials | Track and playlist metadata, search, profile. |
| Playback / downloads | **Not supported.** Opens in SoundCloud. |

Setup: create an app at <https://soundcloud.com/you/apps> and copy the client ID and secret.

### Apple Music

| | |
| --- | --- |
| Credentials | `AURALIS_APPLE_MUSIC_DEVELOPER_TOKEN` (MusicKit developer token) |
| Without credentials | Song, album and playlist links are parsed; the title comes from the URL slug. |
| With credentials | Read-only Apple Music API catalog lookup for songs, albums, playlists and search. |
| Playback / downloads | **Not supported.** Opens in Apple Music. |

Setup: follow Apple's guide to generating a developer token (<https://developer.apple.com/documentation/applemusicapi/generating_developer_tokens>) and put the token in `.env`. Tokens expire, so renew it when Apple Music lookups start failing. The storefront defaults to `us`; change it with `AURALIS_APPLE_MUSIC_STOREFRONT`.

### Audiomack

| | |
| --- | --- |
| Credentials | None — Audiomack has no public API used here. |
| What works | Links are recognised and saved as links that open in Audiomack. |
| Playback / downloads | **Not supported.** |

### Direct audio links

Any `http(s)://` URL that ends in `.mp3`, `.wav`, `.flac`, `.m4a`, `.aac`, `.ogg` or `.opus` (ignoring query strings) is treated as a direct audio link.

- Auralis verifies it with a small range request before offering it.
- Use **Downloads** to save it to `Music\Auralis Downloads` and add it to your library.
- Only download audio you have the right to save.

## OAuth flow and tokens

Connections use OAuth with PKCE and a loopback redirect (`http://127.0.0.1:8888/callback`) opened in a separate Auralis window. Access and refresh tokens are stored in the local database, encrypted with Electron `safeStorage` (Windows DPAPI) when available. Tokens are never sent to the Auralis sync server.

Disconnect any platform from **Connected Platforms**; this deletes its stored tokens.

## Limitations

- Platform credentials are **yours**: Auralis ships with none, and without them only public metadata is available.
- Streaming playback and downloads for Spotify, YouTube, SoundCloud, Apple Music and Audiomack are intentionally not implemented.
- Service APIs change; if a lookup fails, update Auralis or check the service's developer status.
- You must respect each service's terms of service and your local law.
