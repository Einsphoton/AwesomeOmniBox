package com.aurora.hub.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class AppUpdateTest {
    private val apk = GitHubAsset("aurora-android-debug.apk", "uploaded")

    @Test
    fun newerReleaseUsesNumericVersionOrderingAndDownloadsItsApk() {
        val update = updateFromRelease("1.1.9", GitHubRelease("v1.1.10", listOf(apk)))

        assertEquals("1.1.10", update?.version)
        assertEquals(
            "https://github.com/Einsphoton/AwesomeOmniBox/releases/download/v1.1.10/aurora-android-debug.apk",
            update?.downloadUrl,
        )
    }

    @Test
    fun olderAndEqualReleasesDoNotPrompt() {
        assertNull(updateFromRelease("1.1.5", GitHubRelease("v1.1.4", listOf(apk))))
        assertNull(updateFromRelease("1.1.5", GitHubRelease("v1.1.5", listOf(apk))))
    }

    @Test
    fun missingOrIncompleteApkCannotBeOfferedAsAnUpdate() {
        assertThrows(IllegalStateException::class.java) {
            updateFromRelease("1.1.4", GitHubRelease("v1.1.5", listOf(apk.copy(state = "new"))))
        }
    }
}
