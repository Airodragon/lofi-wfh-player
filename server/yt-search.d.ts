declare module 'yt-search' {
  interface VideoResult {
    videoId: string
    seconds: number
    live: boolean
    title?: string
    author?: { name?: string }
    thumbnail?: string
  }

  interface SearchResult {
    videos: VideoResult[]
  }

  function yts(query: string): Promise<SearchResult>
  export default yts
}
