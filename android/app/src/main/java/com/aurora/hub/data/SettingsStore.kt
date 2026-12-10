package com.aurora.hub.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

enum class HubMode { LOCAL, REMOTE }

data class AppPrefs(
    val mode: HubMode = HubMode.LOCAL,
    val serverUrl: String = "http://192.168.1.10:8080",
    val onboarded: Boolean = false,
)

private val Context.auroraDataStore: DataStore<Preferences> by preferencesDataStore("aurora_settings")

class SettingsStore(private val context: Context) {
    private object Keys {
        val mode = stringPreferencesKey("hub_mode")
        val serverUrl = stringPreferencesKey("server_url")
        val onboarded = booleanPreferencesKey("onboarded")
    }

    val prefs: Flow<AppPrefs> = context.auroraDataStore.data.map { data ->
        AppPrefs(
            mode = if (data[Keys.mode] == "remote") HubMode.REMOTE else HubMode.LOCAL,
            serverUrl = data[Keys.serverUrl] ?: "http://192.168.1.10:8080",
            onboarded = data[Keys.onboarded] ?: false,
        )
    }

    suspend fun saveMode(mode: HubMode) {
        context.auroraDataStore.edit { it[Keys.mode] = if (mode == HubMode.REMOTE) "remote" else "local" }
    }

    suspend fun saveServerUrl(url: String) {
        context.auroraDataStore.edit { it[Keys.serverUrl] = url.trim() }
    }

    suspend fun saveOnboarded(value: Boolean) {
        context.auroraDataStore.edit { it[Keys.onboarded] = value }
    }

    suspend fun save(mode: HubMode, serverUrl: String, onboarded: Boolean = true) {
        context.auroraDataStore.edit {
            it[Keys.mode] = if (mode == HubMode.REMOTE) "remote" else "local"
            it[Keys.serverUrl] = serverUrl.trim()
            it[Keys.onboarded] = onboarded
        }
    }
}
