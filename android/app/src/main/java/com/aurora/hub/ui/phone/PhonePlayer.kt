package com.aurora.hub.ui.phone

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.util.Base64
import android.content.pm.ActivityInfo
import android.view.ViewGroup
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Cast
import androidx.compose.material.icons.rounded.List
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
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
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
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
import com.aurora.hub.data.PlayResponse
import com.aurora.hub.data.CastTarget
import com.aurora.hub.ui.common.formatDuration
import com.aurora.hub.ui.theme.AuroraColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PhonePlayerScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val session = viewModel.playerSession
    val context = LocalContext.current
    val activity = context as? Activity

    if (session == null) {
        LaunchedEffect(Unit) { nav.popBackStack() }
        return
    }

    var playData by remember { mutableStateOf<PlayResponse?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var urlIndex by remember { mutableStateOf(0) }
    var player by remember { mutableStateOf<ExoPlayer?>(null) }
    var playing by remember { mutableStateOf(false) }
    var position by remember { mutableLongStateOf(0L) }
    var duration by remember { mutableLongStateOf(0L) }
    var controls by remember { mutableStateOf(true) }
    var showEpisodes by remember { mutableStateOf(false) }
    var showCast by remember { mutableStateOf(false) }
    var castTargets by remember { mutableStateOf<List<CastTarget>>(emptyList()) }
    var castLoading by remember { mutableStateOf(false) }
    var castBusy by remember { mutableStateOf(false) }
    var castError by remember { mutableStateOf<String?>(null) }
    fun refreshCastTargets() {
        castError = null
        castLoading = true
        viewModel.castTargets { result ->
            castLoading = false
            castTargets = result.getOrNull().orEmpty()
            castError = result.exceptionOrNull()?.message
        }
    }
    var didSeek by remember { mutableStateOf(false) }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    DisposableEffect(Unit) {
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose {
            activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    LaunchedEffect(session.token, urlIndex) {
        loading = true
        error = null
        playData = null
        viewModel.repository.play(session.sourceId, session.playId)
            .onSuccess { playData = it }
            .onFailure { error = it.message }
        loading = false
    }

    val urls = playData?.play?.urls ?: emptyList()
    val activeUrl = urls.getOrNull(urlIndex)?.url ?: playData?.play?.url
    val headers = playData?.play?.header ?: playData?.play?.headers ?: emptyMap()

    DisposableEffect(activeUrl, headers) {
        if (activeUrl.isNullOrBlank()) {
            player = null
            return@DisposableEffect onDispose { }
        }
        val dataSource = DefaultHttpDataSource.Factory()
            .setDefaultRequestProperties(headers)
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15000)
            .setReadTimeoutMs(20000)
        val exo = ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSource))
            .build()
        exo.setMediaItem(MediaItem.fromUri(activeUrl))
        exo.prepare()
        exo.playWhenReady = true
        exo.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                playing = isPlaying
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_READY) {
                    duration = (exo.duration.coerceAtLeast(0)) / 1000
                    if (!didSeek) {
                        didSeek = true
                        val start = session.startPosition
                        if (start > 3 && start < duration - 5) exo.seekTo(start * 1000)
                    }
                }
                if (playbackState == Player.STATE_ENDED) {
                    if (state.settings.playback.autoPlayNext && session.hasNext) {
                        viewModel.advancePlayer(session)
                    }
                }
            }

            override fun onPlayerError(playerError: androidx.media3.common.PlaybackException) {
                error = "播放失败：${playerError.localizedMessage ?: "线路不可用"}"
            }
        })
        player = exo
        onDispose {
            runCatching {
                if (duration > 0) savePosition(viewModel, session, exo.currentPosition / 1000, duration)
            }
            exo.release()
            if (player === exo) player = null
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
            if (exo.isPlaying && exo.duration > 0) {
                savePosition(viewModel, session, exo.currentPosition / 1000, exo.duration / 1000)
            }
        }
    }

    LaunchedEffect(session.token) {
        didSeek = false
    }

    LaunchedEffect(controls, playing) {
        if (controls && playing) {
            delay(3500)
            controls = false
        }
    }

    BackHandler { nav.popBackStack() }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    useController = false
                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
                    player = player
                }
            },
            update = { view ->
                view.player = player
            },
            modifier = Modifier.fillMaxSize(),
        )

        Box(
            Modifier
                .fillMaxSize()
                .pointerInput(Unit) {
                    detectTapGestures { controls = !controls }
                },
        )

        if (controls) {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color.Black.copy(alpha = 0.72f),
                            0.26f to Color.Transparent,
                            0.72f to Color.Transparent,
                            1f to Color.Black.copy(alpha = 0.85f),
                        ),
                    ),
            ) {
                Row(
                    Modifier
                        .align(Alignment.TopStart)
                        .statusBarsPadding()
                        .fillMaxWidth()
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = { nav.popBackStack() }) {
                        Icon(Icons.Rounded.ArrowBack, "返回", tint = Color.White)
                    }
                    Column(Modifier.weight(1f)) {
                        Text(session.detail.vodName, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(session.episodeName, color = Color.White.copy(alpha = 0.6f), fontSize = 9.sp, maxLines = 1)
                    }
                    IconButton(onClick = {
                        showCast = true
                        refreshCastTargets()
                    }) {
                        Icon(Icons.Rounded.Cast, "投屏", tint = Color.White)
                    }
                    IconButton(onClick = { showEpisodes = true }) {
                        Icon(Icons.Rounded.List, "选集", tint = Color.White)
                    }
                }

                if (loading) {
                    CircularProgressIndicator(
                        color = AuroraColors.Gold,
                        strokeWidth = 2.dp,
                        modifier = Modifier.align(Alignment.Center).size(34.dp),
                    )
                } else if (error != null) {
                    Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(error ?: "", color = Color.White.copy(alpha = 0.72f), fontSize = 11.sp)
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "重试",
                            color = AuroraColors.GoldLight,
                            fontSize = 11.sp,
                            modifier = Modifier.clickable { viewModel.switchPlayerEpisode(session, session.lineIndex, session.episodeIndex) },
                        )
                    }
                } else if (player != null) {
                    Box(
                        Modifier
                            .align(Alignment.Center)
                            .size(68.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.4f))
                            .clickable {
                                if (player!!.isPlaying) player!!.pause() else player!!.play()
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            if (playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                            if (playing) "暂停" else "播放",
                            tint = Color.White,
                            modifier = Modifier.size(36.dp),
                        )
                    }
                }

                Column(
                    Modifier
                        .align(Alignment.BottomCenter)
                        .navigationBarsPadding()
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 10.dp),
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
                            inactiveTrackColor = Color.White.copy(alpha = 0.22f),
                        ),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(formatDuration(position), color = Color.White.copy(alpha = 0.8f), fontSize = 9.sp)
                        Text(" / ${formatDuration(duration)}", color = Color.White.copy(alpha = 0.45f), fontSize = 9.sp)
                        Spacer(Modifier.weight(1f))
                        if (session.hasNext) {
                            IconButton(onClick = { viewModel.advancePlayer(session) }) {
                                Icon(Icons.Rounded.SkipNext, "下一集", tint = Color.White)
                            }
                        }
                    }
                }
            }
        }

    }

    if (showCast) {
        ModalBottomSheet(
            onDismissRequest = { showCast = false },
            containerColor = AuroraColors.Surface,
        ) {
            Column(Modifier.padding(horizontal = 18.dp).navigationBarsPadding()) {
                Text("投屏到电视", color = AuroraColors.Ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    "请让手机和接收设备连接同一网络。",
                    color = AuroraColors.Muted2,
                    fontSize = 9.sp,
                    modifier = Modifier.padding(top = 4.dp, bottom = 12.dp),
                )
                TextButton(onClick = {
                    try {
                        context.startActivity(Intent(Settings.ACTION_CAST_SETTINGS))
                        showCast = false
                    } catch (_: android.content.ActivityNotFoundException) {
                        castError = "此设备没有系统投屏入口，请从快捷设置检查是否支持无线显示。"
                    }
                }) {
                    Icon(Icons.Rounded.Cast, null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(10.dp))
                    Text("系统投屏 / 无线显示", fontSize = 14.sp)
                }
                if (castLoading) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(color = AuroraColors.Gold, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(10.dp))
                        Text("正在搜索电视…", color = AuroraColors.Muted, fontSize = 10.sp)
                    }
                } else if (castTargets.isEmpty()) {
                    Text(
                        "没有发现 DLNA 或极光影视接收器。",
                        color = AuroraColors.Muted2,
                        fontSize = 10.sp,
                        lineHeight = 17.sp,
                    )
                } else {
                    LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false)) {
                      items(castTargets, key = { it.id }) { target ->
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(9.dp))
                                .clickable(enabled = !castBusy) {
                                    val direct = activeUrl ?: return@clickable
                                    val hls = playData?.play?.flag == "hls" || direct.contains(".m3u8", ignoreCase = true)
                                    val hub = viewModel.repository.baseUrl.orEmpty()
                                    val lanMedia = if (target.protocol == "dlna" && headers.isNotEmpty() &&
                                        hub.isNotBlank() && Uri.parse(hub).host !in setOf("localhost", "127.0.0.1", "::1")
                                    ) {
                                        val encoded = Base64.encodeToString(com.google.gson.Gson().toJson(headers).toByteArray(), Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
                                        "${hub.trimEnd('/')}/api/proxy?url=${Uri.encode(direct)}&h=${Uri.encode(encoded)}"
                                    } else direct
                                    castBusy = true
                                    castError = null
                                    viewModel.castSend(
                                        targetId = target.id,
                                        url = lanMedia,
                                        headers = headers,
                                        title = session.detail.vodName,
                                        episode = session.episodeName,
                                        poster = session.detail.vodPic,
                                        position = position,
                                        hls = hls,
                                    ) { result ->
                                        castBusy = false
                                        result.onSuccess {
                                            player?.pause()
                                            showCast = false
                                            android.widget.Toast.makeText(context, "已投屏到 ${target.name}", android.widget.Toast.LENGTH_SHORT).show()
                                        }.onFailure {
                                            castError = it.message ?: "投屏失败"
                                        }
                                    }
                                }
                                .padding(vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(Icons.Rounded.Cast, null, tint = AuroraColors.Gold, modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(target.name, color = AuroraColors.Ink, fontSize = 12.sp)
                                Text(if (target.protocol == "dlna") "DLNA · 内置接收器" else "极光影视 · APP 接收器", color = AuroraColors.Muted, fontSize = 11.sp)
                            }
                            Text(if (castBusy) "发送中…" else "投屏", color = AuroraColors.GoldLight, fontSize = 10.sp)
                        }
                    }
                }
                }
                if (!castLoading && !castBusy) TextButton(onClick = { refreshCastTargets() }) { Text("重新搜索") }
                castError?.let { Text(it, color = AuroraColors.Danger, fontSize = 12.sp) }
                Spacer(Modifier.height(16.dp))
            }
        }
    }

    if (showEpisodes) {
        ModalBottomSheet(
            onDismissRequest = { showEpisodes = false },
            sheetState = sheetState,
            containerColor = AuroraColors.Surface,
        ) {
            Column(Modifier.padding(horizontal = 18.dp).navigationBarsPadding()) {
                Text("选集", color = AuroraColors.Ink, fontSize = 18.sp)
                Spacer(Modifier.height(8.dp))
                val lines = session.detail.playSources
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    lines.forEachIndexed { index, line ->
                        Text(
                            line.name,
                            color = if (index == session.lineIndex) AuroraColors.GoldInk else AuroraColors.Muted,
                            fontSize = 10.sp,
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(if (index == session.lineIndex) AuroraColors.Gold else Color.White.copy(alpha = 0.05f))
                                .clickable { viewModel.switchPlayerEpisode(session, index, 0) }
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))
                val currentEpisodes: List<com.aurora.hub.data.Episode> =
                    session.detail.playSources.getOrNull(session.lineIndex)?.episodes ?: emptyList()
                LazyColumn(Modifier.height(280.dp)) {
                    items(currentEpisodes, key = { it.playId }) { episode: com.aurora.hub.data.Episode ->
                        val index = currentEpisodes.indexOf(episode)
                        Text(
                            episode.name,
                            color = if (index == session.episodeIndex) AuroraColors.GoldLight else AuroraColors.InkDim,
                            fontSize = 11.sp,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    viewModel.switchPlayerEpisode(session, session.lineIndex, index)
                                    showEpisodes = false
                                }
                                .padding(vertical = 11.dp),
                        )
                    }
                }
            }
        }
    }
}

private fun savePosition(viewModel: AppViewModel, session: com.aurora.hub.data.PlayerSession, position: Long, duration: Long) {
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
