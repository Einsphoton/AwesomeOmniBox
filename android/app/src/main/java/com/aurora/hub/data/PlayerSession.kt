package com.aurora.hub.data

data class PlayerSession(
    val detail: DetailVod,
    val sourceId: String,
    val lineIndex: Int,
    val episodeIndex: Int,
    val playId: String,
    val episodeName: String,
    val startPosition: Long = 0,
    val token: Int = 0,
) {
    val line: PlaySource? get() = detail.playSources.getOrNull(lineIndex)
    val episodes: List<Episode> get() = line?.episodes ?: emptyList()
    val hasNext: Boolean get() = episodeIndex + 1 < episodes.size
    fun next(): PlayerSession? {
        val next = episodes.getOrNull(episodeIndex + 1) ?: return null
        return copy(
            episodeIndex = episodeIndex + 1,
            playId = next.playId,
            episodeName = next.name,
            startPosition = 0,
            token = token + 1,
        )
    }
}
