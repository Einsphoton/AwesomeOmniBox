package com.aurora.hub.ui.tv

import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Forward10
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Replay10
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.aurora.hub.cast.CastRequest
import com.aurora.hub.ui.common.formatDuration
import com.aurora.hub.ui.theme.AuroraColors
import kotlinx.coroutines.delay

@Composable
fun TvCastPlayer(request: CastRequest, onExit: () -> Unit) {
    var player by remember { mutableStateOf<ExoPlayer?>(null) }
    var playing by remember { mutableStateOf(false) }
    var position by remember { mutableLongStateOf(0L) }
    var duration by remember { mutableLongStateOf(0L) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var controls by remember { mutableStateOf(true) }
    val context = androidx.compose.ui.platform.LocalContext.current

    BackHandler { onExit() }

    LaunchedEffect(request) {
        error = null
        loading = true
        val source = DefaultHttpDataSource.Factory()
            .setUserAgent("Aurora-TV/1.0")
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(20_000)
            .setAllowCrossProtocolRedirects(true)
            .setDefaultRequestProperties(request.headers)
        val exo = ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(source))
            .build()
        player = exo
        exo.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                when (state) {
                    Player.STATE_READY -> {
                        loading = false
                        duration = (exo.duration.coerceAtLeast(0)) / 1000
                        if (request.position > 0) {
                            exo.seekTo(request.position * 1000)
                        }
                    }
                    Player.STATE_ENDED -> onExit()
                }
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                playing = isPlaying
            }

            override fun onPlayerError(playerError: androidx.media3.common.PlaybackException) {
                loading = false
                error = playerError.message ?: "无法播放该投屏地址"
            }
        })
        exo.setMediaItem(MediaItem.fromUri(request.url))
        exo.prepare()
        exo.playWhenReady = true
    }

    DisposableEffect(Unit) {
        onDispose {
            player?.release()
            player = null
        }
    }

    LaunchedEffect(player) {
        while (true) {
            val exo = player ?: break
            position = exo.currentPosition.coerceAtLeast(0) / 1000
            duration = exo.duration.coerceAtLeast(0) / 1000
            delay(500)
        }
    }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            factory = { context ->
                PlayerView(context).apply {
                    useController = false
                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
                }
            },
            update = { view -> view.player = player },
            modifier = Modifier.fillMaxSize(),
        )

        Box(
            Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        0f to Color.Black.copy(alpha = 0.66f),
                        0.3f to Color.Transparent,
                        0.7f to Color.Transparent,
                        1f to Color.Black.copy(alpha = 0.82f),
                    ),
                ),
        )

        Row(
            Modifier.statusBarsPadding().fillMaxWidth().padding(horizontal = 32.dp, vertical = 20.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onExit) {
                Icon(Icons.Rounded.ArrowBack, "退出投屏", tint = Color.White, modifier = Modifier.size(26.dp))
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(request.title, color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(request.episode.ifBlank { "投屏播放" }, color = Color.White.copy(alpha = 0.6f), fontSize = 10.sp)
            }
            Text("AURORA CAST · 电视直连片源", color = AuroraColors.Gold, fontSize = 9.sp, letterSpacing = 2.sp)
        }

        if (loading) {
            Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                CircularProgressIndicator(color = AuroraColors.Gold, strokeWidth = 2.dp, modifier = Modifier.size(34.dp))
                Spacer(Modifier.height(12.dp))
                Text("正在从片源加载…", color = Color.White.copy(alpha = 0.65f), fontSize = 11.sp)
            }
        }

        error?.let { message ->
            Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("投屏播放失败", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(8.dp))
                Text(message, color = Color.White.copy(alpha = 0.62f), fontSize = 11.sp)
                Spacer(Modifier.height(14.dp))
                TvActionButton("返回", primary = true) { onExit() }
            }
        }

        Box(
            Modifier
                .align(Alignment.Center)
                .size(if (controls) 76.dp else 0.dp)
                .clip(CircleShape)
                .background(Color.Black.copy(alpha = 0.42f)),
            contentAlignment = Alignment.Center,
        ) {
            if (controls && error == null) {
                IconButton(onClick = { player?.let { if (it.isPlaying) it.pause() else it.play() } }) {
                    Icon(
                        if (playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                        if (playing) "暂停" else "播放",
                        tint = Color.White,
                        modifier = Modifier.size(38.dp),
                    )
                }
            }
        }

        if (controls) {
            Column(
                Modifier
                    .align(Alignment.BottomCenter)
                    .navigationBarsPadding()
                    .fillMaxWidth()
                    .padding(horizontal = 42.dp, vertical = 22.dp),
            ) {
                Slider(
                    value = position.coerceIn(0L, duration.coerceAtLeast(1L)).toFloat(),
                    onValueChange = { value ->
                        position = value.toLong()
                        player?.seekTo(value.toLong() * 1000)
                    },
                    valueRange = 0f..duration.coerceAtLeast(1L).toFloat(),
                    colors = SliderDefaults.colors(
                        thumbColor = AuroraColors.Gold,
                        activeTrackColor = AuroraColors.Gold,
                        inactiveTrackColor = Color.White.copy(alpha = 0.24f),
                    ),
                )
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text(formatDuration(position), color = Color.White.copy(alpha = 0.82f), fontSize = 11.sp)
                    Text("/ ${formatDuration(duration)}", color = Color.White.copy(alpha = 0.45f), fontSize = 11.sp)
                    Spacer(Modifier.weight(1f))
                    IconButton(onClick = { player?.seekTo((position - 10).coerceAtLeast(0) * 1000) }) {
                        Icon(Icons.Rounded.Replay10, "后退10秒", tint = Color.White)
                    }
                    IconButton(onClick = { player?.let { if (it.isPlaying) it.pause() else it.play() } }) {
                        Icon(if (playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, "播放/暂停", tint = AuroraColors.Gold, modifier = Modifier.size(30.dp))
                    }
                    IconButton(onClick = { player?.seekTo((position + 10) * 1000) }) {
                        Icon(Icons.Rounded.Forward10, "前进10秒", tint = Color.White)
                    }
                    TvActionButton("停止投屏", primary = false) { onExit() }
                }
            }
        }
    }
}
