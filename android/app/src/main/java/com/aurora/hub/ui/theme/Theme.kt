package com.aurora.hub.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object AuroraColors {
    val Background = Color(0xFF07080B)
    val Surface = Color(0xFF10131A)
    val SurfaceHigh = Color(0xFF171B24)
    val Line = Color(0x14F4F0E6)
    val LineStrong = Color(0x26F4F0E6)
    val Ink = Color(0xFFF3F0E7)
    val InkDim = Color(0xFFC9C5BB)
    val Muted = Color(0xFF8B919D)
    val Muted2 = Color(0xFF636A76)
    val Gold = Color(0xFFE9B949)
    val GoldLight = Color(0xFFF5D27C)
    val GoldInk = Color(0xFF241A06)
    val Teal = Color(0xFF72D6C4)
    val Danger = Color(0xFFEC6A5E)
    val Ok = Color(0xFF7FD6A4)
}

private val scheme = darkColorScheme(
    primary = AuroraColors.Gold,
    onPrimary = AuroraColors.GoldInk,
    secondary = AuroraColors.Teal,
    background = AuroraColors.Background,
    onBackground = AuroraColors.Ink,
    surface = AuroraColors.Surface,
    onSurface = AuroraColors.Ink,
    surfaceVariant = AuroraColors.SurfaceHigh,
    onSurfaceVariant = AuroraColors.Muted,
    error = AuroraColors.Danger,
)

private val serif = FontFamily.Serif
private val sans = FontFamily.SansSerif

private val typography = Typography(
    displayLarge = TextStyle(fontFamily = serif, fontWeight = FontWeight.SemiBold, fontSize = 54.sp, lineHeight = 60.sp, letterSpacing = (-1).sp),
    displayMedium = TextStyle(fontFamily = serif, fontWeight = FontWeight.SemiBold, fontSize = 42.sp, lineHeight = 48.sp, letterSpacing = (-0.8).sp),
    headlineLarge = TextStyle(fontFamily = serif, fontWeight = FontWeight.SemiBold, fontSize = 32.sp, lineHeight = 38.sp, letterSpacing = (-0.5).sp),
    headlineMedium = TextStyle(fontFamily = serif, fontWeight = FontWeight.SemiBold, fontSize = 26.sp, lineHeight = 32.sp),
    titleLarge = TextStyle(fontFamily = sans, fontWeight = FontWeight.SemiBold, fontSize = 20.sp),
    titleMedium = TextStyle(fontFamily = sans, fontWeight = FontWeight.Medium, fontSize = 16.sp),
    bodyLarge = TextStyle(fontFamily = sans, fontSize = 15.sp, lineHeight = 24.sp),
    bodyMedium = TextStyle(fontFamily = sans, fontSize = 13.sp, lineHeight = 21.sp),
    bodySmall = TextStyle(fontFamily = sans, fontSize = 11.sp, lineHeight = 17.sp),
    labelLarge = TextStyle(fontFamily = sans, fontWeight = FontWeight.SemiBold, fontSize = 13.sp),
    labelMedium = TextStyle(fontFamily = sans, fontWeight = FontWeight.Medium, fontSize = 11.sp, letterSpacing = 0.5.sp),
    labelSmall = TextStyle(fontFamily = sans, fontSize = 9.sp, letterSpacing = 1.4.sp),
)

val LocalAuroraTv = staticCompositionLocalOf { false }

@Composable
fun AuroraTheme(tv: Boolean = false, content: @Composable () -> Unit) {
    isSystemInDarkTheme()
    CompositionLocalProvider(LocalAuroraTv provides tv) {
        MaterialTheme(
            colorScheme = scheme,
            typography = typography,
            content = content,
        )
    }
}
