package com.aurora.hub.cast

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

data class CastRequest(
    val url: String = "",
    val headers: Map<String, String> = emptyMap(),
    val title: String = "正在播放",
    val episode: String = "",
    val poster: String = "",
    val position: Long = 0,
    val target: String = "",
)

object CastBus {
    private val state = MutableStateFlow<CastRequest?>(null)
    val request = state.asStateFlow()

    fun emit(request: CastRequest) {
        state.value = request
    }

    fun clear() {
        state.value = null
    }
}
