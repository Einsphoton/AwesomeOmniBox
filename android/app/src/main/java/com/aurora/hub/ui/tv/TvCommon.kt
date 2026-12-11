package com.aurora.hub.ui.tv

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.aurora.hub.data.VodItem
import com.aurora.hub.ui.common.AuroraImage
import com.aurora.hub.ui.common.imageUrl
import com.aurora.hub.ui.theme.AuroraColors

@Composable
fun TvTopNav(
    current: String,
    serverLabel: String,
    online: Boolean,
    firstFocus: FocusRequester? = null,
    onNavigate: (String) -> Unit,
) {
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(38.dp).clip(RoundedCornerShape(11.dp)).background(Color(0xFF151920)),
            contentAlignment = Alignment.Center,
        ) {
            Text("✦", color = AuroraColors.Gold, fontSize = 20.sp)
        }
        Spacer(Modifier.width(12.dp))
        Column {
            Text("极光影视", color = AuroraColors.Ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp)
            Text("AURORA TV", color = AuroraColors.Muted2, fontSize = 7.sp, letterSpacing = 2.sp)
        }
        Spacer(Modifier.width(44.dp))
        listOf("home" to "首页", "browse" to "浏览", "search" to "搜索", "library" to "片库", "settings" to "设置").forEachIndexed { index, (route, label) ->
            TvNavItem(label, current == route, if (index == 0) firstFocus else null) { onNavigate(route) }
            Spacer(Modifier.width(6.dp))
        }
        Spacer(Modifier.weight(1f))
        Box(Modifier.size(6.dp).clip(CircleShape).background(if (online) AuroraColors.Ok else AuroraColors.Danger))
        Spacer(Modifier.width(7.dp))
        Text(serverLabel, color = AuroraColors.Muted, fontSize = 9.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun TvNavItem(label: String, active: Boolean, firstFocus: FocusRequester? = null, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Text(
        label,
        color = if (active) AuroraColors.GoldLight else if (focused) AuroraColors.Ink else AuroraColors.Muted,
        fontSize = 12.sp,
        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
        modifier = Modifier
            .then(if (firstFocus != null) Modifier.focusRequester(firstFocus) else Modifier)
            .onFocusChanged { focused = it.isFocused }
            .clip(RoundedCornerShape(8.dp))
            .background(if (focused) Color.White.copy(alpha = 0.1f) else if (active) AuroraColors.Gold.copy(alpha = 0.09f) else Color.Transparent)
            .border(
                1.dp,
                if (focused) AuroraColors.Gold else Color.Transparent,
                RoundedCornerShape(8.dp),
            )
            .clickable { onClick() }
            .padding(horizontal = 14.dp, vertical = 8.dp),
    )
}

@Composable
fun TvPosterCard(
    vod: VodItem,
    baseUrl: String?,
    imageProxy: Boolean,
    focused: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
    onFocused: (VodItem) -> Unit,
    cardWidth: Int = 154,
) {
    var isFocused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (isFocused) 1.07f else 1f, tween(150), label = "tvCardScale")
    Column(
        modifier
            .width(cardWidth.dp)
            .scale(scale)
            .onFocusChanged {
                isFocused = it.isFocused
                if (it.isFocused) onFocused(vod)
            }
            .clip(RoundedCornerShape(10.dp))
            .background(if (isFocused) AuroraColors.Gold.copy(alpha = 0.13f) else Color.Transparent)
            .border(
                2.dp,
                if (isFocused) AuroraColors.Gold else Color.Transparent,
                RoundedCornerShape(10.dp),
            )
            .clickable { onClick() }
            .padding(6.dp),
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RoundedCornerShape(7.dp))
                .background(AuroraColors.SurfaceHigh),
        ) {
            AuroraImage(
                url = imageUrl(vod.vodPic, baseUrl, imageProxy),
                contentDescription = vod.vodName.orEmpty(),
                modifier = Modifier.fillMaxSize(),
                fallbackText = vod.vodName.orEmpty(),
            )
            Box(
                Modifier.fillMaxWidth().aspectRatio(2f / 3f).background(
                    Brush.verticalGradient(0.5f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.8f)),
                ),
            )
            if (!vod.score.isNullOrBlank() && vod.score != "—") {
                Row(
                    Modifier.align(Alignment.TopEnd).padding(6.dp)
                        .clip(RoundedCornerShape(4.dp)).background(Color.Black.copy(alpha = 0.65f))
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
                    modifier = Modifier.align(Alignment.BottomStart).padding(7.dp),
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            vod.vodName,
            color = if (isFocused) AuroraColors.GoldLight else AuroraColors.Ink,
            fontSize = 11.5.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            listOfNotNull(vod.year, vod.typeName).joinToString(" · ").ifBlank { " " },
            color = AuroraColors.Muted2,
            fontSize = 8.sp,
            maxLines = 1,
        )
    }
}

@Composable
fun TvRail(
    title: String,
    eyebrow: String,
    items: List<VodItem>,
    baseUrl: String?,
    imageProxy: Boolean,
    onSelect: (VodItem) -> Unit,
    onFocused: (VodItem) -> Unit,
) {
    Column(Modifier.fillMaxWidth().padding(top = 16.dp)) {
        Row(Modifier.padding(horizontal = 56.dp), verticalAlignment = Alignment.Bottom) {
            Column {
                Text(eyebrow, color = AuroraColors.Muted2, fontSize = 7.5.sp, letterSpacing = 2.sp)
                Spacer(Modifier.height(3.dp))
                Text(title, color = AuroraColors.Ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        Spacer(Modifier.height(8.dp))
        LazyRow(
            contentPadding = PaddingValues(horizontal = 50.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(items, key = { "${it.sourceId}-${it.vodId}" }) { vod ->
                TvPosterCard(
                    vod = vod,
                    baseUrl = baseUrl,
                    imageProxy = imageProxy,
                    focused = false,
                    onClick = { onSelect(vod) },
                    onFocused = onFocused,
                )
            }
        }
    }
}

@Composable
fun TvActionButton(
    text: String,
    icon: ImageVector? = null,
    primary: Boolean = true,
    modifier: Modifier = Modifier,
    onFocused: ((Boolean) -> Unit)? = null,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.06f else 1f, tween(150), label = "tvBtn")
    val background = if (primary) {
        if (focused) AuroraColors.GoldLight else AuroraColors.Gold
    } else {
        Color.White.copy(alpha = if (focused) 0.12f else 0.05f)
    }
    val contentColor = if (primary) AuroraColors.GoldInk else AuroraColors.InkDim
    Box(
        modifier = modifier
            .scale(scale)
            .height(46.dp)
            .clip(RoundedCornerShape(9.dp))
            .background(background)
            .border(
                2.dp,
                if (focused) (if (primary) Color.White.copy(alpha = 0.9f) else AuroraColors.Gold) else Color.Transparent,
                RoundedCornerShape(9.dp),
            )
            .onFocusChanged {
                focused = it.isFocused
                onFocused?.invoke(it.isFocused)
            }
            .clickable { onClick() }
            .padding(horizontal = 18.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            icon?.let {
                Icon(it, null, tint = contentColor, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
            }
            Text(text, color = contentColor, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
fun TvSourceBadge(text: String) {
    Text(
        text.uppercase(),
        color = AuroraColors.GoldLight,
        fontSize = 8.sp,
        letterSpacing = 2.sp,
    )
}

@Composable
fun TvLoading(label: String) {
    Box(Modifier.fillMaxWidth().padding(60.dp), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            androidx.compose.material3.CircularProgressIndicator(color = AuroraColors.Gold, strokeWidth = 2.dp, modifier = Modifier.size(28.dp))
            Spacer(Modifier.height(12.dp))
            Text(label, color = AuroraColors.Muted, fontSize = 10.sp)
        }
    }
}

@Composable
fun TvBackgroundImage(url: String?, title: String, modifier: Modifier = Modifier) {
    AuroraImage(
        url = url,
        contentDescription = title,
        modifier = modifier,
        fallbackText = title,
    )
}

@Composable
fun TvMetaRow(year: String?, type: String?, score: String?, remarks: String?) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        score?.takeIf { it.isNotBlank() && it != "—" }?.let {
            Icon(Icons.Rounded.Star, null, tint = AuroraColors.GoldLight, modifier = Modifier.size(13.dp))
            Text(it, color = AuroraColors.GoldLight, fontSize = 11.sp)
        }
        year?.takeIf { it.isNotBlank() }?.let { Text(it, color = AuroraColors.InkDim, fontSize = 10.sp) }
        type?.takeIf { it.isNotBlank() }?.let { Text(it, color = AuroraColors.InkDim, fontSize = 10.sp) }
        remarks?.takeIf { it.isNotBlank() }?.let {
            Text(it, color = AuroraColors.Muted, fontSize = 9.sp)
        }
    }
}
