package com.aurora.hub.ui.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.aurora.hub.AppUpdateState
import com.aurora.hub.AppViewModel
import com.aurora.hub.BuildConfig
import com.aurora.hub.data.AppUpdateClient
import com.aurora.hub.ui.tv.TvActionButton

@Composable
fun AppUpdatePrompt(viewModel: AppViewModel, tv: Boolean) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val appUpdate by viewModel.appUpdate.collectAsStateWithLifecycle()
    val available = appUpdate as? AppUpdateState.Available ?: return
    if (state.onboarding || !available.showPrompt) return

    val uriHandler = LocalUriHandler.current
    val laterFocus = remember { FocusRequester() }
    var cannotOpenBrowser by remember(available.update) { mutableStateOf(false) }
    val download = {
        try {
            uriHandler.openUri(available.update.downloadUrl)
            viewModel.dismissAppUpdate()
        } catch (_: IllegalArgumentException) {
            cannotOpenBrowser = true
        }
    }

    AlertDialog(
        onDismissRequest = viewModel::dismissAppUpdate,
        title = { Text("发现新版本 v${available.update.version}") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("当前版本 v${BuildConfig.VERSION_NAME}")
                if (cannotOpenBrowser) {
                    Text("这台设备无法打开下载链接。请在手机或电脑上访问 GitHub 下载 APK。")
                    Text(AppUpdateClient.releasesUrl)
                }
            }
        },
        confirmButton = {
            if (tv) {
                TvActionButton("下载 APK", onClick = download)
            } else {
                TextButton(onClick = download) { Text("下载 APK") }
            }
        },
        dismissButton = {
            if (tv) {
                TvActionButton(
                    "稍后", primary = false, modifier = Modifier.focusRequester(laterFocus),
                    onClick = viewModel::dismissAppUpdate,
                )
                LaunchedEffect(Unit) { laterFocus.requestFocus() }
            } else {
                TextButton(onClick = viewModel::dismissAppUpdate) { Text("稍后") }
            }
        },
    )
}
