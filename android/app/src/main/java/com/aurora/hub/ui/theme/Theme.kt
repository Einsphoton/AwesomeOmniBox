package com.aurora.hub.ui.theme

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
    val Background = Color(0xFF0D1020)
    val Surface = Color(0xFF141A30)
    val SurfaceHigh = Color(0xFF1C2542)
    val Line = Color(0x20C9D3FF)
    val LineStrong = Color(0x40C9D3FF)
    val Ink = Color(0xFFF2F4FF)
    val InkDim = Color(0xFFC9D1EF)
    val Muted = Color(0xFFA3AFD1)
    val Muted2 = Color(0xFF8794B8)
    val Gold = Color(0xFFAEBBFF)
    val GoldLight = Color(0xFFD2D9FF)
    val GoldInk = Color(0xFF172458)
    val Teal = Color(0xFF7CE0D4)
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
    outline = AuroraColors.LineStrong,
)

private val sans = FontFamily.SansSerif

private val typography = Typography(
    displayLarge = TextStyle(fontFamily = sans, fontWeight = FontWeight.SemiBold, fontSize = 54.sp, lineHeight = 60.sp, letterSpacing = (-1).sp),
    displayMedium = TextStyle(fontFamily = sans, fontWeight = FontWeight.SemiBold, fontSize = 42.sp, lineHeight = 48.sp, letterSpacing = (-0.8).sp),
    headlineLarge = TextStyle(fontFamily = sans, fontWeight = FontWeight.SemiBold, fontSize = 32.sp, lineHeight = 38.sp, letterSpacing = (-0.5).sp),
    headlineMedium = TextStyle(fontFamily = sans, fontWeight = FontWeight.SemiBold, fontSize = 26.sp, lineHeight = 32.sp),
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
    CompositionLocalProvider(LocalAuroraTv provides tv) {
        MaterialTheme(
            colorScheme = scheme,
            typography = typography,
            content = content,
        )
    }
}
