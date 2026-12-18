package com.aurora.hub.ui.common

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.SubcomposeAsyncImage
import coil.compose.SubcomposeAsyncImageContent
import coil.request.ImageRequest
import com.aurora.hub.data.validRating
import com.aurora.hub.data.VodItem
import com.aurora.hub.ui.theme.AuroraColors
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

fun imageUrl(path: String?, base: String?, proxy: Boolean): String? {
    if (path.isNullOrBlank()) return null
    if (path.startsWith("data:")) return path
    if (base == null) return path
    if (path.startsWith("/")) return base.trimEnd('/') + path
    if (!path.startsWith("http")) return path
    if (!proxy) return path
    return base.trimEnd('/') + "/api/image?url=" + URLEncoder.encode(path, "UTF-8")
}

fun formatDuration(seconds: Long): String {
    if (seconds <= 0) return "0:00"
    val total = seconds.toInt()
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

fun formatRelative(iso: String?): String {
    if (iso.isNullOrBlank()) return ""
    return runCatching {
        val parser = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        val date = parser.parse(iso.replace(Regex("\\.[0-9]+Z$"), "Z")) ?: return ""
        val diff = System.currentTimeMillis() - date.time
        val minute = 60_000L
        when {
            diff < minute -> "刚刚"
            diff < 60 * minute -> "${diff / minute} 分钟前"
            diff < 24 * 60 * minute -> "${diff / (60 * minute)} 小时前"
            else -> SimpleDateFormat("MM月dd日", Locale.CHINA).format(Date(date.time))
        }
    }.getOrDefault("")
}

@Composable
fun AuroraImage(
    url: String?,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Crop,
    fallbackText: String = "",
) {
    if (url.isNullOrBlank()) {
        ImageFallback(text = fallbackText, modifier = modifier)
        return
    }
    SubcomposeAsyncImage(
        model = ImageRequest.Builder(LocalContext.current).data(url).crossfade(true).build(),
        contentDescription = contentDescription,
        contentScale = contentScale,
        modifier = modifier,
        loading = {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(Brush.linearGradient(listOf(Color(0xFF12151B), Color(0xFF1B2029), Color(0xFF12151B)))),
            )
        },
        error = { ImageFallback(text = fallbackText, modifier = Modifier.fillMaxSize()) },
        success = { SubcomposeAsyncImageContent() },
    )
}

@Composable
private fun ImageFallback(text: String, modifier: Modifier = Modifier) {
    val seed = (text.ifBlank { "A" }.firstOrNull()?.code ?: 65)
    val hue = (seed * 37) % 360
    Box(
        modifier = modifier.background(
            Brush.linearGradient(
                listOf(
                    Color.hsl(hue.toFloat(), 0.28f, 0.10f),
                    Color.hsl(((hue + 48) % 360).toFloat(), 0.30f, 0.22f),
                ),
            ),
        ),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text.take(2).ifBlank { "极" },
            color = Color.White.copy(alpha = 0.28f),
            fontSize = 28.sp,
            fontFamily = androidx.compose.ui.text.font.FontFamily.Serif,
        )
    }
}

@Composable
fun VodPoster(
    vod: VodItem,
    baseUrl: String?,
    imageProxy: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: Int = 136,
    showSource: Boolean = false,
    onFocused: ((VodItem) -> Unit)? = null,
) {
    Column(
        modifier = modifier
            .width(width.dp)
            .clickable { onClick() },
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RoundedCornerShape(10.dp))
                .background(AuroraColors.SurfaceHigh),
        ) {
            AuroraImage(
                url = imageUrl(vod.vodPic, baseUrl, imageProxy),
                contentDescription = vod.vodName,
                modifier = Modifier.fillMaxSize(),
                fallbackText = vod.vodName,
            )
            Box(
                Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0.45f to Color.Transparent,
                            1f to Color.Black.copy(alpha = 0.75f),
                        ),
                    ),
            )
            if (vod.score.validRating() != null) {
                Row(
                    Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp)
                        .clip(RoundedCornerShape(4.dp))
                        .background(Color.Black.copy(alpha = 0.62f))
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Rounded.Star, null, tint = AuroraColors.GoldLight, modifier = Modifier.size(9.dp))
                    Spacer(Modifier.width(2.dp))
                    Text(vod.score ?: "", color = AuroraColors.GoldLight, fontSize = 9.sp)
                }
            }
            vod.remarks?.takeIf { it.isNotBlank() }?.let {
                Text(
                    it,
                    color = Color.White.copy(alpha = 0.8f),
                    fontSize = 8.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(7.dp),
                )
            }
        }
        Spacer(Modifier.height(7.dp))
        Text(
            vod.vodName,
            color = AuroraColors.Ink,
            fontSize = 12.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.titleMedium,
        )
        Text(
            listOfNotNull(vod.year, vod.typeName).joinToString(" · ").ifBlank { vod.subtitle ?: " " },
            color = AuroraColors.Muted,
            fontSize = 9.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (showSource && !vod.sourceName.isNullOrBlank()) {
            Text(vod.sourceName ?: "", color = AuroraColors.Muted2, fontSize = 8.sp, maxLines = 1)
        }
    }
}

@Composable
fun LoadingPane(label: String = "正在加载…", modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.fillMaxWidth().padding(60.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        CircularProgressIndicator(color = AuroraColors.Gold, strokeWidth = 2.dp, modifier = Modifier.size(26.dp))
        Text(label, color = AuroraColors.Muted, fontSize = 12.sp)
    }
}

@Composable
fun EmptyPane(
    title: String,
    description: String = "",
    action: (@Composable () -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier.fillMaxWidth().padding(46.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            Modifier
                .size(56.dp)
                .clip(CircleShape)
                .background(AuroraColors.Gold.copy(alpha = 0.08f))
                .border(1.dp, AuroraColors.Line, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Outlined.Inbox, null, tint = AuroraColors.Gold, modifier = Modifier.size(24.dp))
        }
        Text(title, color = AuroraColors.Ink, fontSize = 17.sp, style = MaterialTheme.typography.titleMedium)
        if (description.isNotBlank()) {
            Text(description, color = AuroraColors.Muted, fontSize = 11.sp, lineHeight = 18.sp)
        }
        action?.invoke()
    }
}

@Composable
fun ErrorPane(message: String, onRetry: (() -> Unit)? = null) {
    EmptyPane(
        title = "加载失败",
        description = message,
        action = onRetry?.let {
            {
                androidx.compose.material3.Button(onClick = it) { Text("重试") }
            }
        },
    )
}

/** Focus-aware scale + glow for TV cards. */
@Composable
fun rememberTvFocus(): Pair<Boolean, MutableInteractionSource> {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    return focused to interaction
}

@Composable
fun TvFocusModifier(
    interaction: MutableInteractionSource,
    pressedScale: Float = 1.08f,
): Modifier {
    val focused by interaction.collectIsFocusedAsState()
    val scale by animateFloatAsState(if (focused) pressedScale else 1f, tween(160), label = "tvScale")
    return Modifier
        .graphicsLayer { scaleX = scale; scaleY = scale }
        .then(
            if (focused) {
                Modifier.border(2.dp, AuroraColors.Gold, RoundedCornerShape(12.dp))
            } else {
                Modifier.border(1.dp, AuroraColors.Line, RoundedCornerShape(12.dp))
            },
        )
}
