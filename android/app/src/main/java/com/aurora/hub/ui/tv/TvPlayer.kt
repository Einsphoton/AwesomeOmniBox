package com.aurora.hub.ui.tv

import android.app.Activity
import android.content.Context
import android.view.ViewGroup
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.FastForward
import androidx.compose.material.icons.rounded.FastRewind
import androidx.compose.material.icons.rounded.List
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.zIndex
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import androidx.navigation.NavHostController
import com.aurora.hub.AppViewModel
import com.aurora.hub.data.HistoryRequest
import com.aurora.hub.data.PlayerSession
import com.aurora.hub.ui.common.formatDuration
import com.aurora.hub.ui.theme.AuroraColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

@Composable
fun TvPlayerScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val session = viewModel.playerSession
    val context = LocalContext.current
    val activity = context as? Activity
    if (session == null) {
        LaunchedEffect(Unit) { nav.popBackStack() }
        return
    }

    var player by remember { mutableStateOf<ExoPlayer?>(null) }
    var playing by remember { mutableStateOf(false) }
    var position by remember { mutableLongStateOf(0L) }
    var duration by remember { mutableLongStateOf(0L) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var showEpisodes by remember { mutableStateOf(false) }
    var didSeek by remember { mutableStateOf(false) }
    val playFocus = remember { FocusRequester() }

    DisposableEffect(Unit) {
        activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose { activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }

    DisposableEffect(Unit) {
        onDispose {
            player?.release()
            player = null
        }
    }

    LaunchedEffect(session.token) {
        player?.release()
        player = null
        error = null
        loading = true
        didSeek = false
        viewModel.repository.play(session.sourceId, session.playId)
            .onSuccess { response ->
                val active = response.play.urls.firstOrNull()?.url ?: response.play.url
                if (active.isNullOrBlank()) {
                    error = "这条线路没有返回可播放的直链"
                    loading = false
                    return@onSuccess
                }
                player?.release()
                val headers = response.play.header ?: response.play.headers ?: emptyMap()
                val source = DefaultHttpDataSource.Factory()
                    .setDefaultRequestProperties(headers)
                    .setAllowCrossProtocolRedirects(true)
                    .setConnectTimeoutMs(15000)
                    .setReadTimeoutMs(20000)
                val exo = ExoPlayer.Builder(context)
                    .setMediaSourceFactory(DefaultMediaSourceFactory(source))
                    .build()
                exo.setMediaItem(MediaItem.fromUri(active))
                exo.prepare()
                exo.playWhenReady = true
                exo.addListener(object : Player.Listener {
                    override fun onIsPlayingChanged(isPlaying: Boolean) { playing = isPlaying }
                    override fun onPlaybackStateChanged(playbackState: Int) {
                        if (playbackState == Player.STATE_READY) {
                            duration = exo.duration.coerceAtLeast(0) / 1000
                            loading = false
                            if (!didSeek) {
                                didSeek = true
                                if (session.startPosition > 3 && session.startPosition < duration - 5) exo.seekTo(session.startPosition * 1000)
                                runCatching { playFocus.requestFocus() }
                            }
                        }
                        if (playbackState == Player.STATE_ENDED && state.settings.playback.autoPlayNext && session.hasNext) {
                            viewModel.advancePlayer(session)
                        }
                    }
                    override fun onPlayerError(playerError: androidx.media3.common.PlaybackException) {
                        error = "播放失败：${playerError.localizedMessage ?: "线路不可用"}"
                        loading = false
                    }
                })
                player = exo
            }
            .onFailure {
                error = it.message
                loading = false
            }
    }

    LaunchedEffect(player) {
        while (isActive) {
            player?.let {
                position = it.currentPosition.coerceAtLeast(0) / 1000
                duration = it.duration.coerceAtLeast(0) / 1000
            }
            delay(500)
        }
    }

    LaunchedEffect(player, session.playId) {
        while (isActive) {
            delay(5000)
            val exo = player ?: continue
            if (exo.isPlaying && exo.duration > 0) saveProgress(viewModel, session, exo.currentPosition / 1000, exo.duration / 1000)
        }
    }

    BackHandler {
        if (showEpisodes) showEpisodes = false else nav.popBackStack()
    }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    useController = false
                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
                }
            },
            update = { it.player = player },
            modifier = Modifier.fillMaxSize(),
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(0f to Color.Black.copy(alpha = 0.75f), 0.24f to Color.Transparent, 0.7f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.9f)),
            ),
        )

        Row(
            Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 22.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TvIconButton(Icons.Rounded.ArrowBack, "返回") { nav.popBackStack() }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(session.detail.vodName, color = Color.White, fontSize = 17.sp, fontFamily = FontFamily.Serif, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(session.episodeName, color = Color.White.copy(alpha = 0.6f), fontSize = 10.sp)
            }
            Text("AURORA TV", color = AuroraColors.Gold, fontSize = 8.sp, letterSpacing = 3.sp)
        }

        if (loading) Box(Modifier.align(Alignment.Center)) { TvLoading("正在加载线路…") }
        if (error != null) {
            Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(error ?: "", color = Color.White.copy(alpha = 0.75f), fontSize = 12.sp)
                Spacer(Modifier.height(12.dp))
                TvActionButton("重试") { viewModel.switchPlayerEpisode(session, session.lineIndex, session.episodeIndex) }
            }
        }

        Column(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 40.dp, vertical = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(formatDuration(position), color = Color.White.copy(alpha = 0.8f), fontSize = 10.sp)
                Spacer(Modifier.width(12.dp))
                Box(Modifier.weight(1f).height(3.dp).clip(RoundedCornerShape(3.dp)).background(Color.White.copy(alpha = 0.2f))) {
                    val fraction = if (duration > 0) (position.toFloat() / duration).coerceIn(0f, 1f) else 0f
                    Box(Modifier.fillMaxWidth(fraction).height(3.dp).background(AuroraColors.Gold))
                }
                Spacer(Modifier.width(12.dp))
                Text(formatDuration(duration), color = Color.White.copy(alpha = 0.5f), fontSize = 10.sp)
            }
            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                TvIconButton(Icons.Rounded.FastRewind, "后退十秒") {
                    player?.let { it.seekTo((it.currentPosition - 10000).coerceAtLeast(0)) }
                }
                TvIconButton(
                    icon = if (playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                    label = if (playing) "暂停" else "播放",
                    large = true,
                    modifier = Modifier.focusRequester(playFocus),
                ) {
                    player?.let { if (it.isPlaying) it.pause() else it.play() }
                }
                TvIconButton(Icons.Rounded.FastForward, "前进十秒") {
                    player?.let { it.seekTo((it.currentPosition + 10000).coerceAtMost(it.duration)) }
                }
                if (session.hasNext) {
                    TvIconButton(Icons.Rounded.SkipNext, "下一集") { viewModel.advancePlayer(session) }
                }
                TvIconButton(Icons.Rounded.List, "选集") { showEpisodes = !showEpisodes }
                Spacer(Modifier.width(8.dp))
                Text("按返回退出 · 按确认播放/暂停", color = Color.White.copy(alpha = 0.42f), fontSize = 9.sp)
            }
        }

        if (showEpisodes) {
            Column(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth().zIndex(5f)
                    .background(Color(0xFF0B0D12))
                    .padding(horizontal = 40.dp, vertical = 26.dp),
            ) {
                Text("选集 · ${session.detail.vodName}", color = AuroraColors.Ink, fontSize = 15.sp, fontFamily = FontFamily.Serif)
                Spacer(Modifier.height(10.dp))
                val episodes = session.episodes
                LazyRow(contentPadding = PaddingValues(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    itemsIndexed<com.aurora.hub.data.Episode>(episodes) { index: Int, episode: com.aurora.hub.data.Episode ->
                        TvEpisodeChip(
                            name = "${index + 1}. ${episode.name}",
                            active = index == session.episodeIndex,
                        ) {
                            viewModel.switchPlayerEpisode(session, session.lineIndex, index)
                            showEpisodes = false
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TvIconButton(
    icon: ImageVector,
    label: String,
    large: Boolean = false,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.1f else 1f, label = "tvIcon")
    Box(
        modifier
            .scale(scale)
            .size(if (large) 58.dp else 44.dp)
            .clip(CircleShape)
            .background(if (focused) AuroraColors.Gold else Color.White.copy(alpha = 0.12f))
            .border(2.dp, if (focused) AuroraColors.GoldLight else Color.Transparent, CircleShape)
            .onFocusChanged { focused = it.isFocused }
            .clickable { onClick() },
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, label, tint = if (focused) AuroraColors.GoldInk else Color.White, modifier = Modifier.size(if (large) 32.dp else 20.dp))
    }
}

@Composable
private fun TvEpisodeChip(name: String, active: Boolean, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Text(
        name,
        color = if (active) AuroraColors.GoldLight else AuroraColors.InkDim,
        fontSize = 9.5.sp,
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(if (active) AuroraColors.Gold.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.06f))
            .border(1.dp, if (focused) AuroraColors.Gold else Color.Transparent, RoundedCornerShape(6.dp))
            .onFocusChanged { focused = it.isFocused }
            .clickable { onClick() }
            .padding(horizontal = 11.dp, vertical = 8.dp),
    )
}

private fun saveProgress(viewModel: AppViewModel, session: PlayerSession, position: Long, duration: Long) {
    if (position < 1000 || duration <= 0) return
    viewModel.saveHistory(
        HistoryRequest(
            sourceId = session.sourceId,
            sourceName = session.detail.sourceName ?: "",
            vod = session.detail.toVod(),
            episodeName = session.episodeName,
            playId = session.playId,
            sourceIndex = session.lineIndex,
            episodeIndex = session.episodeIndex,
            position = position,
            duration = duration,
        ),
    )
}
